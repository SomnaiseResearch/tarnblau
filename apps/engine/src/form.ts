import type { FormRecipe, RecipeDeclaration, RecipeValue } from '@tarnblau/catalog';
import {
  formatAddress,
  formRequestText,
  type LetterLanguage,
  onRobotFiled,
  type PostalAddress,
  requestReference,
  robotBlocker,
  type Subject,
} from '@tarnblau/core';
import { cases, type Db, messages } from '@tarnblau/db';
import { replyAddress } from '@tarnblau/mail';
import { fullName, loadSubject, messageContent, type OutboundContent } from '@tarnblau/platform';
import { encryptJson } from '@tarnblau/security';
import { eq } from 'drizzle-orm';
import type { EngineContext } from './context.ts';
import { RobotTransientError } from './robot-client.ts';
import { applyTransition, latestRequest, recordEvent } from './state.ts';

/** The person's approval of one robot filing, stored encrypted with the evidence message. */
export interface FormApproval {
  declarations: RecipeDeclaration[];
  answers: Record<string, string>;
}

export type FormSubmissionContent = OutboundContent & {
  approval: FormApproval;
  form?: { url: string; filled: string[]; confirmation: string; responseStatus: number | null };
};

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
 * Files a request through the broker's form with the robot, as the person approved it for this case. Values come from
 * their profile and only as far as e-mail letters would reveal them. On success the message becomes the evidence (what
 * was filled in and the page's answer) and the deadline starts; otherwise the case stays with the person, with the
 * reason in the timeline. A submission that may have gone through unconfirmed is never repeated on its own.
 */
export async function submitForm(
  ctx: EngineContext,
  messageId: string,
): Promise<'submitted' | 'needs-person' | 'skipped'> {
  const { db, vault, config } = ctx;
  const now = ctx.now();
  const [message] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (!message?.caseId || !message.userId || message.kind !== 'form-submission' || message.status !== 'queued') {
    return 'skipped';
  }
  const [row] = await db.select().from(cases).where(eq(cases.id, message.caseId));
  const request = row ? await latestRequest(db, row.id) : null;
  const content = await messageContent<FormSubmissionContent>(vault, message);
  if (!row || !request || !content) return 'skipped';
  const fail = async (reason: string) => {
    await db.update(messages).set({ status: 'failed', lastError: reason }).where(eq(messages.id, message.id));
    await recordEvent(db, row, 'request.robot-needs-you', { reason }, now);
    return 'needs-person' as const;
  };
  if (row.status !== 'action-needed' || request.submittedBy) return fail('case-moved');
  const broker = ctx.brokerById.get(row.brokerId);
  const subject = await loadSubject(db, vault, row.userId);
  const blocker = robotBlocker(broker, subject);
  if (blocker) return fail(blocker);
  const recipe = broker!.removal.formRecipe!;
  if (!ctx.robot) return fail('robot-off');
  const agentEmail =
    message.replyToken && config.TB_MAIL_MODE !== 'mailbox'
      ? replyAddress(message.replyToken, config.TB_INBOUND_DOMAIN)
      : null;
  if (recipe.replies === 'us' && !agentEmail) return fail('no-reply-address');
  const reference = requestReference(request.id);
  const language = (request.language === 'de' ? 'de' : 'en') as 'de' | 'en';
  const values = valuesFor(recipe, subject!, {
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
    result = await ctx.robot.submit({
      recipe,
      values,
      declarations: content.approval.declarations,
      answers: content.approval.answers,
      locale: request.language,
    });
  } catch (error) {
    if (error instanceof RobotTransientError) throw error;
    return fail('robot-error');
  }
  if (result.status !== 'submitted') return fail(result.reason);

  const key = await vault.get(message.userId);
  const evidence: FormSubmissionContent = {
    ...content,
    replyTo: agentEmail,
    subject: language === 'de' ? `Antrag über das Formular · ${reference}` : `Request through the form · ${reference}`,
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
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t
      .update(messages)
      .set({
        status: 'sent',
        sentAt: now,
        requestId: request.id,
        contentEnc: encryptJson(key, `messages.content:${message.id}`, evidence),
      })
      .where(eq(messages.id, message.id));
    await applyTransition(t, { case: row, request }, onRobotFiled(snapshot, now, recipe.replies), now);
  });
  ctx.logger.info('form filed by the robot', { messageId: message.id, broker: row.brokerId });
  return 'submitted';
}
