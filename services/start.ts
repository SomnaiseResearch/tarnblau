import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { remoteBrokerDelivery } from './dispatch-config.ts';
if (process.env.PRIVACY_DEPLOYMENT === 'production')
  throw new Error('Für den Produktionsmodus die Docker-Dienstrollen aus deploy/PRODUCTION.md starten.');
await import('./store.ts');
const services = ['api', 'mailbox', 'worker', 'scheduler', 'drp', 'account-mail'];
if (remoteBrokerDelivery()) services.push('dispatch-api');
const children = services.map((name) =>
  spawn(process.execPath, [fileURLToPath(new URL(name + '.ts', import.meta.url))], { stdio: 'inherit' }),
);
let stopping = false;
function stop(code: number) {
  if (stopping) return;
  stopping = true;
  for (const cp of children) cp.kill();
  process.exitCode = code;
}
for (const child of children) child.on('exit', (code) => stop(code ?? 1));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
