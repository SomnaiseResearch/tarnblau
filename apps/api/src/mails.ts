import type { Db } from '@forget-me/db';
import { type Config, queueOutbound, type Vault } from '@forget-me/platform';

/** Account e-mails in German and English. Plain text, no tracking, codes only in the body. */
type Template = { subject: string; body: string };
type Kind = 'verify' | 'account-exists' | 'reset' | 'identifier' | 'password-changed' | 'deleted';

const templates: Record<'de' | 'en', Record<Kind, Template>> = {
  de: {
    verify: {
      subject: 'Bestätige deine E-Mail-Adresse',
      body: 'Hallo,\n\ndein Bestätigungscode für {brand} lautet:\n\n    {code}\n\nDer Code ist 15 Minuten gültig. Wenn du kein Konto angelegt hast, kannst du diese E-Mail ignorieren.',
    },
    'account-exists': {
      subject: 'Anmeldeversuch bei {brand}',
      body: 'Hallo,\n\njemand wollte mit dieser Adresse ein neues Konto bei {brand} anlegen. Es gibt bereits ein Konto. Wenn du das warst, melde dich an oder setze dein Passwort zurück: {origin}\n\nWenn nicht, musst du nichts tun.',
    },
    reset: {
      subject: 'Passwort zurücksetzen',
      body: 'Hallo,\n\ndein Code zum Zurücksetzen des Passworts lautet:\n\n    {code}\n\nDer Code ist 15 Minuten gültig. Wenn du das nicht angefordert hast, ignoriere diese E-Mail. Dein Passwort bleibt dann unverändert.',
    },
    identifier: {
      subject: 'Bestätige diese Adresse für deine Löschanträge',
      body: 'Hallo,\n\ndu möchtest diese E-Mail-Adresse bei {brand} schützen lassen. Dein Bestätigungscode lautet:\n\n    {code}\n\nErst nach der Bestätigung nennen wir diese Adresse in Löschanträgen.',
    },
    'password-changed': {
      subject: 'Dein Passwort wurde geändert',
      body: 'Hallo,\n\ndas Passwort deines Kontos bei {brand} wurde soeben geändert, und alle anderen Geräte wurden abgemeldet. Wenn du das nicht warst, setze dein Passwort sofort zurück: {origin}',
    },
    deleted: {
      subject: 'Dein Konto wurde gelöscht',
      body: 'Hallo,\n\ndein Konto bei {brand} und alle gespeicherten Daten wurden gelöscht. Bereits versandte Anträge bearbeiten die Empfänger weiter. Danke, dass du {brand} genutzt hast.',
    },
  },
  en: {
    verify: {
      subject: 'Confirm your e-mail address',
      body: 'Hello,\n\nyour confirmation code for {brand} is:\n\n    {code}\n\nThe code is valid for 15 minutes. If you did not create an account, you can ignore this e-mail.',
    },
    'account-exists': {
      subject: 'Sign-up attempt at {brand}',
      body: 'Hello,\n\nsomeone tried to create a new {brand} account with this address. An account already exists. If this was you, sign in or reset your password: {origin}\n\nIf not, you do not need to do anything.',
    },
    reset: {
      subject: 'Reset your password',
      body: 'Hello,\n\nyour code to reset your password is:\n\n    {code}\n\nThe code is valid for 15 minutes. If you did not ask for it, ignore this e-mail and your password stays the same.',
    },
    identifier: {
      subject: 'Confirm this address for your removal requests',
      body: 'Hello,\n\nyou asked {brand} to protect this e-mail address. Your confirmation code is:\n\n    {code}\n\nWe only include this address in removal requests after you confirm it.',
    },
    'password-changed': {
      subject: 'Your password was changed',
      body: 'Hello,\n\nthe password of your {brand} account was just changed and all other devices were signed out. If this was not you, reset your password right away: {origin}',
    },
    deleted: {
      subject: 'Your account was deleted',
      body: 'Hello,\n\nyour {brand} account and all stored data were deleted. Recipients keep processing requests that were already sent. Thank you for using {brand}.',
    },
  },
};

export async function sendAccountMail(
  db: Db,
  vault: Vault,
  config: Config,
  input: { userId: string | null; to: string; locale: string; kind: Kind; code?: string },
): Promise<void> {
  const template = templates[input.locale === 'de' ? 'de' : 'en'][input.kind];
  const fill = (text: string) =>
    text
      .replaceAll('{brand}', config.FM_BRAND_NAME)
      .replaceAll('{origin}', config.FM_PUBLIC_ORIGIN)
      .replaceAll('{code}', input.code ?? '');
  await queueOutbound(db, vault, {
    userId: input.userId,
    kind: 'notification',
    messageIdDomain: config.FM_ACCOUNT_FROM.split('@')[1] ?? 'localhost',
    content: {
      from: { name: config.FM_BRAND_NAME, address: config.FM_ACCOUNT_FROM },
      to: [input.to],
      replyTo: null,
      subject: fill(template.subject),
      text: `${fill(template.body)}\n\n${config.FM_BRAND_NAME}\n${config.FM_PUBLIC_ORIGIN}\n`,
      inReplyTo: null,
      references: [],
      attachAuthorization: null,
    },
  });
}
