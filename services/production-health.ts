import type { IncomingMessage, ServerResponse } from 'node:http';
import { statSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const httpRoles = new Map([
  ['api', { variable: 'PORT', fallback: 4387 }],
  ['dispatch-api', { variable: 'PRIVACY_DISPATCH_PORT', fallback: 4389 }],
]);
const backgroundRoles = new Set(['scheduler', 'account-mail', 'drp', 'broker-replies', 'broker-worker']);
const healthPath = '/healthz';
const pulse = (role: string) => '/tmp/vergissmich-' + role + '.heartbeat';

export function listenAddress() {
  return process.env.PRIVACY_DEPLOYMENT === 'production' && process.env.PRIVACY_CONTAINER_BIND === '0.0.0.0'
    ? '0.0.0.0'
    : '127.0.0.1';
}

export function serveHealth(req: IncomingMessage, res: ServerResponse) {
  if (req.url !== healthPath) return false;
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET' || req.method === 'HEAD') res.writeHead(204).end();
  else res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  return true;
}

export function startHeartbeat(role: string) {
  if (!backgroundRoles.has(role)) return;
  const update = () => writeFileSync(pulse(role), '', { mode: 0o600 });
  update();
  setInterval(update, 5000).unref();
}

async function healthy(role: string) {
  const http = httpRoles.get(role);
  if (http) {
    const port = Number(process.env[http.variable] || http.fallback);
    const response = await fetch('http://127.0.0.1:' + port + healthPath, {
      redirect: 'error', signal: AbortSignal.timeout(2000),
    });
    return response.status === 204;
  }
  if (!backgroundRoles.has(role)) return false;
  const last = statSync(pulse(role)).mtimeMs;
  return Date.now() - last < 20000;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await healthy(process.argv[2]) ? 0 : 1;
  } catch {
    process.exitCode = 1;
  }
}
