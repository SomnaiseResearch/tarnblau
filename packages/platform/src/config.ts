import type { MailSettings } from '@forget-me/mail/html';
import { z } from 'zod';

/**
 * Runtime configuration shared by all services, validated once at start. Development defaults keep `npm run dev`
 * working without any setup; production refuses to start with missing operator or origin settings.
 */
const schema = z
  .object({
    FM_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().min(1).default('postgres://forgetme:forgetme@localhost:55432/forgetme'),
    FM_PUBLIC_ORIGIN: z.url().default('http://localhost:3000'),
    FM_BRAND_NAME: z.string().min(1).max(60).default('Forget Me'),
    FM_OPERATOR_NAME: z.string().min(1).max(160).default('Forget Me (local development)'),
    FM_OPERATOR_ADDRESS: z.string().min(1).max(300).default('Address not configured'),
    FM_OPERATOR_EMAIL: z.email().default('privacy@localhost.test'),
    FM_OPERATOR_WEBSITE: z.url().optional(),
    // Register entry and representatives, as in the imprint; e-mail footers show them as written.
    FM_OPERATOR_REGISTER: z.string().max(200).optional(),
    FM_OPERATOR_REPRESENTATIVE: z.string().max(200).optional(),
    FM_REQUESTS_FROM: z.email().default('requests@localhost.test'),
    FM_ACCOUNT_FROM: z.email().default('hello@localhost.test'),
    FM_INBOUND_DOMAIN: z
      .string()
      .regex(/^[a-z0-9.-]+$/)
      .default('inbound.localhost.test'),
    FM_SEND_TO_UNVERIFIED_BROKERS: z
      .enum(['0', '1'])
      .default('0')
      .transform((v) => v === '1'),
    // Public sign-up. Off in production unless set: it may be a legal service under the RDG (docs/self-hosting.md).
    FM_PUBLIC_SIGNUP: z.enum(['0', '1']).optional(),
    // Months after which entries of the security log (audit_events) are deleted; the privacy notice states it.
    FM_RETENTION_SECURITY_LOG_MONTHS: z.coerce.number().int().min(1).max(120).default(12),
  })
  .superRefine((config, ctx) => {
    if (config.FM_ENV !== 'production') return;
    const require = (key: keyof typeof config, ok: boolean, message: string) => {
      if (!ok) ctx.addIssue({ code: 'custom', path: [key], message });
    };
    require('FM_PUBLIC_ORIGIN', config.FM_PUBLIC_ORIGIN.startsWith(
      'https://',
    ), 'must be an https origin in production');
    require('FM_OPERATOR_NAME', !config.FM_OPERATOR_NAME.includes(
      'local development',
    ), 'set the legal name of the operator');
    require('FM_OPERATOR_ADDRESS', config.FM_OPERATOR_ADDRESS !== 'Address not configured', 'set the postal address');
    require('FM_OPERATOR_EMAIL', !config.FM_OPERATOR_EMAIL.endsWith('.test'), 'set a monitored privacy address');
    require('FM_REQUESTS_FROM', !config.FM_REQUESTS_FROM.endsWith('.test'), 'set the sender of request letters');
    require('FM_ACCOUNT_FROM', !config.FM_ACCOUNT_FROM.endsWith('.test'), 'set the sender of account mail');
    require('FM_INBOUND_DOMAIN', !config.FM_INBOUND_DOMAIN.endsWith('.test'), 'set the domain that receives replies');
    require('FM_SEND_TO_UNVERIFIED_BROKERS', !config.FM_SEND_TO_UNVERIFIED_BROKERS, 'is not allowed in production');
  });

export type Config = z.infer<typeof schema>;

/** Whether anybody may create an account: on by default outside production, off in production unless enabled. */
export function publicSignup(config: Pick<Config, 'FM_ENV' | 'FM_PUBLIC_SIGNUP'>): boolean {
  return config.FM_PUBLIC_SIGNUP ? config.FM_PUBLIC_SIGNUP === '1' : config.FM_ENV !== 'production';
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
    brand: config.FM_BRAND_NAME,
    origin: config.FM_PUBLIC_ORIGIN.replace(/\/+$/, ''),
    operator: {
      name: config.FM_OPERATOR_NAME,
      address: config.FM_OPERATOR_ADDRESS,
      legal: [config.FM_OPERATOR_REGISTER, config.FM_OPERATOR_REPRESENTATIVE]
        .map((value) => value?.trim() ?? '')
        .filter(Boolean),
    },
  };
}

/** The agent identity used in letters and the authorisation. */
export function agentFrom(config: Config) {
  return {
    name: config.FM_OPERATOR_NAME,
    address: config.FM_OPERATOR_ADDRESS,
    email: config.FM_OPERATOR_EMAIL,
    website: config.FM_OPERATOR_WEBSITE,
    register: config.FM_OPERATOR_REGISTER,
    representative: config.FM_OPERATOR_REPRESENTATIVE,
    brand: config.FM_BRAND_NAME,
    origin: config.FM_PUBLIC_ORIGIN.replace(/\/$/, ''),
  };
}
