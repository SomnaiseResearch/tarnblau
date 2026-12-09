import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgSchema,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Database schema. Personal data is stored only as ciphertext (`*_enc`, see packages/security) or as keyed blind
 * indexes (`*_index`). Plain columns hold identifiers, states and timestamps that the services need for scheduling.
 * Migrations in ../migrations are plain SQL so that services in other languages can share the schema.
 */

const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType() {
    return 'bytea';
  },
  fromDriver(value) {
    return Buffer.from(value);
  },
});

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const at = (name: string) => timestamp(name, { withTimezone: true });

/**
 * Wrapped data encryption keys live in their own schema. Back it up separately and with a short retention: once a
 * key is deleted here, the subject's ciphertext in every data backup is unreadable.
 */
export const keystore = pgSchema('keystore');

export const dataKeys = keystore.table('data_keys', {
  subject: text('subject').primaryKey(),
  wrapped: bytea('wrapped').notNull(),
  keyId: text('key_id').notNull(),
  createdAt: createdAt(),
  rotatedAt: at('rotated_at'),
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  emailIndex: bytea('email_index').notNull().unique(),
  emailEnc: bytea('email_enc').notNull(),
  passwordHash: text('password_hash').notNull(),
  emailVerifiedAt: at('email_verified_at'),
  locale: text('locale').notNull().default('en'),
  role: text('role', { enum: ['user', 'operator', 'admin'] })
    .notNull()
    .default('user'),
  totpSecretEnc: bytea('totp_secret_enc'),
  totpEnabledAt: at('totp_enabled_at'),
  totpLastCounter: bigint('totp_last_counter', { mode: 'number' }),
  notifyDigest: boolean('notify_digest').notNull().default(true),
  /** Whether unclear broker replies may be pre-classified via redacted EU inference (opt-out for vulnerable users). */
  aiClassification: boolean('ai_classification').notNull().default(true),
  digestSentAt: at('digest_sent_at'),
  /** Version, time and language of the terms accepted at sign-up, and when the person confirmed being of age. */
  termsVersion: text('terms_version'),
  termsAcceptedAt: at('terms_accepted_at'),
  termsLocale: text('terms_locale'),
  adultConfirmedAt: at('adult_confirmed_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    stage: text('stage', { enum: ['mfa', 'full'] }).notNull(),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    lastSeenAt: at('last_seen_at').notNull().defaultNow(),
    expiresAt: at('expires_at').notNull(),
    reauthenticatedAt: at('reauthenticated_at'),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expiry_idx').on(t.expiresAt)],
);

/**
 * Invitations an admin gives while public sign-up is closed: only the invited address may sign up. The address is
 * kept encrypted with the system key plus a blind index; the row goes once the account is verified or it expires.
 */
export const invitations = pgTable('invitations', {
  id: uuid('id').primaryKey(),
  emailIndex: bytea('email_index').notNull().unique(),
  emailEnc: bytea('email_enc').notNull(),
  locale: text('locale').notNull().default('en'),
  invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  expiresAt: at('expires_at').notNull(),
});

export const oneTimeCodes = pgTable(
  'one_time_codes',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: text('purpose', { enum: ['verify-email', 'reset-password', 'verify-identifier'] }).notNull(),
    targetId: uuid('target_id'),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: at('expires_at').notNull(),
    consumedAt: at('consumed_at'),
    createdAt: createdAt(),
  },
  (t) => [index('one_time_codes_user_idx').on(t.userId, t.purpose)],
);

export const recoveryCodes = pgTable(
  'recovery_codes',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: at('used_at'),
    createdAt: createdAt(),
  },
  (t) => [index('recovery_codes_user_idx').on(t.userId)],
);

export const rateLimits = pgTable('rate_limits', {
  key: text('key').primaryKey(),
  windowStart: at('window_start').notNull(),
  count: integer('count').notNull(),
});

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    actor: text('actor', { enum: ['user', 'operator', 'system'] }).notNull(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    meta: jsonb('meta').$type<Record<string, string | number | boolean | null>>(),
    createdAt: createdAt(),
  },
  (t) => [index('audit_events_user_idx').on(t.userId, t.createdAt), index('audit_events_created_idx').on(t.createdAt)],
);

