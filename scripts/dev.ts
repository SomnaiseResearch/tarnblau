import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

/**
 * Starts every service for local development with the variables from .env:
 * API (4001), inbound (4002), engine, dispatcher and the web app (3000).
 * Requires `docker compose -f compose.dev.yaml up -d` for Postgres and Mailpit.
 */
if (!existsSync('.env')) {
  console.error('Missing .env. Run: cp .env.example .env && npm run keys >> .env');
  process.exit(1);
}

const services: Array<[string, string[], string]> = [
  ['api', ['--env-file=.env', 'apps/api/src/main.ts'], '\u001b[34m'],
  ['engine', ['--env-file=.env', 'apps/engine/src/main.ts'], '\u001b[35m'],
  ['dispatcher', ['--env-file=.env', 'apps/dispatcher/src/main.ts'], '\u001b[36m'],
  ['inbound', ['--env-file=.env', 'apps/inbound/src/main.ts'], '\u001b[33m'],
];

const children = services.map(([name, args, color]) => {
  const child = spawn(process.execPath, ['--no-warnings', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  const prefix = `${color}${name.padEnd(10)}\u001b[0m`;
  const relay = (chunk: Buffer) => {
    for (const line of chunk.toString().split('\n')) if (line.trim()) process.stdout.write(`${prefix} ${line}\n`);
  };
  child.stdout.on('data', relay);
  child.stderr.on('data', relay);
  child.on('exit', (code) => process.stdout.write(`${prefix} exited with ${code}\n`));
  return child;
});

const web = spawn('npm', ['run', 'dev', '--workspace', '@forget-me/web'], { stdio: 'inherit' });
children.push(web);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    for (const child of children) child.kill('SIGTERM');
    process.exit(0);
  });
}
