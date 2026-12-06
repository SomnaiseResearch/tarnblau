import type { Broker } from '@forget-me/catalog';
import type { Db } from '@forget-me/db';
import type { Config, Logger, Vault } from '@forget-me/platform';

/** Everything an engine handler needs. Injected so tests can run against PGlite with a fixed clock. */
export interface EngineContext {
  db: Db;
  vault: Vault;
  config: Config;
  logger: Logger;
  catalog: readonly Broker[];
  brokerById: ReadonlyMap<string, Broker>;
  now: () => Date;
}

export function messageIdDomain(config: Config): string {
  return config.FM_REQUESTS_FROM.split('@')[1] ?? 'localhost';
}