export const profiles = pgTable(
  'profiles',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    country: text('country').notNull(),
    california: boolean('california').notNull().default(false),
    status: text('status', { enum: ['draft', 'active', 'paused', 'revoked'] })
      .notNull()
      .default('draft'),
    namesEnc: bytea('names_enc').notNull(),
    birthDateEnc: bytea('birth_date_enc'),
    intervalMonths: integer('interval_months').notNull().default(3),
    includeNewBrokers: boolean('include_new_brokers').notNull().default(true),
    /** Identifier kinds the person allows us to send where a broker only lists them as helpful (opt-in). */
    optionalKinds: text('optional_kinds').array().notNull().default(sql`'{}'::text[]`),
    /** When the person agreed to requests to brokers outside the EEA without an adequacy decision; null if not. */
    thirdCountryConsentAt: at('third_country_consent_at'),
    /**
     * When the person chose to include credit bureaus; null if not. A deletion there can affect credit reports and
     * may need a case by case assessment, so they are left out unless the person asks for them.
     */
    creditBureausAt: at('credit_bureaus_at'),
    /**
     * When the person chose to include brokers whose data is only about people at work (sales contact databases,
     * company information, professional directories); null if not. They hold nothing about a private person.
     */
    professionalListingsAt: at('professional_listings_at'),
    activatedAt: at('activated_at'),
    nextCycleAt: at('next_cycle_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('profiles_cycle_idx').on(t.status, t.nextCycleAt)],
);

export const identifierKinds = ['email', 'workEmail', 'phone', 'address', 'profileUrl', 'advertisingId'] as const;
export type IdentifierKind = (typeof identifierKinds)[number];

export const identifiers = pgTable(
  'identifiers',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: identifierKinds }).notNull(),
    valueEnc: bytea('value_enc').notNull(),
    valueIndex: bytea('value_index').notNull(),
    verifiedAt: at('verified_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('identifiers_unique_value').on(t.userId, t.kind, t.valueIndex),
    index('identifiers_value_idx').on(t.valueIndex),
  ],
);

export const authorizations = pgTable(
  'authorizations',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    version: text('version').notNull(),
    locale: text('locale').notNull(),
    signedNameEnc: bytea('signed_name_enc').notNull(),
    documentEnc: bytea('document_enc').notNull(),
    documentSha256: text('document_sha256').notNull(),
    /** The signature as drawn (strokes, encrypted with the person's key); null when signed by typing the name. */
    signatureEnc: bytea('signature_enc'),
    /** How the person signed: drawn on screen, or typed (the accessible alternative); null before version 2026-12-4. */
    signatureMethod: text('signature_method', { enum: ['drawn', 'typed'] }),
    scope: jsonb('scope').$type<{ countries: string[]; includeNewBrokers: boolean; brokerIds: string[] }>().notNull(),
    signedAt: at('signed_at').notNull(),
    revokedAt: at('revoked_at'),
    createdAt: createdAt(),
  },
  (t) => [index('authorizations_user_idx').on(t.userId)],
);

export const brokerExclusions = pgTable(
  'broker_exclusions',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    brokerId: text('broker_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.brokerId] })],
);

/** Operational switch to pause a broker (wrong address, complaints) without a catalog release. */
export const brokerOverrides = pgTable('broker_overrides', {
  brokerId: text('broker_id').primaryKey(),
  paused: boolean('paused').notNull().default(false),
  reason: text('reason'),
  /**
   * Domains an operator confirmed as the broker's own after a reply from there passed DMARC, such as its external data
   * protection officer. Replies from them count like replies from the catalog's domains, for every person.
   */
  replyDomains: jsonb('reply_domains').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  updatedBy: uuid('updated_by'),
  updatedAt: updatedAt(),
});

/**
 * Anonymized structural template cache for repeating broker macro replies. Holds only a SHA-256 hash of the
 * PII-redacted structure per broker domain, never plaintext or user identifiers, so repeating replies cost 0 tokens.
 */
export const brokerTemplateCache = pgTable(
  'broker_template_cache',
  {
    brokerDomain: text('broker_domain').notNull(),
    templateHash: text('template_hash').notNull(),
    label: text('label').notNull(),
    requestedDetails: jsonb('requested_details').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    source: text('source', { enum: ['operator', 'model'] }).notNull(),
    hits: integer('hits').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.brokerDomain, t.templateHash] })],
);

