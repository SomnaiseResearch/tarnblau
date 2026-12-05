import { DatabaseSync } from 'node:sqlite';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, writeFileSync, linkSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireRunnableWorkspace } from './restore-guard.ts';
import { brokerCatalog, type Broker } from '../src/shared/broker-catalog.ts';

export const root = fileURLToPath(new URL('../', import.meta.url));
const defaultRuntime = join(root, '.runtime');
export const runtime = resolve(process.env.PRIVACY_DATA || defaultRuntime);
if (process.env.NODE_TEST_CONTEXT && runtime === defaultRuntime)
  throw new Error('Tests benötigen vor dem Laden des Datenspeichers einen eigenen Datenordner.');
mkdirSync(runtime, { recursive: true, mode: 0o700 });
const keyPath = join(runtime, 'workspace.key');
function workspaceKey() {
  try {
    return readFileSync(keyPath);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  const temp = keyPath + '.' + randomUUID();
  writeFileSync(temp, randomBytes(32), { mode: 0o600, flag: 'wx' });
  try {
    linkSync(temp, keyPath);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  } finally {
    unlinkSync(temp);
  }
  return readFileSync(keyPath);
}
const databasePath = join(runtime, 'workspace.sqlite');
function openWorkspace() {
  const connection = new DatabaseSync(databasePath);
  try {
    connection.exec('PRAGMA busy_timeout=10000');
    requireRunnableWorkspace(connection);
    return connection;
  } catch (error) {
    connection.close();
    throw error;
  }
}
// For an existing database, reject a quarantined copy before reading or creating a key.
const existingDatabase = lstatSync(databasePath, { throwIfNoEntry: false }) ? openWorkspace() : null;
const key = workspaceKey();
export const db = existingDatabase ?? openWorkspace();
const profileValuesSchema = `(
  id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('email','address','phone','advertisingId')), lookup TEXT NOT NULL,
  value TEXT NOT NULL, professional INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
  UNIQUE(space,kind,lookup)
)`;

db.exec(`PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, session_hash TEXT UNIQUE, demo INTEGER NOT NULL, profile TEXT, mandate INTEGER, paused INTEGER DEFAULT 0, mode TEXT DEFAULT 'test', created TEXT NOT NULL, interval_months INTEGER DEFAULT 3, next_run TEXT, auto_expand INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, space TEXT UNIQUE NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  email_key TEXT UNIQUE NOT NULL, email TEXT NOT NULL, password TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS account_sessions (token_hash TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS account_session_expiry ON account_sessions(expires);
CREATE TABLE IF NOT EXISTS account_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS account_limit_expiry ON account_limits(expires);
CREATE TABLE IF NOT EXISTS account_email_verifications (
  account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, verified INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS account_verification_intents (
  browser_hash TEXT PRIMARY KEY, intent TEXT NOT NULL, code_hash TEXT NOT NULL, expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, resend_at INTEGER NOT NULL, sends INTEGER NOT NULL DEFAULT 1,
  delivery_id TEXT NOT NULL UNIQUE, stage TEXT NOT NULL, mail TEXT, next_at INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0, lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0,
  owner_session TEXT REFERENCES account_sessions(token_hash) ON DELETE CASCADE,
  owner_space TEXT REFERENCES spaces(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS profile_values ${profileValuesSchema};
CREATE INDEX IF NOT EXISTS account_verification_due ON account_verification_intents(stage,next_at);
CREATE INDEX IF NOT EXISTS account_verification_expiry ON account_verification_intents(expires);
CREATE TABLE IF NOT EXISTS cases (id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, broker TEXT NOT NULL, status TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, due TEXT, UNIQUE(space,broker));
CREATE TABLE IF NOT EXISTS case_suppressions (case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  scope TEXT NOT NULL, confirmed_at TEXT NOT NULL, erased INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS case_suppression_history (
  id INTEGER PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  scope TEXT NOT NULL, confirmed_at TEXT NOT NULL, erased INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS suppressions_by_case ON case_suppression_history(case_id,id);
CREATE TABLE IF NOT EXISTS case_identifier_history (
  id INTEGER PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  identifier_key TEXT NOT NULL,
  status TEXT NOT NULL,
  event_id INTEGER REFERENCES events(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS identifier_history_by_case ON case_identifier_history(case_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS identifier_history_event ON case_identifier_history(case_id,identifier_key,event_id);
CREATE UNIQUE INDEX IF NOT EXISTS identifier_history_baseline ON case_identifier_history(case_id,identifier_key) WHERE event_id IS NULL;
CREATE TABLE IF NOT EXISTS case_identifier_results (
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, identifier_key TEXT NOT NULL,
  status TEXT NOT NULL, PRIMARY KEY(case_id,identifier_key)
);
CREATE TABLE IF NOT EXISTS case_identifier_rounds (
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  targets TEXT NOT NULL, previous_status TEXT NOT NULL, archived_suppression INTEGER
);
CREATE TABLE IF NOT EXISTS office_postal_progress (
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE, remaining TEXT
);
CREATE TABLE IF NOT EXISTS profile_retry (
  space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE, next_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS profile_retry_due ON profile_retry(next_at);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, case_id TEXT REFERENCES cases(id) ON DELETE CASCADE, kind TEXT NOT NULL, detail TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, mode TEXT NOT NULL, payload TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'waiting', tries INTEGER DEFAULT 0, next_at INTEGER DEFAULT 0, lease TEXT, first_attempt INTEGER);
CREATE TABLE IF NOT EXISTS mail (id TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE, content TEXT NOT NULL, accepted TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS provider_receipts (
  receipt TEXT PRIMARY KEY, job TEXT UNIQUE NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  accepted_at INTEGER, copies_removed_at TEXT
);
CREATE TABLE IF NOT EXISTS broker_mail_evidence (
  job TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  message_id TEXT, delivered_at TEXT, failed_at TEXT
);
CREATE TABLE IF NOT EXISTS case_recipient_reports (
  id INTEGER PRIMARY KEY, job TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL, report TEXT NOT NULL, recorded_at TEXT NOT NULL,
  UNIQUE(job,fingerprint)
);
CREATE TABLE IF NOT EXISTS recipient_requests (
  initial_job TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  followup_job TEXT UNIQUE REFERENCES jobs(id) ON DELETE SET NULL, erased_at TEXT
);
CREATE INDEX IF NOT EXISTS recipient_requests_due ON recipient_requests(erased_at,initial_job)
  WHERE followup_job IS NULL;
CREATE TABLE IF NOT EXISTS broker_replies (
  id TEXT PRIMARY KEY, receipt_key TEXT NOT NULL UNIQUE,
  job TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  receipt TEXT NOT NULL, received_at TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'ready',
  next_at INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, lease TEXT
);
CREATE INDEX IF NOT EXISTS broker_replies_ready ON broker_replies(stage,next_at);
CREATE INDEX IF NOT EXISTS broker_replies_by_job ON broker_replies(job);
CREATE TABLE IF NOT EXISTS broker_delivery_envelopes (
  job TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE, payload TEXT NOT NULL, provider_key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS broker_send_cooldown (
  id INTEGER PRIMARY KEY CHECK(id=1), retry_at INTEGER NOT NULL, level INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS broker_delivery_leases (
  lease_hash TEXT PRIMARY KEY, job TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  worker TEXT NOT NULL, result_hash TEXT, released_at INTEGER);
CREATE INDEX IF NOT EXISTS broker_leases_job ON broker_delivery_leases(job);
CREATE TABLE IF NOT EXISTS pilot_grants (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL, email_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pilot_invites (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL, identity TEXT UNIQUE NOT NULL, scope TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pilot_scopes (space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE, identity TEXT UNIQUE NOT NULL, valid_until INTEGER NOT NULL, scope TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS automatic_policy (id INTEGER PRIMARY KEY CHECK(id=1), valid_until INTEGER NOT NULL, document TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS automatic_mail_sweep (
  id INTEGER PRIMARY KEY CHECK(id=1), revision TEXT NOT NULL, after_job INTEGER NOT NULL,
  through_job INTEGER, next_scan INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS automatic_scopes (space TEXT PRIMARY KEY REFERENCES pilot_scopes(space) ON DELETE CASCADE);
CREATE VIEW IF NOT EXISTS effective_pilot_scopes AS
  SELECT p.space,p.identity,p.scope,
    CASE WHEN a.space IS NULL THEN p.valid_until ELSE (SELECT valid_until FROM automatic_policy WHERE id=1) END AS valid_until
  FROM pilot_scopes p LEFT JOIN automatic_scopes a ON a.space=p.space;
CREATE TABLE IF NOT EXISTS automatic_coverage (
  space TEXT PRIMARY KEY REFERENCES automatic_scopes(space) ON DELETE CASCADE,
  enabled INTEGER NOT NULL, checked_policy TEXT
);
CREATE INDEX IF NOT EXISTS automatic_coverage_by_policy ON automatic_coverage(checked_policy,space) WHERE enabled=1;
CREATE TABLE IF NOT EXISTS recovery_credentials (space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE, token_hash TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS personal_routes (space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, broker TEXT NOT NULL, fingerprint TEXT NOT NULL, PRIMARY KEY(space,broker));
CREATE TABLE IF NOT EXISTS gmail_oauth (state_hash TEXT PRIMARY KEY, space TEXT UNIQUE NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, browser_hash TEXT NOT NULL, session_hash TEXT NOT NULL, expires INTEGER NOT NULL, verifier TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS gmail_oauth_expiry ON gmail_oauth(expires);
CREATE TABLE IF NOT EXISTS gmail_connections (space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE, identity TEXT UNIQUE NOT NULL, grant_data TEXT);
CREATE TABLE IF NOT EXISTS gmail_send_attempts (job TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE, attempted TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS office_tasks (id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, kind TEXT NOT NULL, stage TEXT NOT NULL, created TEXT NOT NULL, claim_hash TEXT, operator_started INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX IF NOT EXISTS office_active_task ON office_tasks(case_id) WHERE stage IN ('ready','claimed');
CREATE TABLE IF NOT EXISTS office_outbox (job TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE, task TEXT UNIQUE NOT NULL REFERENCES office_tasks(id) ON DELETE CASCADE, automatic INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS office_directory_submissions (
  task TEXT PRIMARY KEY REFERENCES office_tasks(id) ON DELETE CASCADE, target TEXT NOT NULL, evidence TEXT, submitted_at TEXT,
  CHECK ((evidence IS NULL) = (submitted_at IS NULL))
);
CREATE TABLE IF NOT EXISTS drp_requests (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  configuration TEXT NOT NULL, stage TEXT NOT NULL, remote_id TEXT, verification TEXT, next_at INTEGER NOT NULL,
  lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0, failures INTEGER NOT NULL DEFAULT 0, last_status TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS drp_active ON drp_requests(case_id) WHERE stage IN ('ready','sending','open','review');
CREATE INDEX IF NOT EXISTS drp_due ON drp_requests(stage,next_at,lease_until);
CREATE INDEX IF NOT EXISTS drp_by_case ON drp_requests(case_id);
CREATE TABLE IF NOT EXISTS drp_request_targets (
  request_id TEXT PRIMARY KEY NOT NULL REFERENCES drp_requests(id) ON DELETE CASCADE,
  identifier_key TEXT NOT NULL CHECK(length(identifier_key)=64 AND identifier_key NOT GLOB '*[^a-f0-9]*')
);
CREATE TABLE IF NOT EXISTS drp_tokens (configuration TEXT PRIMARY KEY, credential TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS drp_pair_leases (configuration TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS documents (space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, broker TEXT NOT NULL, pdf TEXT NOT NULL, PRIMARY KEY(space,broker));
CREATE TABLE IF NOT EXISTS authorizations (space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE, signed_at TEXT NOT NULL, document TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS recipient_tracking (
  space TEXT PRIMARY KEY REFERENCES authorizations(space) ON DELETE CASCADE,
  authorization_id TEXT NOT NULL, enabled INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS callbacks (provider TEXT NOT NULL, token TEXT NOT NULL, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, PRIMARY KEY(provider,token));
CREATE INDEX IF NOT EXISTS jobs_ready ON jobs(stage,next_at);
CREATE INDEX IF NOT EXISTS jobs_channel_ready ON jobs(mode,next_at) WHERE stage IN ('waiting','leased');
-- Record the ready time in Unix milliseconds. Existing zero dates stay eligible in their original order.
CREATE TRIGGER IF NOT EXISTS jobs_set_initial_ready_time
  AFTER INSERT ON jobs WHEN NEW.stage='waiting' AND NEW.next_at=0
  BEGIN
    UPDATE jobs SET next_at=CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER) WHERE id=NEW.id;
  END;
CREATE TRIGGER IF NOT EXISTS jobs_set_reopened_ready_time
  AFTER UPDATE OF stage ON jobs
  WHEN OLD.stage='scope_blocked' AND NEW.stage='waiting' AND NEW.next_at=0
  BEGIN
    UPDATE jobs SET next_at=CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER) WHERE id=NEW.id;
  END;
CREATE INDEX IF NOT EXISTS events_space_at ON events(space,at);
CREATE INDEX IF NOT EXISTS events_space_id ON events(space,id);
CREATE INDEX IF NOT EXISTS events_case_reference ON events(case_id) WHERE case_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS events_deadlines_by_case ON events(case_id,at) WHERE kind='deadline';
CREATE TABLE IF NOT EXISTS event_history_revisions (
  space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
  revision BLOB NOT NULL CHECK(length(revision)=16)
);
CREATE TRIGGER IF NOT EXISTS events_history_after_delete
  AFTER DELETE ON events BEGIN
    INSERT INTO event_history_revisions(space,revision)
    SELECT id,randomblob(16) FROM spaces WHERE id=OLD.space
    ON CONFLICT(space) DO UPDATE SET revision=excluded.revision;
  END;
CREATE TRIGGER IF NOT EXISTS events_history_after_update
  AFTER UPDATE ON events BEGIN
    INSERT INTO event_history_revisions(space,revision)
    SELECT id,randomblob(16) FROM spaces WHERE id IN (OLD.space,NEW.space)
    ON CONFLICT(space) DO UPDATE SET revision=excluded.revision;
  END;
-- log() appends with a generated ID. Explicit inserts and replacements may land below a cursor.
CREATE TRIGGER IF NOT EXISTS events_history_before_non_append
  BEFORE INSERT ON events WHEN NEW.id>0 AND (
    EXISTS (SELECT 1 FROM events WHERE space=NEW.space AND id>=NEW.id) OR
    EXISTS (SELECT 1 FROM events WHERE id=NEW.id)
  ) BEGIN
    INSERT INTO event_history_revisions(space,revision)
    SELECT id,randomblob(16) FROM spaces WHERE id IN (NEW.space,(SELECT space FROM events WHERE id=NEW.id))
    ON CONFLICT(space) DO UPDATE SET revision=excluded.revision;
  END;
CREATE INDEX IF NOT EXISTS cases_followup_due ON cases(due) WHERE due IS NOT NULL;
CREATE INDEX IF NOT EXISTS active_spaces_next_run ON spaces(next_run,id)
  WHERE demo=0 AND paused=0 AND mandate IS NOT NULL AND next_run IS NOT NULL;
CREATE INDEX IF NOT EXISTS scoped_spaces_without_cycle ON spaces(id)
  WHERE mandate IS NOT NULL AND next_run IS NULL;
CREATE INDEX IF NOT EXISTS guest_demo_age ON spaces(created)
  WHERE demo=1 AND mode='test' AND profile IS NULL AND mandate IS NULL AND next_run IS NULL
    AND paused=0 AND session_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS office_tasks_by_case ON office_tasks(case_id);
`);

function profileValuesNeedMigration() {
  const { sql } = db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='profile_values'").get() ?? {};
  if (typeof sql !== 'string') throw new Error('Das Schema für Profilangaben fehlt.');
  return !sql.includes("'advertisingId'");
}

if (profileValuesNeedMigration()) {
  // Disable cascades only on this connection while replacing the table. Recheck under the write lock.
  db.exec('PRAGMA foreign_keys=OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (profileValuesNeedMigration()) {
        db.exec(`
          CREATE TABLE profile_values_advertising_migration ${profileValuesSchema};
          INSERT INTO profile_values_advertising_migration (id,space,kind,lookup,value,professional,created_at)
            SELECT id,space,kind,lookup,value,professional,created_at FROM profile_values;
          DROP TABLE profile_values;
          ALTER TABLE profile_values_advertising_migration RENAME TO profile_values;
        `);
        if (db.prepare('PRAGMA foreign_key_check').get())
          throw new Error('Fremdschlüsselprüfung nach Migration der Profilangaben fehlgeschlagen.');
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.exec('PRAGMA foreign_keys=ON');
  }
}

// Keep existing local workspaces usable after introducing follow-ups.
db.exec('BEGIN IMMEDIATE');
try {
  const verificationColumns = db.prepare('PRAGMA table_info(account_verification_intents)').all();
  if (!verificationColumns.some(({ name }) => name === 'owner_session'))
    db.exec('ALTER TABLE account_verification_intents ADD COLUMN owner_session TEXT REFERENCES account_sessions(token_hash) ON DELETE CASCADE');
  if (!verificationColumns.some(({ name }) => name === 'owner_space'))
    db.exec('ALTER TABLE account_verification_intents ADD COLUMN owner_space TEXT REFERENCES spaces(id) ON DELETE CASCADE');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS account_verification_owner ON account_verification_intents(owner_session) WHERE owner_session IS NOT NULL');
  const receiptColumns = db.prepare('PRAGMA table_info(provider_receipts)').all();
  if (!receiptColumns.some(({ name }) => name === 'accepted_at'))
    db.exec('ALTER TABLE provider_receipts ADD COLUMN accepted_at INTEGER');
  if (!receiptColumns.some(({ name }) => name === 'copies_removed_at'))
    db.exec('ALTER TABLE provider_receipts ADD COLUMN copies_removed_at TEXT');
  db.exec(`CREATE INDEX IF NOT EXISTS broker_mail_copy_age ON provider_receipts(accepted_at,job)
    WHERE copies_removed_at IS NULL`);
  if (
    !db.prepare('PRAGMA table_info(office_tasks)').all().some(({ name }) => name === 'operator_started')
  ) {
    db.exec('ALTER TABLE office_tasks ADD COLUMN operator_started INTEGER NOT NULL DEFAULT 0');
    db.exec("UPDATE office_tasks SET operator_started=1 WHERE stage IN ('claimed','unclear')");
  }
  if (
    !db.prepare('PRAGMA table_info(office_outbox)').all().some(({ name }) => name === 'automatic')
  )
    db.exec('ALTER TABLE office_outbox ADD COLUMN automatic INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(office_outbox)').all().some(({ name }) => name === 'postal_target'))
    db.exec('ALTER TABLE office_outbox ADD COLUMN postal_target TEXT');
  if (
    !db
      .prepare('PRAGMA table_info(jobs)')
      .all()
      .some((column) => column.name === 'kind')
  )
    db.exec("ALTER TABLE jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'initial'");
  db.exec('CREATE INDEX IF NOT EXISTS jobs_by_case_and_kind ON jobs(case_id,kind)');
  db.exec(`CREATE INDEX IF NOT EXISTS jobs_held_initial_mail ON jobs(stage)
    WHERE stage='scope_blocked' AND mode='live' AND kind='initial'`);
  db.exec(`CREATE INDEX IF NOT EXISTS jobs_case_rounds ON jobs(case_id)
    WHERE kind<>'recipient-followup'`);
  if (
    !db
      .prepare('PRAGMA table_info(broker_delivery_leases)')
      .all()
      .some(({ name }) => name === 'released_at')
  )
    db.exec('ALTER TABLE broker_delivery_leases ADD COLUMN released_at INTEGER');
  if (
    !db
      .prepare('PRAGMA table_info(authorizations)')
      .all()
      .some(({ name }) => name === 'revision')
  )
    db.exec('ALTER TABLE authorizations ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');
  if (
    db.prepare("SELECT 1 FROM office_tasks WHERE stage='waiting_person' LIMIT 1").get() ||
    db.prepare('SELECT 1 FROM drp_requests WHERE verification IS NOT NULL LIMIT 1').get()
  ) {
    db.exec(`
      UPDATE cases SET status='review' WHERE status='action' AND (
        EXISTS(SELECT 1 FROM office_tasks WHERE case_id=cases.id AND stage='waiting_person') OR
        EXISTS(SELECT 1 FROM drp_requests WHERE case_id=cases.id AND verification IS NOT NULL)
      );
      UPDATE office_tasks SET stage='unclear',claim_hash=NULL WHERE stage='waiting_person';
      UPDATE drp_requests SET verification=NULL WHERE verification IS NOT NULL;
    `);
  }
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
}
export const now = () => new Date().toISOString();
export const digest = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');
export const privateIndex = (namespace: string, value: string) =>
  createHmac('sha256', key)
    .update(namespace + '\0' + value)
    .digest('hex');
