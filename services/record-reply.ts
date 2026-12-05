// Operator-only entry point. Evidence is received through stdin to keep it out of shell history.
import { db } from './store.ts';
import { recordReply } from './flow.ts';
let input = '';
for await (const part of process.stdin) input += part;
const { id, status, note, dueDate, suppressionScope, erasureConfirmed, recipientReport, deliveryId } = JSON.parse(input);
const c = db.prepare('SELECT space FROM cases WHERE id=?').get(id);
if (!c) throw new Error('Vorgang fehlt.');
recordReply(c.space, id, { status, note, dueDate, suppressionScope, erasureConfirmed, recipientReport, deliveryId }, 'operator');
console.log('Antwort erfasst.');
