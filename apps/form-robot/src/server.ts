import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { formRecipeSchema, recipeDeclarations, recipeValues } from '@tarnblau/catalog';
import { z } from 'zod';
import { robotsAllows } from './robots.ts';
import type { FormDriver, RunInput, RunResult } from './run.ts';
import { runRecipe } from './run.ts';

/** The product token the robot answers to in robots.txt. */
export const PRODUCT_TOKEN = 'TarnblauFormRobot';
const MAX_BODY_BYTES = 64 * 1024;

const submission = z.strictObject({
  recipe: formRecipeSchema,
  values: z.partialRecord(z.enum(recipeValues), z.string().max(4000)),
  declarations: z.array(z.enum(recipeDeclarations)).max(recipeDeclarations.length),
  answers: z.record(z.string().max(40), z.string().max(100)),
  locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
  dryRun: z.boolean().optional(),
});

export interface RobotServerOptions {
  token: string;
  timeoutMs: number;
  /** Runs a submission in a fresh browser limited to the recipe's hosts. */
  browse: <T>(
    hosts: readonly string[],
    locale: string,
    timeoutMs: number,
    run: (session: { driver: FormDriver; blocked: Set<string> }) => Promise<T>,
  ) => Promise<T>;
  fetchFn?: typeof fetch;
  onLog?: (entry: Record<string, string | number | boolean | null>) => void;
}

function send(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    total += buffer.length;
    if (total > MAX_BODY_BYTES) throw new Error('body-too-large');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function tokenMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Whether robots.txt lets us fetch the form (RFC 9309, section 2.3.1): a missing file (4xx) allows everything, an
 * unreachable one (5xx, network error) allows nothing.
 */
export async function formAllowed(url: string, fetchFn: typeof fetch, retryMs = 2_000): Promise<boolean> {
  const { origin } = new URL(url);
  // A server error or a dropped connection may pass: ask twice before treating the file as unreachable.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, retryMs));
    try {
      const response = await fetchFn(`${origin}/robots.txt`, {
        headers: { 'user-agent': PRODUCT_TOKEN },
        redirect: 'follow',
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status >= 400 && response.status < 500) return true;
      if (response.ok) return robotsAllows(await response.text(), url, PRODUCT_TOKEN);
    } catch {
      // Unreachable this time.
    }
  }
  return false;
}

/**
 * The form robot's HTTP interface on the internal network: POST /submit runs one recipe at a time with the values the
 * engine sends. It keeps nothing: no database, no files, and its log names hosts and outcomes, never values.
 */
export function createRobotServer(options: RobotServerOptions) {
  const fetchFn = options.fetchFn ?? fetch;
  const log = options.onLog ?? (() => undefined);
  let busy = false;
  return createServer(async (req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (req.method === 'GET' && path === '/healthz') return send(res, 200, { ok: true, busy });
    if (req.method !== 'POST' || path !== '/submit') return send(res, 404, { error: 'not-found' });
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!options.token || !token || !tokenMatches(token, options.token))
      return send(res, 401, { error: 'unauthorized' });
    if (busy) return send(res, 429, { error: 'busy' });
    let input: z.infer<typeof submission>;
    try {
      input = submission.parse(JSON.parse(await readBody(req)));
    } catch {
      return send(res, 400, { error: 'invalid-request' });
    }
    busy = true;
    const started = Date.now();
    const host = new URL(input.recipe.url).hostname;
    try {
      let result: RunResult;
      let blocked = 0;
      if (!(await formAllowed(input.recipe.url, fetchFn))) {
        result = { status: 'needs-person', reason: 'robots' };
      } else {
        const run: RunInput = {
          recipe: input.recipe,
          values: input.values,
          declarations: input.declarations,
          answers: input.answers,
          dryRun: input.dryRun ?? false,
        };
        result = await options.browse(input.recipe.hosts, input.locale, options.timeoutMs, async (session) => {
          const outcome = await Promise.race([
            runRecipe(session.driver, run),
            new Promise<RunResult>((resolve) =>
              setTimeout(
                () => resolve({ status: 'failed', reason: 'step-failed', detail: 'timeout' }),
                options.timeoutMs,
              ),
            ),
          ]);
          blocked = session.blocked.size;
          return outcome;
        });
      }
      log({
        event: 'submit',
        host,
        status: result.status,
        reason: 'reason' in result ? result.reason : null,
        blockedHosts: blocked,
        ms: Date.now() - started,
      });
      return send(res, 200, { ...result, blockedHosts: blocked });
    } catch (error) {
      log({ event: 'error', host, error: error instanceof Error ? error.name : 'unknown', ms: Date.now() - started });
      return send(res, 502, { error: 'robot-error' });
    } finally {
      busy = false;
    }
  });
}
