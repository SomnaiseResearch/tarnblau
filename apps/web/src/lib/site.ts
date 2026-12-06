import { catalogStats } from '@forget-me/catalog';

/** Site-wide settings. Brand and origin are fixed at build time; operator details are read at request time. */
export const site = {
  brand: process.env.FM_BRAND_NAME ?? 'Forget Me',
  origin: (process.env.FM_PUBLIC_ORIGIN ?? 'http://localhost:3000').replace(/\/$/, ''),
  github: 'https://github.com/SomnaiseResearch/forget-me',
  organization: 'Somnaise Research',
  license: 'Apache-2.0',
  letterLanguages: 7,
} as const;

export function stats() {
  return catalogStats();
}

/** Operator details for the imprint, privacy notice and terms. Unset values are shown as placeholders. */
export function operator() {
  return {
    name: process.env.FM_OPERATOR_NAME ?? null,
    address: process.env.FM_OPERATOR_ADDRESS ?? null,
    email: process.env.FM_OPERATOR_EMAIL ?? null,
    phone: process.env.FM_OPERATOR_PHONE ?? null,
    representative: process.env.FM_OPERATOR_REPRESENTATIVE ?? null,
    register: process.env.FM_OPERATOR_REGISTER ?? null,
    vatId: process.env.FM_OPERATOR_VAT_ID ?? null,
    dpo: process.env.FM_OPERATOR_DPO ?? null,
    hosting: process.env.FM_HOSTING_PROVIDER ?? null,
    mailProvider: process.env.FM_MAIL_PROVIDER ?? null,
  };
}
