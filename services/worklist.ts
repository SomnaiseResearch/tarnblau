import { db, brokerById } from './store.ts';
import { pendingMailReply } from './broker-reply-queue.ts';

const recipientFollowupReview = `EXISTS (
  SELECT 1 FROM jobs j JOIN recipient_requests q ON q.followup_job=j.id
  JOIN recipient_tracking consent ON consent.space=c.space AND consent.enabled=1
  LEFT JOIN broker_mail_evidence e ON e.job=j.id
  WHERE j.case_id=c.id AND s.paused=0 AND s.mandate IS NOT NULL
  AND (j.stage IN ('failed','scope_blocked','data_changed') OR e.failed_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM case_recipient_reports r WHERE r.job=q.initial_job)
)`;
const items = db
  .prepare(
    `SELECT c.id,c.broker,c.status,c.updated,s.mode,o.id AS task_id,o.stage AS task_stage,o.kind AS task_kind,
       d.id AS partner_request,d.remote_id AS partner_reference,d.stage AS partner_stage,d.last_status AS partner_status,
       s.mandate,${pendingMailReply} AS reply_pending,${recipientFollowupReview} AS recipient_followup_review
  FROM cases c JOIN spaces s ON s.id=c.space
  LEFT JOIN office_tasks o ON o.id=(SELECT id FROM office_tasks WHERE case_id=c.id ORDER BY rowid DESC LIMIT 1)
  LEFT JOIN drp_requests d ON d.id=(SELECT id FROM drp_requests WHERE case_id=c.id ORDER BY rowid DESC LIMIT 1)
  WHERE s.demo=0 AND (
    (s.paused=0 AND s.mandate IS NOT NULL AND (c.status IN ('action','review') OR o.stage IN ('ready','claimed','unclear')))
    OR (s.mandate IS NOT NULL AND ${pendingMailReply})
    OR ${recipientFollowupReview}
    OR d.stage='review'
  ) ORDER BY c.updated`,
  )
  .all();
for (const c of items) {
  const b = typeof c.broker === 'string' ? brokerById.get(c.broker) : undefined;
  console.log(
    JSON.stringify({
      caseId: c.id,
      mode: c.mode,
      taskId: c.task_id,
      taskStage: c.task_stage,
      taskKind: c.task_kind,
      replyPending: !!c.reply_pending,
      ...(c.recipient_followup_review ? { recipientFollowupReview: true } : {}),
      ...(c.partner_request
        ? {
            partnerRequest: c.partner_request,
            partnerReference: c.partner_reference,
            partnerStage: c.partner_stage,
            partnerStatus: c.partner_status,
            withdrawalPending: !c.mandate && c.partner_stage === 'review',
          }
        : {}),
      status: c.status,
      updated: c.updated,
      broker: b?.name,
      procedure: b?.url,
      representation: b?.agentPolicy,
    }),
  );
}