export const catalogCheckKinds = ['mx', 'http'] as const;
export const catalogCheckStatuses = ['ok', 'failed', 'unknown', 'skipped'] as const;

/**
 * Results of the catalog monitor (services/catalog-monitor, Go): whether a broker's privacy mail domain receives mail
 * and whether its pages answer. One row per broker and target; consecutive failures drive automatic pauses.
 */
export const catalogChecks = pgTable(
  'catalog_checks',
  {
    brokerId: text('broker_id').notNull(),
    kind: text('kind', { enum: catalogCheckKinds }).notNull(),
    target: text('target').notNull(),
    status: text('status', { enum: catalogCheckStatuses }).notNull(),
    detail: text('detail'),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.brokerId, t.kind, t.target] }), index('catalog_checks_status_idx').on(t.status)],
);

export const caseStatuses = [
  'queued',
  'sent',
  'awaiting-reply',
  'action-needed',
  'completed',
  'failed',
  'cancelled',
] as const;
export const caseOutcomes = ['deleted', 'no-data', 'suppressed', 'rejected', 'unresponsive', 'unsupported'] as const;
export type CaseStatus = (typeof caseStatuses)[number];
export type CaseOutcome = (typeof caseOutcomes)[number];

export const cases = pgTable(
  'cases',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    brokerId: text('broker_id').notNull(),
    status: text('status', { enum: caseStatuses }).notNull().default('queued'),
    outcome: text('outcome', { enum: caseOutcomes }),
    round: integer('round').notNull().default(1),
    nextActionAt: at('next_action_at'),
    lastEventAt: at('last_event_at').notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('cases_user_broker').on(t.userId, t.brokerId),
    index('cases_status_idx').on(t.status, t.nextActionAt),
    index('cases_user_idx').on(t.userId, t.lastEventAt),
  ],
);

export const requestStatuses = [
  'draft',
  'queued',
  'sent',
  'delivered',
  'replied',
  'overdue',
  'closed',
  'failed',
] as const;
export type RequestStatus = (typeof requestStatuses)[number];

