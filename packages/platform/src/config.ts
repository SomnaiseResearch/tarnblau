import type { MailSettings } from '@tarnblau/mail/html';
import { z } from 'zod';

/**
 * Runtime configuration shared by all services, validated once at start. Development defaults keep `npm run dev`
 * working without any setup; production refuses to start with missing operator or origin settings.
 */
const schema = z
  .object({
    TB_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().min(1).default('postgres://tarnblau:tarnblau@localhost:55432/tarnblau'),
    TB_PUBLIC_ORIGIN: z.url().default('http://localhost:3000'),
    // Optional own host for the app (account pages and sign-in), for example https://app.example.org. Unset, the
    // app runs under TB_PUBLIC_ORIGIN next to the website.
    TB_APP_ORIGIN: z.url().optional(),
    TB_BRAND_NAME: z.string().min(1).max(60).default('Tarnblau'),
    TB_OPERATOR_NAME: z.string().min(1).max(160).default('Tarnblau (local development)'),
    TB_OPERATOR_ADDRESS: z.string().min(1).max(300).default('Address not configured'),
    TB_OPERATOR_EMAIL: z.email().default('privacy@localhost.test'),
    TB_OPERATOR_WEBSITE: z.url().optional(),
    // Register entry and representatives, as in the imprint; e-mail footers show them as written.
    TB_OPERATOR_REGISTER: z.string().max(200).optional(),
    TB_OPERATOR_REPRESENTATIVE: z.string().max(200).optional(),
    TB_REQUESTS_FROM: z.email().default('requests@localhost.test'),
    TB_ACCOUNT_FROM: z.email().default('hello@localhost.test'),
    // How replies come back. "domain": every letter carries its own reply address on TB_INBOUND_DOMAIN (own domain,
    // MX records). "mailbox": letters go out from one ordinary mailbox (TB_REQUESTS_FROM, sent through TB_SMTP_URL)
    // and the replies are read from that mailbox over IMAP (TB_IMAP_URL); no domain and no DNS records needed.
    TB_MAIL_MODE: z.enum(['domain', 'mailbox']).default('domain'),
    TB_INBOUND_DOMAIN: z
      .string()
      .regex(/^[a-z0-9.-]+$/)
      .default('inbound.localhost.test'),
    TB_SEND_TO_UNVERIFIED_BROKERS: z
      .enum(['0', '1'])
      .default('0')
      .transform((v) => v === '1'),
    // Public sign-up. Off in production unless set: it may be a legal service under the RDG (docs/self-hosting.md).
    TB_PUBLIC_SIGNUP: z.enum(['0', '1']).optional(),
    // Addresses that may still sign up while public sign-up is closed (a private instance), separated by commas.
    TB_SIGNUP_ALLOWLIST: z
      .string()
      .optional()
      .transform(
        (value) =>
          new Set(
            (value ?? '')
              .split(',')
              .map((address) => address.trim().toLowerCase())
              .filter(Boolean),
          ),
      ),
    // Months after which entries of the security log (audit_events) are deleted; the privacy notice states it.
    TB_RETENTION_SECURITY_LOG_MONTHS: z.coerce.number().int().min(1).max(120).default(12),
    // Hard bounces for the same broker in 30 days before pausing it automatically (0 disables automatic pausing).
    TB_BOUNCE_PAUSE_AFTER: z.coerce.number().int().min(0).max(100).default(3),
    // Optional redacted LLM fallback for unclear broker replies. Off by default; never gives the engine internet access.
    TB_LLM_MODE: z.enum(['off', 'shadow', 'safe', 'full']).default('off'),
    TB_LLM_VERIFIER_MODE: z.enum(['off', 'auto', 'always']).default('auto'),
    // Which replies the model reads: only those the rules cannot place (unclear), or every reply as a cross-check (all).
    TB_LLM_SCOPE: z.enum(['unclear', 'all']).default('unclear'),
    TB_CLASSIFIER_URL: z.url().optional(),
    TB_CLASSIFIER_TOKEN: z.string().min(1).optional(),
    // Optional form robot (Compose profile "robot"): files broker forms the person approved, case by case.
    TB_ROBOT_URL: z.url().optional(),
    TB_ROBOT_TOKEN: z.string().min(1).optional(),
    TB_LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(45000),
  })
  .superRefine((config, ctx) => {
    if (config.TB_ENV !== 'production') return;
    const require = (key: keyof typeof config, ok: boolean, message: string) => {
      if (!ok) ctx.addIssue({ code: 'custom', path: [key], message });
    };
    require('TB_PUBLIC_ORIGIN', config.TB_PUBLIC_ORIGIN.startsWith(
      'https://',
    ), 'must be an https origin in production');
    require('TB_APP_ORIGIN', !config.TB_APP_ORIGIN ||
      config.TB_APP_ORIGIN.startsWith('https://'), 'must be an https origin in production');
    require('TB_OPERATOR_NAME', !config.TB_OPERATOR_NAME.includes(
      'local development',
    ), 'set the legal name of the operator');
    require('TB_OPERATOR_ADDRESS', config.TB_OPERATOR_ADDRESS !== 'Address not configured', 'set the postal address');
    require('TB_OPERATOR_EMAIL', !config.TB_OPERATOR_EMAIL.endsWith('.test'), 'set a monitored privacy address');
    require('TB_REQUESTS_FROM', !config.TB_REQUESTS_FROM.endsWith('.test'), 'set the sender of request letters');
    require('TB_ACCOUNT_FROM', !config.TB_ACCOUNT_FROM.endsWith('.test'), 'set the sender of account mail');
    require('TB_INBOUND_DOMAIN', config.TB_MAIL_MODE === 'mailbox' ||
      !config.TB_INBOUND_DOMAIN.endsWith('.test'), 'set the domain that receives replies, or use TB_MAIL_MODE=mailbox');
    require('TB_SEND_TO_UNVERIFIED_BROKERS', !config.TB_SEND_TO_UNVERIFIED_BROKERS, 'is not allowed in production');
  });

