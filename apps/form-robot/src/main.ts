import { withBrowser } from './browser.ts';
import { createRobotServer } from './server.ts';

const port = Number(process.env.PORT || 4006);
const bind = process.env.TB_BIND || '0.0.0.0';
const token = process.env.TB_ROBOT_TOKEN?.trim() || '';
const timeoutMs = Number(process.env.TB_ROBOT_TIMEOUT_MS || 90_000);

const server = createRobotServer({
  token,
  timeoutMs,
  browse: withBrowser,
  onLog: (entry) => console.log(JSON.stringify({ service: 'form-robot', time: new Date().toISOString(), ...entry })),
});

server.listen(port, bind, () => {
  console.log(JSON.stringify({ service: 'form-robot', event: 'started', port, configured: Boolean(token) }));
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
