import type { FormRecipe, RecipeDeclaration, RecipeValue } from '@tarnblau/catalog';

/** What the engine sends the form robot: the recipe and only the values it fills in. */
export interface RobotSubmission {
  recipe: FormRecipe;
  values: Partial<Record<RecipeValue, string>>;
  declarations: RecipeDeclaration[];
  answers: Record<string, string>;
  locale: string;
}

export type RobotResult =
  | { status: 'submitted'; confirmation: string; responseStatus: number | null; filled: string[]; blockedHosts: number }
  | { status: 'needs-person' | 'failed'; reason: string; detail?: string; step?: number; blockedHosts?: number };

export interface RobotClient {
  submit(submission: RobotSubmission): Promise<RobotResult>;
}

/** The robot is busy, restarting or unreachable: the job tries again later. */
export class RobotTransientError extends Error {
  override name = 'RobotTransientError';
}

/** Talks to the form robot on the internal network; the robot itself never sees the database or the vault. */
export function createRobotClient(options: {
  url: string;
  token?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}): RobotClient {
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 150_000;
  return {
    async submit(submission) {
      let response: Response;
      try {
        response = await fetchFn(`${options.url.replace(/\/$/, '')}/submit`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
          },
          body: JSON.stringify(submission),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        throw new RobotTransientError(`network: ${error instanceof Error ? error.name : 'unknown'}`);
      }
      if (response.status === 429 || response.status >= 500) throw new RobotTransientError(`http-${response.status}`);
      if (!response.ok) throw new Error(`robot-http-${response.status}`);
      return (await response.json()) as RobotResult;
    },
  };
}