export type Config = z.infer<typeof schema>;

/** Whether anybody may create an account: on by default outside production, off in production unless enabled. */
export function publicSignup(config: Pick<Config, 'TB_ENV' | 'TB_PUBLIC_SIGNUP'>): boolean {
  return config.TB_PUBLIC_SIGNUP ? config.TB_PUBLIC_SIGNUP === '1' : config.TB_ENV !== 'production';
}

/**
 * Whether this address may create an account: anybody while sign-up is public, otherwise only the addresses on
 * TB_SIGNUP_ALLOWLIST.
 */
export function mayCreateAccount(
  config: Pick<Config, 'TB_ENV' | 'TB_PUBLIC_SIGNUP' | 'TB_SIGNUP_ALLOWLIST'>,
  email: string,
): boolean {
  return publicSignup(config) || config.TB_SIGNUP_ALLOWLIST.has(email.trim().toLowerCase());
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Compose passes unset variables as empty strings; treat them as missing, so defaults and production checks apply.
  const set = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value.trim() !== ''));
  const parsed = schema.safeParse(set);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}

/** Brand, origin and operator details for the HTML mails. */
export function mailSettings(config: Config): MailSettings {
  return {
    brand: config.TB_BRAND_NAME,
    origin: new URL(config.TB_PUBLIC_ORIGIN).origin,
    appOrigin: new URL(config.TB_APP_ORIGIN ?? config.TB_PUBLIC_ORIGIN).origin,
    operator: {
      name: config.TB_OPERATOR_NAME,
      address: config.TB_OPERATOR_ADDRESS,
      legal: [config.TB_OPERATOR_REGISTER, config.TB_OPERATOR_REPRESENTATIVE]
        .map((value) => value?.trim() ?? '')
        .filter(Boolean),
    },
  };
}

/** The agent identity used in letters and the authorisation. */
export function agentFrom(config: Config) {
  return {
    name: config.TB_OPERATOR_NAME,
    address: config.TB_OPERATOR_ADDRESS,
    email: config.TB_OPERATOR_EMAIL,
    website: config.TB_OPERATOR_WEBSITE,
    register: config.TB_OPERATOR_REGISTER,
    representative: config.TB_OPERATOR_REPRESENTATIVE,
    brand: config.TB_BRAND_NAME,
    origin: config.TB_PUBLIC_ORIGIN.replace(/\/$/, ''),
  };
}
