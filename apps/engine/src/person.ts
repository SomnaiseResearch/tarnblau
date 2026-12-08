import { onPersonFiled, onPersonOutcome, type PersonFiling, type PersonOutcome, personOutcomes } from '@tarnblau/core';
import { cases, type Db, profiles } from '@tarnblau/db';
import { and, eq } from 'drizzle-orm';
import type { EngineContext } from './context.ts';
import { applyTransition, latestRequest } from './state.ts';

const filings: readonly PersonFiling[] = ['assisted', 'form', 'original', 'identity', 'confirmation'];

export type PersonAction = { action: 'filed'; filing: PersonFiling } | { action: 'outcome'; outcome: PersonOutcome };

/** Reads a queued person action; anything else is refused. */
export function parsePersonAction(payload: Record<string, unknown>): PersonAction {
  if (payload.action === 'filed' && filings.includes(payload.filing as PersonFiling)) {
    return { action: 'filed', filing: payload.filing as PersonFiling };
  }
  if (payload.action === 'outcome' && (personOutcomes as readonly string[]).includes(payload.outcome as string)) {
    return { action: 'outcome', outcome: payload.outcome as PersonOutcome };
  }
  throw new Error(`unknown person action ${String(payload.action)}`);
}

/**
 * Applies a step the person took on their own case: they filed a request the service cannot file (a broker form, a
 * letter, their own answer, a confirmation link), or they report how a request they filed themselves went. The API
 * checked ownership and state already; this checks both again, since the state may have moved in between.
 */
export async function applyPersonAction(
  ctx: EngineContext,
  caseId: string,
  userId: string,
  step: PersonAction,
): Promise<boolean> {
  const { db } = ctx;
  const now = ctx.now();
  const [row] = await db
    .select()
    .from(cases)
    .where(and(eq(cases.id, caseId), eq(cases.userId, userId)));
  if (!row) return false;
  const request = await latestRequest(db, caseId);
  if (!request) return false;
  const current = {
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
  let transition: ReturnType<typeof onPersonOutcome>;
  if (step.action === 'filed') {
    if (row.status !== 'action-needed') return false;
    transition = onPersonFiled(current, step.filing, now);
  } else {
    const [profile] = await db
      .select({ intervalMonths: profiles.intervalMonths })
      .from(profiles)
      .where(eq(profiles.userId, userId));
    transition = onPersonOutcome(current, step.outcome, now, { intervalMonths: profile?.intervalMonths ?? 3 });
  }
  if (!transition) return false;
  await db.transaction(async (tx) => {
    await applyTransition(tx as unknown as Db, { case: row, request }, transition, now);
  });
  return true;
}
