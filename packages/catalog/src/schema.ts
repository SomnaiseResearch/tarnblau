import { z } from 'zod';
import {
  audiences,
  categories,
  dataCategories,
  identifierKinds,
  jurisdictions,
  residenceCountries,
} from './taxonomy.ts';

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

/** Values a form robot may type in: from the person's profile, or ours as their agent. */
export const recipeValues = [
  'name.given',
  'name.family',
  'name.full',
  'email',
  'workEmail',
  'phone',
  'birthDate',
  'address.street',
  'address.postalCode',
  'address.city',
  'address.country',
  'address.full',
  'agent.name',
  'agent.email',
  'request.text',
  'reference',
] as const;

/**
 * Statements a form may make the sender tick, and the only ones: that the sender acts with the person's authorisation,
 * that the details are accurate and that the privacy notice the form refers to was taken note of. The robot ticks them
 * only under an authorisation that covers them (from version 2026-12-9); a question only the person can answer stops
 * a recipe from running unattended. Accepting terms, creating accounts and uploading documents have no step at all.
 */
export const recipeDeclarations = ['agent-authorized', 'data-accurate', 'privacy-notice-read'] as const;

const selector = z.string().trim().min(1).max(300);
const recipeStep = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('fill'), selector, value: z.enum(recipeValues) }),
  // A choice that is part of the request itself, such as "erasure" or "objection to marketing".
  z.strictObject({ action: z.literal('choose'), selector }),
  z.strictObject({ action: z.literal('select'), selector, option: z.string().trim().min(1).max(200) }),
  // A field only the person can answer (a salutation, say): a recipe with one does not run unattended.
  z.strictObject({
    action: z.literal('ask'),
    selector,
    question: z.string().regex(/^[a-z][a-z-]{1,30}$/),
    options: z
      .array(z.strictObject({ value: z.string().trim().min(1).max(100), label: localized }))
      .min(2)
      .max(6),
  }),
  z.strictObject({ action: z.literal('declare'), selector, declaration: z.enum(recipeDeclarations) }),
  z.strictObject({ action: z.literal('click'), selector }),
  z.strictObject({ action: z.literal('submit'), selector }),
]);

/**
 * How a robot files the request through the broker's form, unattended. `hosts` are the
 * only hosts the robot loads anything from; `replies` says whether the broker answers our reply address (filled in as
 * `agent.email`) or the person's own. A submission counts only if the form's answer (`success.response`, a part of
 * the URL it posts to, answering 2xx) or a confirmation text (`success.text`) shows it went through.
 */
export const formRecipeSchema = z
  .strictObject({
    url: https,
    hosts: z.array(hostname).min(1).max(8),
    replies: z.enum(['us', 'person']),
    /**
     * Set when the page's own answer to a successful submission confirms the removal (for example "You are removed"):
     * the round is then complete without a reply. Needed where the broker answers the person, since we see no reply.
     */
    outcome: z.enum(['deleted', 'suppressed']).optional(),
    steps: z.array(recipeStep).min(2).max(40),
    success: z
      .strictObject({
        response: z.string().trim().min(3).max(200).optional(),
        text: z.array(z.string().trim().min(3).max(200)).max(5).default([]),
      })
      .refine((success) => success.response || success.text.length, 'name a response URL part or a text'),
    checkedAt: isoDate,
  })
  .superRefine((recipe, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    const submits = recipe.steps.filter((step) => step.action === 'submit').length;
    if (submits !== 1 || recipe.steps.at(-1)?.action !== 'submit') issue('steps', 'end with exactly one submit');
    const host = new URL(recipe.url).hostname;
    if (!recipe.hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) {
      issue('hosts', 'must cover the host of the url (itself or a parent domain)');
    }
    const fills = new Set(recipe.steps.flatMap((step) => (step.action === 'fill' ? [step.value] : [])));
    if (recipe.replies === 'us' && !fills.has('agent.email')) issue('replies', 'fill agent.email for replies to us');
    if (recipe.replies === 'person' && !fills.has('email') && !fills.has('workEmail')) {
      issue('replies', 'fill email or workEmail for replies to the person');
    }
    if (recipe.replies === 'person' && !recipe.outcome) {
      issue('outcome', 'a form that answers the person must confirm the removal on its own page');
    }
    if (recipe.outcome && !recipe.success.text.length) issue('outcome', 'name the confirmation text that shows it');
    const questions = recipe.steps.flatMap((step) => (step.action === 'ask' ? [step.question] : []));
    if (new Set(questions).size !== questions.length) issue('steps', 'each question only once');
  });

export type FormRecipe = z.infer<typeof formRecipeSchema>;
export type RecipeValue = (typeof recipeValues)[number];
export type RecipeDeclaration = (typeof recipeDeclarations)[number];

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
  formRecipe: formRecipeSchema.optional(),
});

export const brokerSchema = z
  .strictObject({
    $schema: z.string().optional(),
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    name: text,
    legalName: text.nullable().default(null),
    website: https,
    categories: z.array(z.enum(categories)).min(1).max(3),
    /** Whom the broker's data is about: private persons, or people only in their working role. */
    audience: z.enum(audiences),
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
    if (broker.removal.formRecipe) {
      if (!broker.removal.formUrl) issue('removal.formRecipe', 'a recipe needs the form URL');
      if (broker.removal.agents === 'not-accepted') issue('removal.formRecipe', 'agents are refused, no robot');
      if (broker.status !== 'active') issue('removal.formRecipe', 'a defunct broker gets no robot');
    }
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
