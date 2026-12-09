import type { AddressInfo } from 'node:net';
import type { FormRecipe } from '@tarnblau/catalog';
import { afterEach, describe, expect, it } from 'vitest';
import type { FormDriver } from '../src/run.ts';
import { createRobotServer, formAllowed } from '../src/server.ts';

const recipe: FormRecipe = {
  url: 'https://broker.example/privacy',
  hosts: ['broker.example'],
  replies: 'us',
  steps: [
    { action: 'fill', selector: '#email', value: 'agent.email' },
    { action: 'submit', selector: 'button' },
  ],
  success: { text: ['Danke'] },
  checkedAt: '2026-12-08',
};
const driver: FormDriver = {
  open: async () => {},
  hasCaptcha: async () => false,
  fill: async () => {},
  check: async () => {},
  select: async () => {},
  click: async () => {},
  submit: async () => ({ status: null }),
  visibleText: async () => 'Danke!',
};
const robotsFetch = (body: string | null, status = 200) =>
  (async () => new Response(body ?? '', { status })) as unknown as typeof fetch;

let close: (() => void) | null = null;
afterEach(() => close?.());

async function start(fetchFn: typeof fetch, browse?: Parameters<typeof createRobotServer>[0]['browse']) {
  const server = createRobotServer({
    token: 'internal-token',
    timeoutMs: 5000,
    fetchFn,
    browse:
      browse ?? (async (_hosts, _locale, _timeout, run) => run({ driver, blocked: new Set(['tracker.example']) })),
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  close = () => server.close();
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return (body: unknown, token = 'internal-token') =>
    fetch(`${base}/submit`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
}

const request = {
  recipe,
  values: { 'agent.email': 'r-x@letters.example' },
  declarations: [],
  answers: {},
  locale: 'de',
};

describe('robot server', () => {
  it('runs a recipe for the engine and reports how many hosts it blocked', async () => {
    const submit = await start(robotsFetch('User-agent: *\nDisallow: /admin\n'));
    const response = await submit(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'submitted', blockedHosts: 1 });
  });

  it('refuses callers without the token and requests outside the format', async () => {
    const submit = await start(robotsFetch(null, 404));
    expect((await submit(request, 'wrong')).status).toBe(401);
    expect((await submit({ ...request, values: { password: 'x' } })).status).toBe(400);
    const accepting = { ...recipe, steps: [{ action: 'accept-terms', selector: '#t' }, recipe.steps[1]] };
    expect((await submit({ ...request, recipe: accepting })).status).toBe(400);
  });

  it('leaves the form to the person when robots.txt says no or cannot be read', async () => {
    let browsed = false;
    const browse = async () => {
      browsed = true;
      throw new Error('must not browse');
    };
    const submit = await start(robotsFetch('User-agent: *\nDisallow: /\n'), browse);
    expect(await (await submit(request)).json()).toMatchObject({ status: 'needs-person', reason: 'robots' });
    expect(browsed).toBe(false);
    expect(await formAllowed(recipe.url, robotsFetch(null, 503), 0)).toBe(false);
    expect(await formAllowed(recipe.url, robotsFetch(null, 404), 0)).toBe(true);
    expect(
      await formAllowed(recipe.url, (async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch, 0),
    ).toBe(false);
  });

  it('asks for robots.txt a second time before giving up on it', async () => {
    let calls = 0;
    const flaky = (async () => {
      calls++;
      if (calls === 1) throw new Error('connection reset');
      return new Response('User-agent: *\nAllow: /\n', { status: 200 });
    }) as unknown as typeof fetch;
    expect(await formAllowed(recipe.url, flaky, 0)).toBe(true);
    expect(calls).toBe(2);
  });

  it('takes one submission at a time', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const submit = await start(robotsFetch(null, 404), async (_hosts, _locale, _timeout, run) => {
      await gate;
      return run({ driver, blocked: new Set() });
    });
    const first = submit(request);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await submit(request)).status).toBe(429);
    release();
    expect((await first).status).toBe(200);
  });
});
