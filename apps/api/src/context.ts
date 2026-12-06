import type { Broker } from '@forget-me/catalog';
import type { Db } from '@forget-me/db';
import type { Config, Logger, Session, User, Vault } from '@forget-me/platform';

/** Dependencies of the HTTP API, injected so tests can use PGlite and a fixed clock. */
export interface ApiDeps {
  db: Db;
  vault: Vault;
  config: Config;
  logger: Logger;
  catalog: readonly Broker[];
  brokerById: ReadonlyMap<string, Broker>;
  now: () => Date;
  /** Trust X-Forwarded-For from the reverse proxy for rate limiting. */
  trustProxy: boolean;
}

export type ApiEnv = {
  Variables: {
    deps: ApiDeps;
    session: Session;
    user: User;
    token: string;
    clientKey: string;
  };
};

/** Error with a stable code for the client and an HTTP status. */
export class ApiError extends Error {
  override name = 'ApiError';
  readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429;
  readonly code: string;
  constructor(status: ApiError['status'], code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
