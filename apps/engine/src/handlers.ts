import {
  type CaseOutcome,
  type ReplyLabel,
  type RequestedDetailKind,
  replyLabels,
  requestedDetailKinds,
} from '@tarnblau/core';
import type { Job, JobHandler } from '@tarnblau/db';
import { QUEUES } from '@tarnblau/platform';
import { composeFollowup, composeRedirect, composeRequest } from './compose.ts';
import type { EngineContext } from './context.ts';
import { sendDigests } from './digest.ts';
import { fileByRobot } from './form.ts';
import {
  rotateKeys,
  scheduleCycles,
  sweepRetention,
  sweepStalled,
  sweepUnmatched,
  sweepWaitingCases,
} from './maintenance.ts';
import { applyOperatorAction, type OperatorAction } from './operator.ts';
import { nextRound, planUser } from './planning.ts';
import { checkDeadline, classifyInbound, onMessageEvent } from './replies.ts';

function field(job: Job, name: string): string {
  const value = job.payload[name];
  if (typeof value !== 'string' || !value) throw new Error(`job ${job.id} lacks ${name}`);
  return value;
}

/** Queue handlers of the engine service. */
export function engineHandlers(ctx: EngineContext): Record<string, JobHandler> {
  let lastSweep = 0;
  let lastRotation = 0;
  return {
    [QUEUES.planUser]: async (job) => {
      await planUser(ctx, field(job, 'userId'));
    },
    [QUEUES.composeRequest]: async (job) => {
      await composeRequest(ctx, field(job, 'requestId'));
    },
    [QUEUES.composeFollowup]: async (job) => {
      const kind = field(job, 'kind');
      const inReplyTo = typeof job.payload.inReplyTo === 'string' ? job.payload.inReplyTo : null;
      if (kind === 'redirect') {
        const redirectEmailIndex =
          typeof job.payload.redirectEmailIndex === 'number' && Number.isInteger(job.payload.redirectEmailIndex)
            ? job.payload.redirectEmailIndex
            : undefined;
        await composeRedirect(
          ctx,
          field(job, 'requestId'),
          field(job, 'sourceMessageId'),
          inReplyTo,
          redirectEmailIndex,
        );
        return;
      }
      if (
        kind !== 'followup' &&
        kind !== 'identity-reply' &&
        kind !== 'form-pushback' &&
        kind !== 'info-reply' &&
        kind !== 'clarification-reply'
      ) {
        throw new Error(`unknown follow-up kind ${kind}`);
      }
      const rawKinds = Array.isArray(job.payload.extraKinds) ? job.payload.extraKinds : [];
      const extraKinds = rawKinds.filter(
        (item): item is RequestedDetailKind =>
          typeof item === 'string' && (requestedDetailKinds as readonly string[]).includes(item),
      );
      const allowAlreadyDisclosed = Boolean(job.payload.allowAlreadyDisclosed);
      await composeFollowup(ctx, field(job, 'requestId'), kind, inReplyTo, extraKinds, { allowAlreadyDisclosed });
    },
    [QUEUES.messageEvent]: async (job) => {
      const event = field(job, 'event');
      if (!['sent', 'delivered', 'failed', 'bounced'].includes(event)) throw new Error(`unknown event ${event}`);
      await onMessageEvent(ctx, field(job, 'messageId'), event as 'sent' | 'delivered' | 'failed' | 'bounced');
    },
    [QUEUES.classifyReply]: async (job) => {
      const label = job.payload.label;
      const override =
        typeof label === 'string' && (replyLabels as readonly string[]).includes(label)
          ? { label: label as ReplyLabel, operatorId: field(job, 'operatorId') }
          : null;
      const reprocess = Boolean(job.payload.reprocess);
      // Retry transient proxy/upstream blips in the Postgres queue on the first 3 attempts before failing closed.
      const allowTransientThrow = !override && job.attempts < Math.min(3, job.maxAttempts);
      await classifyInbound(ctx, field(job, 'messageId'), override, { reprocess, allowTransientThrow });
    },
    [QUEUES.operatorAction]: async (job) => {
      const action = field(job, 'action');
      if (!['submitted', 'resolve', 'cancel', 'retry'].includes(action)) throw new Error(`unknown action ${action}`);
      const outcome = typeof job.payload.outcome === 'string' ? (job.payload.outcome as CaseOutcome) : null;
      await applyOperatorAction(ctx, field(job, 'caseId'), action as OperatorAction, outcome);
    },
    [QUEUES.formSubmit]: async (job) => {
      // Filings approved case by case (payload messageId) no longer exist; the robot files per request.
      if (typeof job.payload.requestId !== 'string') return;
      await fileByRobot(ctx, field(job, 'requestId'));
    },
    [QUEUES.personAction]: async () => {
      // People no longer file or report anything themselves; jobs queued before that changed are dropped.
    },
    [QUEUES.requestDeadline]: async (job) => {
      await checkDeadline(ctx, field(job, 'requestId'));
    },
    [QUEUES.caseRound]: async (job) => {
      await nextRound(ctx, field(job, 'caseId'));
    },
    [QUEUES.tick]: async () => {
      const now = ctx.now().getTime();
      const planned = await scheduleCycles(ctx);
      if (now - lastSweep > 3600_000) {
        lastSweep = now;
        const { purged, deleted } = await sweepRetention(ctx);
        const stalled = await sweepStalled(ctx);
        const resumed = await sweepWaitingCases(ctx);
        const assigned = await sweepUnmatched(ctx);
        const digests = await sendDigests(ctx);
        ctx.logger.info('hourly maintenance', { purged, deleted, stalled, resumed, assigned, digests });
      }
      if (now - lastRotation > 6 * 3600_000) {
        lastRotation = now;
        const rotated = await rotateKeys(ctx);
        if (rotated) ctx.logger.info('rotated data keys', { rotated });
      }
      if (planned) ctx.logger.info('scheduled planning cycles', { profiles: planned });
    },
  };
}
