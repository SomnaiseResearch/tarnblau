import { claimOfficeTask, finishOfficeTask } from './office.js';

let data = '';
for await (const chunk of process.stdin) {
  data += chunk;
  if (Buffer.byteLength(data) > 16000) throw new Error('Daten für die Bearbeitung sind zu groß.');
}
const input = JSON.parse(data);
if (!['claim', 'finish'].includes(input.operation)) throw new Error('Erwartet wird claim oder finish.');
const result = input.operation === 'claim' ? claimOfficeTask(input.caseId) : finishOfficeTask(input);
console.log(JSON.stringify(result));
