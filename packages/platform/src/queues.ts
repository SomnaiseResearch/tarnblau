/** Queue names shared by all services. Payloads carry ids only. */
export const QUEUES = {
  /** { userId } Plan cases for a person (after onboarding, profile changes, new catalog entries, each cycle). */
  planUser: 'plan.user',
  /** { requestId } Write the letter for a request and queue it. */
  composeRequest: 'request.compose',
  /** { messageId } Deliver an outbound message. Handled by the dispatcher. */
  sendMessage: 'message.send',
  /** { messageId, event } Delivery outcome reported by the dispatcher or a provider webhook. */
  messageEvent: 'message.event',
  /** { messageId } Classify a broker reply and apply the case transition. */
  classifyReply: 'reply.classify',
  /** { requestId } Check a request at its deadline (reminder or unresponsive). */
  requestDeadline: 'request.deadline',
  /** { caseId } Start the next round of a completed case. */
  caseRound: 'case.round',
  /** { requestId, kind } Send an automatic follow-up or identity reply. */
  composeFollowup: 'request.followup',
  /** { caseId, action, outcome?, operatorId } A decision taken by an operator in the review console. */
  operatorAction: 'operator.action',
  /** { caseId, userId, action: 'filed' | 'outcome', filing? | outcome? } A step the person took on their own case. */
  personAction: 'case.person-action',
  /** { messageId } File a request through the broker's form with the robot, as the person approved it. */
  formSubmit: 'request.form-submit',
  /** {} Periodic scheduler tick (cycles, retention). */
  tick: 'engine.tick',
} as const;
