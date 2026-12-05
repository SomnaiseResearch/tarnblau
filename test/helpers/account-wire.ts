import { z } from 'zod';

export const accountWire = z.looseObject({ email: z.string(), emailVerified: z.boolean().optional() });
export const accountSessionWire = z.looseObject({ account: accountWire });
export const verificationWire = z.looseObject({ verification: z.looseObject({ email: z.string() }) });
export const recoveryCodeWire = z.looseObject({ code: z.string() });
export const familyRoleWire = z.looseObject({ role: z.string() });
export const familyInviteWire = z.looseObject({ invitation: z.looseObject({ token: z.string() }) });
export const policyPublicationWire = z.looseObject({ approvedRoutes: z.number() });

const caseSummary = z.looseObject({ id: z.string(), broker: z.string(), status: z.string(), due: z.string().nullish() });
export const stateWire = z.looseObject({
  cases: z.array(caseSummary),
  account: accountWire.nullish(),
  profile: accountWire.nullish(),
  demo: z.boolean().optional(),
  setupRequired: z.boolean().optional(),
  intervalMonths: z.number().optional(),
  automatic: z.boolean().optional(),
  automaticDeliveryUnavailable: z.boolean().optional(),
  futureCoverage: z.boolean().nullish(),
  mandateAgentChanged: z.boolean().optional(),
  awaitingCoverage: z.boolean().optional(),
  recipientTracking: z.boolean().nullish(),
  automaticRoutes: z.array(z.looseObject({
    id: z.string(), country: z.string(), channel: z.enum(['email', 'office', 'drp']), identifiers: z.array(z.string()),
  })).optional(),
  nextRun: z.string().nullish(),
  signedAt: z.string().nullish(),
  pilotValidUntil: z.number().nullish(),
  authorizationTerms: z.looseObject({
    continuing: z.looseObject({ version: z.number() }).nullish(),
  }).optional(),
});

export const profileDataWire = z.looseObject({ items: z.array(z.looseObject({
  id: z.string(), kind: z.string(), value: z.string(), professional: z.boolean().optional(), platform: z.string().optional(),
})) });

const identifierCoverage = z.array(z.looseObject({
  field: z.string(), value: z.string(), result: z.string().nullable(), requestOpen: z.boolean(),
}));
const suppression = z.looseObject({ scope: z.string(), erasureConfirmed: z.boolean() });
const recipientReport = z.discriminatedUnion('kind', [
  z.looseObject({ kind: z.literal('none') }),
  z.looseObject({ kind: z.literal('exception'), reason: z.string() }),
  z.looseObject({ kind: z.literal('recipients'), recipients: z.array(z.looseObject({ status: z.string() })) }),
]);
const recipientHistory = z.array(z.looseObject({
  current: z.boolean(), requestStatus: z.string(), followupStatus: z.string().nullable(), reports: z.array(recipientReport),
}));
export const caseWire = z.looseObject({
  identifierCoverage,
  message: z.looseObject({ text: z.string() }).nullable(),
  preparation: z.looseObject({ text: z.string() }).nullable(),
  copiesRemovedAt: z.string().nullish(),
  suppression: suppression.nullable(),
  previousSuppressions: z.array(suppression),
  recipientHistory,
});
export const accountExportWire = z.looseObject({
  cases: z.array(caseSummary.extend({ identifierCoverage, recipientHistory })),
  messages: z.array(z.looseObject({
    id: z.string(), copiesRemovedAt: z.string().optional(), message: z.looseObject({ text: z.string().optional() }),
  })),
});

const mailFields = { from: z.string(), subject: z.string(), text: z.string() };
export const accountMailWire = z.looseObject({ ...mailFields, to: z.array(z.string()) });
export const brokerMailWire = z.looseObject({
  ...mailFields,
  to: z.string(),
  attachments: z.array(z.looseObject({ filename: z.string(), content: z.string() })),
  headers: z.record(z.string(), z.string()).optional(),
});
export type BrokerMail = z.infer<typeof brokerMailWire>;
