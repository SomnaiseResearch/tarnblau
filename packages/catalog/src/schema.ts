import { z } from 'zod';
import { categories, dataCategories, identifierKinds, jurisdictions, residenceCountries } from './taxonomy.ts';

/**
 * One data broker. Every factual field must be backed by a source with a short verbatim quote, so that anybody can
 * re-check the entry. See docs/catalog.md for the contribution guide.
 */

const https = z.url({ protocol: /^https$/ });
const text = z.string().trim().min(1).max(600);
const noDashes = (value: string) => !/[–—]/.test(value);
const copy = text.refine(noDashes, 'use a period, comma or colon instead of an en or em dash');
const localized = z.strictObject({ en: copy, de: copy });
const note = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine(noDashes, 'use a period, comma or colon instead of an en or em dash');
const localizedNote = z.strictObject({ en: note, de: note });
// Privacy mailboxes may use any RFC 5322 local-part character (legal&compliance@...); the domain must be dotted.
const mailbox = z.email({
  pattern: /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/,
});
const hostname = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);
const isoDate = z.iso.date();

export const sourceFields = [
  'exists',
  'email',
  'replyDomains',
  'formUrl',
  'postal',
  'identifiers',
  'agents',
  'identityCheck',
  'suppressionList',
  'jurisdictions',
  'dataCategories',
  'summary',
  'defunct',
] as const;

export const sourceSchema = z.strictObject({
  url: https,
  evidence: z.string().trim().min(1).max(400).optional(),
  supports: z.array(z.enum(sourceFields)).min(1),
  checkedAt: isoDate,
  robots: z.enum(['allowed', 'disallowed', 'unknown']).optional(),
});

export const agentPolicies = ['accepted', 'accepted-with-signed-mandate', 'not-accepted', 'unclear'] as const;
export const identityChecks = ['none', 'email-confirmation', 'may-request-id', 'id-required', 'unknown'] as const;
export const automationModes = ['email', 'assisted', 'unsupported'] as const;

export const removalSchema = z.strictObject({
  email: mailbox.nullable(),
  emailLanguages: z.array(z.string().regex(/^[a-z]{2}$/)).default([]),
  /** Additional domains from which genuine replies may arrive (for example a group parent or privacy subsidiary). */
  replyDomains: z.array(hostname).max(5).default([]),
  formUrl: https.nullable(),
  postal: text.nullable(),
  identifiers: z.array(z.enum(identifierKinds)),
  optionalIdentifiers: z.array(z.enum(identifierKinds)).default([]),
  agents: z.enum(agentPolicies),
  identityCheck: z.enum(identityChecks),
  suppressionList: z.boolean().nullable(),
  notes: localizedNote.nullable().default(null),
});

export const brokerSchema = z
  .strictObject({
    $schema: z.string().optional(),
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    name: text,
    legalName: text.nullable().default(null),
    website: https,
    categories: z.array(z.enum(categories)).min(1).max(3),
    jurisdictions: z.array(z.enum(jurisdictions)).min(1),
    headquarters: z
      .enum([...residenceCountries, 'other'])
      .nullable()
      .default(null),
    summary: localized,
    dataCategories: z.array(z.enum(dataCategories)).default([]),
    removal: removalSchema,
    automation: z.enum(automationModes),
    status: z.enum(['active', 'defunct']),
    sources: z.array(sourceSchema).min(1),
    verifiedAt: isoDate,
    verification: z.enum(['verified', 'partial', 'unverified']),
  })
  .superRefine((broker, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: path.split('.'), message });
    const supported = new Set(broker.sources.flatMap((source) => source.supports));
    if (broker.automation === 'email') {
      if (!broker.removal.email) issue('removal.email', 'automation "email" needs a published privacy e-mail');
      if (broker.removal.agents === 'not-accepted') issue('automation', 'agents are refused, use "assisted"');
      if (broker.status !== 'active') issue('automation', 'a defunct broker cannot be automated');
    }
    if (broker.removal.email && !supported.has('email')) issue('sources', 'no source backs the privacy e-mail');
    if (broker.removal.formUrl && !supported.has('formUrl') && !supported.has('exists')) {
      issue('sources', 'no source backs the form URL');
    }
    if (broker.status === 'defunct' && !supported.has('defunct')) issue('sources', 'no source backs "defunct"');
    for (const list of ['identifiers', 'optionalIdentifiers', 'replyDomains'] as const) {
      if (new Set(broker.removal[list]).size !== broker.removal[list].length)
        issue(`removal.${list}`, 'duplicate entry');
    }
    if (new Set(broker.jurisdictions).size !== broker.jurisdictions.length) issue('jurisdictions', 'duplicate entry');
  });

export type Broker = z.infer<typeof brokerSchema>;
export type BrokerSource = z.infer<typeof sourceSchema>;
export type AgentPolicy = (typeof agentPolicies)[number];
export type AutomationMode = (typeof automationModes)[number];

export const catalogSchema = z.array(brokerSchema).superRefine((brokers, ctx) => {
  const seen = new Set<string>();
  for (const [index, broker] of brokers.entries()) {
    if (seen.has(broker.id))
      ctx.addIssue({ code: 'custom', path: [index, 'id'], message: `duplicate id ${broker.id}` });
    seen.add(broker.id);
  }
});
