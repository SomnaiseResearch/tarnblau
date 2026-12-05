// Operator-only entry point. Evidence is received through stdin to keep it out of shell history.
import { db } from './store.ts';
import { recordReply } from './flow.ts';
import { isRecord } from './validation.ts';

let input = '';
process.stdin.setEncoding('utf8');
for await (const part of process.stdin) {
  input += part;
  if (Buffer.byteLength(input) > 65536) throw new Error('Beleg zu groß.');
}
const receipt: unknown = JSON.parse(input);
if (!isRecord(receipt) || typeof receipt.id !== 'string') throw new Error('Fall-ID fehlt.');
const c = db.prepare('SELECT space FROM cases WHERE id=?').get(receipt.id);
if (typeof c?.space !== 'string') throw new Error('Vorgang fehlt.');
recordReply(c.space, receipt.id, receipt, 'operator');
console.log('Antwort erfasst.');
