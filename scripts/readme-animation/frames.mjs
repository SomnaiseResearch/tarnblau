// Renders anim.html frame by frame through the Chrome DevTools Protocol (Chrome must run with
// --remote-debugging-port). Usage: node frames.mjs <port> <dir with anim.html> <fps> [times in seconds...]
// Without times it renders the whole 14 s loop into <dir>/frames.
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [port, dir, fpsArg, ...only] = process.argv.slice(2);
const fps = Number(fpsArg);
const out = `${dir}/frames`;
mkdirSync(out, { recursive: true });
const page = pathToFileURL(`${dir}/anim.html`).href;
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
const listeners = [];
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else if (msg.method) for (const l of listeners.splice(0)) l(msg);
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, (m) => (m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const loaded = () =>
  new Promise((resolve) => {
    const check = (m) => (m.method === 'Page.loadEventFired' ? resolve() : listeners.push(check));
    listeners.push(check);
  });
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 720, height: 405, deviceScaleFactor: 1, mobile: false });
const done = loaded();
await send('Page.navigate', { url: page });
await done;
await send('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => true)', awaitPromise: true });
const times = only.length ? only.map(Number) : Array.from({ length: Math.round(14 * fps) }, (_, i) => i / fps);
let index = 0;
for (const t of times) {
  await send('Runtime.evaluate', {
    expression: `(async () => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = ${t * 1000}; }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return true; })()`,
    awaitPromise: true,
  });
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const name = only.length ? `t${String(t).replace('.', '_')}.png` : `f${String(index).padStart(4, '0')}.png`;
  writeFileSync(`${out}/${name}`, Buffer.from(data, 'base64'));
  index++;
}
console.log(`rendered ${times.length} frames to ${out}`);
ws.close();