export const mailboxAuth = digest(Buffer.concat([key, Buffer.from('local-mail-port-v1')]));
export function seal(value: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
}
export function unseal<T = unknown>(value: string): T {
  const buf = Buffer.from(value, 'base64');
  const d = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
}
export function readTransaction<T>(fn: () => T): T {
  return db.isTransaction ? fn() : transaction(fn, 'read');
}

export function transaction<T>(fn: () => T, mode: 'write' | 'read' = 'write'): T {
  db.exec(mode === 'read' ? 'BEGIN DEFERRED' : 'BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
export function log(space: string, cid: string | null, kind: string, detail: string, at = now()) {
  const event = db.prepare('INSERT INTO events(space,case_id,kind,detail,at) VALUES (?,?,?,?,?)').run(
    space,
    cid,
    kind,
    seal(detail),
    at,
  );
  return Number(event.lastInsertRowid);
}
export function setStatus(c: { id: string; space: string }, status: string, detail: string, at = now()) {
  db.prepare('UPDATE cases SET status=?,updated=? WHERE id=?').run(status, at, c.id);
  return log(c.space, c.id, status, detail, at);
}
export const brokers = brokerCatalog.parse(JSON.parse(readFileSync(join(root, 'data/brokers.json'), 'utf8')));
export const brokerById = new Map(brokers.map((b) => [b.id, b]));
export const eu = 'AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(
  ' ',
);
export const countries = [...eu, 'CH', 'NO', 'GB', 'CA', 'US', 'US-CA'];
export const matches = (b: Pick<Broker, 'regions'>, country: string) =>
  b.regions.includes(country) ||
  (eu.includes(country) && b.regions.includes('EU')) ||
  (country === 'US-CA' && b.regions.includes('US'));
export function nextMonth(iso: string, months = 1) {
  const d = new Date(iso),
    day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}
