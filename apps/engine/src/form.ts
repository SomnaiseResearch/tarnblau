import type { Broker, FormRecipe, RecipeValue } from '@tarnblau/catalog';
import {
  addMonths,
  formatAddress,
  formRequestText,
  type LetterLanguage,
  onRobotFiled,
  type PostalAddress,
  recipeStatements,
  requestReference,
  robotBlocker,
  type Subject,
  uuidv7,
} from '@tarnblau/core';
import { cases, type Db, enqueue, messages, profiles, requests } from '@tarnblau/db';
import { replyAddress } from '@tarnblau/mail';
import {
  type AuthorizationRow,
  currentAuthorization,
  fullName,
  loadSubject,
  type OutboundContent,
  QUEUES,
  unattendedFormsAuthorized,
} from '@tarnblau/platform';
import { encryptJson, randomMailToken } from '@tarnblau/security';
import { and, eq } from 'drizzle-orm';
import type { EngineContext } from './context.ts';
import { RobotTransientError } from './robot-client.ts';
import { applyTransition, loadRequest, recordEvent } from './state.ts';

/** What the robot typed in and what the page answered, stored encrypted as the evidence of the filing. */
export type FormSubmissionContent = OutboundContent & {
  form?: { url: string; filled: string[]; confirmation: string; responseStatus: number | null };
};

/**
 * Whether our robot files with this broker for this person, unattended: a robot on this instance, a recipe that needs
 * nobody at hand and only details the person shares with this broker anyway, a reply address where the broker answers
 * us, and an authorisation that covers filing through forms without approving each filing.
 */
export function robotReady(
  ctx: Pick<EngineContext, 'robot' | 'config'>,
  broker: Broker | undefined,
  subject: Subject | null,
  authorization: Pick<AuthorizationRow, 'version'> | null,
): boolean {
  const recipe = broker?.removal.formRecipe;
  if (!ctx.robot || !recipe || !subject || robotBlocker(broker, subject)) return false;
  if (recipe.replies === 'us' && ctx.config.TB_MAIL_MODE === 'mailbox') return false;
  return unattendedFormsAuthorized(authorization, fullName(subject), ctx.config);
}

/** `robotReady` for one person, loading their profile and authorisation. */
export async function robotCanFile(ctx: EngineContext, userId: string, broker: Broker | undefined): Promise<boolean> {
  if (!ctx.robot || !broker?.removal.formRecipe) return false;
  const subject = await loadSubject(ctx.db, ctx.vault, userId);
  return robotReady(ctx, broker, subject, await currentAuthorization(ctx.db, userId));
}

const LABELS: Record<'de' | 'en', Record<RecipeValue, string>> = {
  de: {
    'name.given': 'Vorname',
    'name.family': 'Nachname',
    'name.full': 'Name',
    email: 'E-Mail',
    workEmail: 'Berufliche E-Mail',
    phone: 'Telefon',
    birthDate: 'Geburtsdatum',
    'address.street': 'Straße',
    'address.postalCode': 'Postleitzahl',
    'address.city': 'Ort',
    'address.country': 'Land',
    'address.full': 'Anschrift',
    'agent.name': 'Bevollmächtigter',
    'agent.email': 'Antwortadresse',
    'request.text': 'Antrag',
    reference: 'Referenz',
  },
  en: {
    'name.given': 'First name',
    'name.family': 'Last name',
    'name.full': 'Name',
    email: 'E-mail',
    workEmail: 'Work e-mail',
    phone: 'Phone',
    birthDate: 'Date of birth',
    'address.street': 'Street',
    'address.postalCode': 'Postcode',
    'address.city': 'City',
    'address.country': 'Country',
    'address.full': 'Address',
    'agent.name': 'Agent',
    'agent.email': 'Reply address',
    'request.text': 'Request',
    reference: 'Reference',
  },
};