export const requests = pgTable(
  'requests',
  {
    id: uuid('id').primaryKey(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    round: integer('round').notNull(),
    channel: text('channel', { enum: ['email', 'assisted'] }).notNull(),
    // Who filed the request outside our e-mail: the person on the broker's form or by letter, or our team. A broker
    // answers a person who filed themselves directly, so at the deadline we ask them instead of reminding the broker.
    submittedBy: text('submitted_by', { enum: ['person', 'team', 'robot'] }),
    /** "person" when the broker answers the person directly (their own filing, or a form our robot filled with their address). */
    repliesTo: text('replies_to', { enum: ['person'] }),
    status: text('status', { enum: requestStatuses }).notNull().default('draft'),
    language: text('language').notNull(),
    jurisdiction: text('jurisdiction', { enum: ['gdpr', 'uk-gdpr', 'ch-fadp', 'ccpa', 'generic'] }).notNull(),
    identifierIds: jsonb('identifier_ids').$type<string[]>().notNull(),
    followupsSent: integer('followups_sent').notNull().default(0),
    identityRepliesSent: integer('identity_replies_sent').notNull().default(0),
    sentAt: at('sent_at'),
    deliveredAt: at('delivered_at'),
    dueAt: at('due_at'),
    closedAt: at('closed_at'),
    outcome: text('outcome', { enum: caseOutcomes }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('requests_case_round').on(t.caseId, t.round), index('requests_due_idx').on(t.status, t.dueAt)],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id').references(() => cases.id, { onDelete: 'cascade' }),
    requestId: uuid('request_id').references(() => requests.id, { onDelete: 'cascade' }),
    direction: text('direction', { enum: ['outbound', 'inbound'] }).notNull(),
    kind: text('kind', {
      enum: [
        'request',
        'followup',
        'identity-reply',
        'form-pushback',
        'info-reply',
        'clarification-reply',
        'redirect',
        'form-submission',
        'broker-reply',
        'notification',
        'unmatched',
        'bounce',
      ],
    }).notNull(),
    status: text('status', {
      enum: ['queued', 'sending', 'sent', 'delivered', 'bounced', 'failed', 'received', 'classified', 'review'],
    }).notNull(),
    replyToken: text('reply_token').unique(),
    messageIdHeader: text('message_id_header'),
    inReplyTo: text('in_reply_to'),
    provider: text('provider'),
    providerId: text('provider_id'),
    recipientDomain: text('recipient_domain'),
    senderDomain: text('sender_domain'),
    contentEnc: bytea('content_enc'),
    /** Keyed HMAC-SHA256 of the content (blind-index key, purpose messages.content), never a plain hash. */
    contentSha256: text('content_sha256'),
    classification: jsonb('classification').$type<{
      label: string;
      confidence: number;
      rule: string | null;
      method: 'rules' | 'model' | 'operator';
      suggestion?: {
        label: string;
        confidence: number;
        model: string;
        evidenceQuote: string;
        requestedDetails?: string[];
        redirectEmailIndex?: number;
        verifier?: {
          approved: boolean;
          label: string;
          confidence: number;
          model: string;
          rationale: string;
          requestedDetails?: string[];
        } | null;
        reason: string;
      } | null;
      verifier?: {
        approved: boolean;
        model: string;
        confidence: number;
        rationale?: string;
      } | null;
      reprocessedAt?: string;
    }>(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    createdAt: createdAt(),
    sentAt: at('sent_at'),
    receivedAt: at('received_at'),
    contentPurgedAt: at('content_purged_at'),
  },
  (t) => [
    index('messages_case_idx').on(t.caseId, t.createdAt),
    index('messages_status_idx').on(t.direction, t.status),
    index('messages_message_id_idx').on(t.messageIdHeader),
    // One row per received mail, also when two inbound replicas poll the same mailbox at once.
    uniqueIndex('messages_inbound_message_id_unique')
      .on(t.messageIdHeader)
      .where(sql`${t.direction} = 'inbound' and ${t.messageIdHeader} is not null`),
    index('messages_provider_idx').on(t.provider, t.providerId),
  ],
);

export const caseEvents = pgTable(
  'case_events',
  {
    id: uuid('id').primaryKey(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    data: jsonb('data').$type<Record<string, string | number | boolean | null>>(),
    createdAt: createdAt(),
  },
  (t) => [
    index('case_events_case_idx').on(t.caseId, t.createdAt),
    index('case_events_user_idx').on(t.userId, t.createdAt),
  ],
);

/**
 * Work queue shared by all services, whatever language they are written in. Workers claim due rows with
 * `FOR UPDATE SKIP LOCKED`, so any number of replicas can run. Payloads carry ids only, never personal data.
 */
export const jobs = pgTable(
  'jobs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    queue: text('queue').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    uniqueKey: text('unique_key').unique(),
    runAt: at('run_at').notNull().defaultNow(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(8),
    lockedBy: text('locked_by'),
    lockedUntil: at('locked_until'),
    lastError: text('last_error'),
    deadAt: at('dead_at'),
    createdAt: createdAt(),
  },
  (t) => [index('jobs_due_idx').on(t.queue, t.runAt).where(sql`dead_at IS NULL`)],
);
