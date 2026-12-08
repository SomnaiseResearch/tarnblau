import type { Broker } from '@tarnblau/catalog';
import type { Db } from '@tarnblau/db';
import type { Config, Logger, Vault } from '@tarnblau/platform';
import type { ReplyModelClassifier } from './classifier-client.ts';
import type { RobotClient } from './robot-client.ts';

/** Everything an engine handler needs. Injected so tests can run against PGlite with a fixed clock. */
export interface EngineContext {
  db: Db;
  vault: Vault;
  config: Config;
  logger: Logger;
  catalog: readonly Broker[];
  brokerById: ReadonlyMap<string, Broker>;
  now: () => Date;
  /** Optional isolated model classifier proxy for unclear broker replies (never called when TB_LLM_MODE=off). */
  classifier?: ReplyModelClassifier | null;
  /** Optional form robot for approved broker forms (Compose profile "robot"). */
  robot?: RobotClient | null;
}

export function messageIdDomain(config: Config): string {
  return config.TB_REQUESTS_FROM.split('@')[1] ?? 'localhost';
}