function valuesFor(
  recipe: FormRecipe,
  subject: Subject,
  context: { brand: string; agentEmail: string | null; text: string; reference: string },
): Partial<Record<RecipeValue, string>> {
  const first = (kind: string) => subject.identifiers.find((id) => id.kind === kind && id.verified);
  const address = first('address')?.value as PostalAddress | undefined;
  const all: Partial<Record<RecipeValue, string | undefined>> = {
    'name.given': subject.name.given,
    'name.family': subject.name.family,
    'name.full': fullName(subject),
    email: first('email')?.value as string | undefined,
    workEmail: first('workEmail')?.value as string | undefined,
    phone: first('phone')?.value as string | undefined,
    birthDate: subject.birthDate ?? undefined,
    'address.street': address?.street,
    'address.postalCode': address?.postalCode,
    'address.city': address?.city,
    'address.country': address?.country,
    'address.full': address ? formatAddress(address) : undefined,
    'agent.name': context.brand,
    'agent.email': context.agentEmail ?? undefined,
    'request.text': context.text,
    reference: context.reference,
  };
  // Only what the recipe types in leaves the engine.
  const used = new Set(recipe.steps.flatMap((step) => (step.action === 'fill' ? [step.value] : [])));
  return Object.fromEntries(Object.entries(all).filter(([key, value]) => used.has(key as RecipeValue) && value));
}

function evidenceText(
  language: 'de' | 'en',
  recipe: FormRecipe,
  values: Partial<Record<RecipeValue, string>>,
  result: { confirmation: string },
): string {
  const labels = LABELS[language];
  const lines = recipe.steps.flatMap((step) =>
    step.action === 'fill' && step.value !== 'request.text' && values[step.value]
      ? [`${labels[step.value]}: ${values[step.value]}`]
      : [],
  );
  const request = values['request.text'];
  return language === 'de'
    ? [
        `Über das Formular ${recipe.url} eingereicht.`,
        '',
        ...lines,
        ...(request ? ['', request] : []),
        '',
        'Antwort der Seite:',
        result.confirmation,
      ].join('\n')
    : [
        `Submitted through the form ${recipe.url}.`,
        '',
        ...lines,
        ...(request ? ['', request] : []),
        '',
        'Answer of the page:',
        result.confirmation,
      ].join('\n');
}

/**
 * Files a request through the broker's form with the robot, unattended. Values come from the person's profile and
 * only as far as e-mail letters would reveal them. The attempt is recorded before the robot runs and is never
 * repeated for the same request, because a submission may have gone through unconfirmed. On success the message
 * becomes the evidence (what was filled in and the page's answer) and the deadline starts. If the robot cannot file,
 * an e-mail request keeps running towards its deadline, and a request that never reached the broker goes out again
 * with the next round.
 */
export async function fileByRobot(ctx: EngineContext, requestId: string): Promise<'submitted' | 'failed' | 'skipped'> {
  const { db, vault, config } = ctx;
  const now = ctx.now();
  const loaded = await loadRequest(db, requestId);
  if (!loaded) return 'skipped';
  const { request, case: row } = loaded;
  if (row.status === 'cancelled' || row.status === 'completed' || request.submittedBy) return 'skipped';
  if (!['draft', 'queued', 'sent', 'delivered', 'replied', 'overdue'].includes(request.status)) return 'skipped';
  const [earlier] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.requestId, request.id), eq(messages.kind, 'form-submission')))
    .limit(1);
  if (earlier) return 'skipped';
  const [profile] = await db
    .select({ intervalMonths: profiles.intervalMonths })
    .from(profiles)
    .where(eq(profiles.userId, row.userId));
  const intervalMonths = profile?.intervalMonths ?? 3;
  const broker = ctx.brokerById.get(row.brokerId);
  const recipe = broker?.removal.formRecipe;
  const subject = await loadSubject(db, vault, row.userId);
  const ready =
    Boolean(recipe) && robotReady(ctx, broker, subject, await currentAuthorization(db, row.userId)) && Boolean(subject);

  const id = uuidv7(now.getTime());
  const token = recipe?.replies === 'us' ? randomMailToken() : null;
  const key = await vault.get(row.userId);
  const agentEmail = token && config.TB_MAIL_MODE !== 'mailbox' ? replyAddress(token, config.TB_INBOUND_DOMAIN) : null;
  const reference = requestReference(request.id);
  const language = (request.language === 'de' ? 'de' : 'en') as 'de' | 'en';
  const content: FormSubmissionContent = {
    from: { name: config.TB_BRAND_NAME, address: config.TB_REQUESTS_FROM },
    to: [],
    replyTo: agentEmail,
    subject: language === 'de' ? `Antrag über das Formular · ${reference}` : `Request through the form · ${reference}`,
    text: '',
    inReplyTo: null,
    references: [],
    attachAuthorization: null,
  };
  await db.insert(messages).values({
    id,
    userId: row.userId,
    caseId: row.id,
    requestId: request.id,
    direction: 'outbound',
    kind: 'form-submission',
    status: 'queued',
    replyToken: token,
    recipientDomain: recipe ? new URL(recipe.url).hostname : null,
    contentEnc: encryptJson(key, `messages.content:${id}`, content),
  });

  const fail = async (reason: string) => {
    await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      await t.update(messages).set({ status: 'failed', lastError: reason }).where(eq(messages.id, id));
      await recordEvent(t, row, 'request.robot-failed', { reason }, now);
      if (!request.sentAt) {
        // Nothing reached the broker in this round: the request goes out again with the next one.
        const next = addMonths(now, intervalMonths);
        await t.update(requests).set({ status: 'failed' }).where(eq(requests.id, request.id));
        await t
          .update(cases)
          .set({ status: 'awaiting-reply', nextActionAt: next, lastEventAt: now, updatedAt: now })
          .where(eq(cases.id, row.id));
        await enqueue(
          t,
          QUEUES.caseRound,
          { caseId: row.id },
          { runAt: next, uniqueKey: `round:${row.id}:${row.round + 1}` },
        );
      }
    });
    return 'failed' as const;
  };
  if (!ready || !recipe || !subject || !ctx.robot) return fail('not-ready');
  if (recipe.replies === 'us' && !agentEmail) return fail('no-reply-address');

  const values = valuesFor(recipe, subject, {
    brand: config.TB_BRAND_NAME,
    agentEmail,
    reference,
    text: formRequestText(request.jurisdiction, request.language as LetterLanguage, {
      brand: config.TB_BRAND_NAME,
      reference,
    }),
  });
  let result: Awaited<ReturnType<NonNullable<EngineContext['robot']>['submit']>>;
  try {
    // `ready` covers the authorisation for unattended forms, which covers exactly the statements a recipe may tick.
    result = await ctx.robot.submit({
      recipe,
      values,
      declarations: recipeStatements(recipe),
      answers: {},
      locale: request.language,
    });
  } catch (error) {
    if (error instanceof RobotTransientError) {
      // The queue retries the job; the attempt row goes, so the retry does not count as a second filing.
      await db.delete(messages).where(and(eq(messages.id, id), eq(messages.status, 'queued')));
      throw error;
    }
    return fail('robot-error');
  }
  if (result.status !== 'submitted') return fail(result.reason);

  const evidence: FormSubmissionContent = {
    ...content,
    text: evidenceText(language, recipe, values, result),
    form: {
      url: recipe.url,
      filled: result.filled,
      confirmation: result.confirmation,
      responseStatus: result.responseStatus,
    },
  };
  const snapshot = {
    case: { status: row.status, outcome: row.outcome, round: row.round },
    request: {
      status: request.status,
      jurisdiction: request.jurisdiction,
      sentAt: request.sentAt,
      dueAt: request.dueAt,
      followupsSent: request.followupsSent,
      identityRepliesSent: request.identityRepliesSent,
      submittedBy: request.submittedBy ?? null,
      repliesTo: request.repliesTo ?? null,
    },
  };
  const transition = onRobotFiled(snapshot, now, {
    repliesTo: recipe.replies,
    outcome: recipe.outcome ?? null,
    intervalMonths,
  });
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t
      .update(messages)
      .set({ status: 'sent', sentAt: now, contentEnc: encryptJson(key, `messages.content:${id}`, evidence) })
      .where(eq(messages.id, id));
    await applyTransition(t, { case: row, request }, transition, now);
  });
  ctx.logger.info('form filed by the robot', { messageId: id, broker: row.brokerId });
  return 'submitted';
}
