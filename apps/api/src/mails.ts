import type { Db } from '@forget-me/db';
import {
  type MailSettings,
  type NoticeMail,
  type RenderedMail,
  renderNotice,
  type SiteLocale,
  siteLocale,
  siteUrl,
} from '@forget-me/mail/html';
import { type Config, mailSettings, queueNotification, type Vault } from '@forget-me/platform';

/**
 * Account e-mails in German and English, as HTML with a plain-text alternative of the same content. No tracking,
 * no images, and codes only in the body: never in the subject or the preview line, which show on lock screens.
 * Code mails carry no link or button on purpose, so nobody learns to follow links in mails that ask for a code.
 */
export type AccountMailKind = 'verify' | 'account-exists' | 'reset' | 'identifier' | 'password-changed' | 'deleted';

export const accountMailKinds: readonly AccountMailKind[] = [
  'verify',
  'account-exists',
  'reset',
  'identifier',
  'password-changed',
  'deleted',
];

type Content = Omit<NoticeMail, 'locale'>;
type Builder = (input: { brand: string; code: string; url: (page: 'login' | 'reset') => string }) => Content;

const de: Record<AccountMailKind, Builder> = {
  verify: ({ brand, code }) => ({
    subject: 'Bestätige deine E-Mail-Adresse',
    preheader: 'Gib den Code dort ein, wo du ihn angefordert hast. Er gilt 15 Minuten.',
    eyebrow: 'Neues Konto',
    headline: 'Bestätige deine',
    highlight: 'E-Mail-Adresse.',
    compact: true,
    courier: true,
    blocks: [
      {
        type: 'paragraph',
        text: `Hallo, wir haben deine Registrierung bei ${brand} erhalten. Dein Bestätigungscode lautet:`,
      },
      { type: 'code', code, label: 'Dein Code' },
      {
        type: 'paragraph',
        text: 'Der Code ist 15 Minuten gültig. Mit der Eingabe des Codes ist dein Konto eingerichtet und der Vertrag geschlossen.',
      },
      { type: 'note', text: 'Teile diesen Code mit niemandem, auch nicht mit unserem Team.' },
      {
        type: 'paragraph',
        tone: 'muted',
        text: 'Wenn du dich nicht registriert hast, kannst du diese E-Mail ignorieren. Ohne den Code wird deine Adresse nicht bestätigt, und wir löschen die Registrierung nach 7 Tagen.',
      },
    ],
    reason: `Du bekommst diese E-Mail, weil diese Adresse für ein Konto bei ${brand} angegeben wurde.`,
  }),
  'account-exists': ({ brand, url }) => ({
    subject: `Registrierungsversuch bei ${brand}`,
    preheader: 'Jemand wollte mit dieser Adresse ein neues Konto anlegen. Dein Konto bleibt, wie es ist.',
    eyebrow: 'Dein Konto',
    headline: 'Du hast schon',
    highlight: 'ein Konto.',
    courier: true,
    blocks: [
      {
        type: 'paragraph',
        text: `Hallo, jemand wollte mit dieser Adresse ein neues Konto bei ${brand} anlegen. Für diese Adresse gibt es aber schon ein Konto.`,
      },
      { type: 'paragraph', text: 'Warst du das? Dann melde dich einfach an.' },
      { type: 'button', label: 'Anmelden', href: url('login') },
      {
        type: 'paragraph',
        text: ['Passwort vergessen? Dann kannst du ', { text: 'dein Passwort zurücksetzen', href: url('reset') }, '.'],
      },
      {
        type: 'note',
        text: 'Wenn du das nicht warst, musst du nichts tun. Es wurde kein neues Konto angelegt, und dein bestehendes Konto bleibt unverändert.',
      },
    ],
    reason: `Du bekommst diese E-Mail, weil jemand diese Adresse bei der Registrierung für ${brand} eingegeben hat.`,
  }),
  reset: ({ brand, code }) => ({
    subject: 'Passwort zurücksetzen',
    preheader: 'Mit diesem Code wählst du ein neues Passwort. Er gilt 15 Minuten.',
    eyebrow: 'Passwort',
    headline: 'Dein Code für ein',
    highlight: 'neues Passwort.',
    compact: true,
    courier: true,
    blocks: [
      { type: 'paragraph', text: `Hallo, mit diesem Code setzt du dein Passwort bei ${brand} zurück:` },
      { type: 'code', code, label: 'Dein Code' },
      { type: 'paragraph', text: 'Der Code ist 15 Minuten gültig.' },
      { type: 'note', text: 'Teile diesen Code mit niemandem, auch nicht mit unserem Team.' },
      {
        type: 'paragraph',
        tone: 'muted',
        text: 'Wenn du das nicht angefordert hast, ignoriere diese E-Mail. Dein Passwort bleibt dann unverändert.',
      },
    ],
    reason: `Du bekommst diese E-Mail, weil für dein Konto bei ${brand} ein neues Passwort angefordert wurde.`,
  }),
  identifier: ({ brand, code }) => ({
    subject: 'Bestätige diese Adresse für deine Löschanträge',
    preheader: 'Erst nach der Bestätigung nennen wir diese Adresse in Löschanträgen.',
    eyebrow: 'Adresse schützen',
    headline: 'Schütze auch',
    highlight: 'diese Adresse.',
    compact: true,
    courier: true,
    blocks: [
      {
        type: 'paragraph',
        text: `Hallo, du möchtest diese E-Mail-Adresse bei ${brand} schützen lassen. Dein Bestätigungscode lautet:`,
      },
      { type: 'code', code, label: 'Dein Code' },
      {
        type: 'paragraph',
        text: 'Der Code ist 15 Minuten gültig. Erst nach der Bestätigung nennen wir diese Adresse in Löschanträgen.',
      },
      { type: 'note', text: 'Teile diesen Code mit niemandem, auch nicht mit unserem Team.' },
      {
        type: 'paragraph',
        tone: 'muted',
        text: 'Wenn du das nicht warst, ignoriere diese E-Mail. Ohne den Code verwenden wir diese Adresse nicht.',
      },
    ],
    reason: `Du bekommst diese E-Mail, weil jemand diese Adresse bei ${brand} hinzugefügt hat.`,
  }),
  'password-changed': ({ brand, url }) => ({
    subject: 'Dein Passwort wurde geändert',
    preheader: 'Alle anderen Geräte wurden abgemeldet. Warst du das nicht? Setze dein Passwort sofort zurück.',
    eyebrow: 'Sicherheit',
    headline: 'Dein Passwort',
    highlight: 'wurde geändert.',
    courier: true,
    blocks: [
      {
        type: 'paragraph',
        text: `Hallo, das Passwort deines Kontos bei ${brand} wurde soeben geändert. Alle anderen Geräte wurden abgemeldet.`,
      },
      {
        type: 'note',
        text: 'Warst du das nicht? Dann setze dein Passwort sofort zurück. Dabei werden auch alle anderen Geräte abgemeldet.',
      },
      { type: 'button', label: 'Passwort zurücksetzen', href: url('reset') },
      { type: 'paragraph', tone: 'muted', text: 'Wenn du es selbst geändert hast, musst du nichts tun.' },
    ],
    reason: `Du bekommst diese E-Mail, weil das Passwort deines Kontos bei ${brand} geändert wurde.`,
  }),
  deleted: ({ brand }) => ({
    subject: 'Dein Konto wurde gelöscht',
    preheader: 'Dein Konto und deine gespeicherten Daten sind gelöscht.',
    eyebrow: 'Konto gelöscht',
    headline: 'Dein Konto',
    highlight: 'ist gelöscht.',
    courier: true,
    blocks: [
      {
        type: 'paragraph',
        text: `Hallo, dein Konto bei ${brand} und deine gespeicherten Daten wurden gelöscht. Kopien in unseren Datensicherungen folgen innerhalb der Frist aus unseren Datenschutzhinweisen.`,
      },
      {
        type: 'paragraph',
        text: 'Anträge, die schon verschickt wurden, bearbeiten die Broker trotzdem weiter. Antworten, die uns jetzt noch erreichen, können wir dir nicht mehr zuordnen. Wir löschen sie nach 30 Tagen.',
      },
      { type: 'paragraph', text: `Danke, dass du ${brand} genutzt hast.` },
    ],
    reason: `Du bekommst diese E-Mail, weil du dein Konto bei ${brand} gelöscht hast.`,
  }),
};

const en: Record<AccountMailKind, Builder> = {
  verify: ({ brand, code }) => ({
    subject: 'Confirm your e-mail address',
    preheader: 'Enter the code where you asked for it. It is valid for 15 minutes.',
    eyebrow: 'New account',
    headline: 'Confirm your',
    highlight: 'e-mail address.',
    compact: true,
    courier: true,
    blocks: [
      { type: 'paragraph', text: `Hello, we have received your sign-up for ${brand}. Your confirmation code is:` },
      { type: 'code', code, label: 'Your code' },
      {
        type: 'paragraph',
        text: 'The code is valid for 15 minutes. When you enter it, your account is set up and the contract is concluded.',
      },
      { type: 'note', text: 'Don’t share this code with anyone, not even our team.' },
      {
        type: 'paragraph',
        tone: 'muted',
        text: 'If you didn’t sign up, you can ignore this e-mail. Without the code, your address won’t be confirmed, and we delete the sign-up after 7 days.',
      },
    ],
    reason: `You’re getting this e-mail because this address was entered to create a ${brand} account.`,
  }),
  'account-exists': ({ brand, url }) => ({
    subject: `Sign-up attempt at ${brand}`,
    preheader: 'Someone tried to sign up with this address. Your account stays as it is.',
    eyebrow: 'Your account',
    headline: 'You already have',
    highlight: 'an account.',
    courier: true,
    blocks: [
      {
        type: 'paragraph',
        text: `Hello, someone tried to create a new ${brand} account with this address. There’s already an account for it.`,
      },
      { type: 'paragraph', text: 'Was it you? Then just sign in.' },
      { type: 'button', label: 'Sign in', href: url('login') },
      {
        type: 'paragraph',
        text: ['Forgot your password? You can ', { text: 'reset your password', href: url('reset') }, ' instead.'],
      },
      {
        type: 'note',
        text: 'If it wasn’t you, you don’t need to do anything. No new account was created, and your existing account hasn’t changed.',
      },
    ],
    reason: `You’re getting this e-mail because someone entered this address to sign up for ${brand}.`,
  }),
  reset: ({ brand, code }) => ({
    subject: 'Reset your password',
    preheader: 'Use this code to choose a new password. It is valid for 15 minutes.',
    eyebrow: 'Password',
    headline: 'Your code for a',
    highlight: 'new password.',
    compact: true,
    courier: true,
    blocks: [
      { type: 'paragraph', text: `Hello, use this code to reset your ${brand} password:` },
      { type: 'code', code, label: 'Your code' },
      { type: 'paragraph', text: 'The code is valid for 15 minutes.' },
      { type: 'note', text: 'Don’t share this code with anyone, not even our team.' },
      {
        type: 'paragraph',
        tone: 'muted',
        text: 'If you didn’t ask for this, ignore this e-mail and your password stays the same.',
      },
    ],
    reason: `You’re getting this e-mail because someone asked to reset the password of your ${brand} account.`,
  }),
  identifier: ({ brand, code }) => ({
    subject: 'Confirm this address for your removal requests',
    preheader: 'We only include this address in removal requests after you confirm it.',
    eyebrow: 'Protect an address',
    headline: 'Protect this',
    highlight: 'address too.',
    compact: true,
    courier: true,
    blocks: [
      {
        type: 'paragraph',
        text: `Hello, you asked ${brand} to protect this e-mail address. Here is your confirmation code:`,
      },
      { type: 'code', code, label: 'Your code' },
      {
        type: 'paragraph',
        text: 'The code is valid for 15 minutes. We only include this address in removal requests after you confirm it.',
      },
      { type: 'note', text: 'Don’t share this code with anyone, not even our team.' },
      {
        type: 'paragraph',
        tone: 'muted',
        text: 'If this wasn’t you, ignore this e-mail. Without the code, we won’t use this address.',
      },
    ],
    reason: `You’re getting this e-mail because someone added this address to a ${brand} account.`,
  }),
  'password-changed': ({ brand, url }) => ({
    subject: 'Your password was changed',
    preheader: 'All other devices were signed out. Wasn’t you? Reset your password right away.',
    eyebrow: 'Security',
    headline: 'Your password',
    highlight: 'was changed.',
    courier: true,
    blocks: [
      {
        type: 'paragraph',
        text: `Hello, the password of your ${brand} account was just changed, and all other devices were signed out.`,
      },
      {
        type: 'note',
        text: 'If this wasn’t you, reset your password right away. That also signs out every other device.',
      },
      { type: 'button', label: 'Reset your password', href: url('reset') },
      { type: 'paragraph', tone: 'muted', text: 'If you changed it yourself, you don’t need to do anything.' },
    ],
    reason: `You’re getting this e-mail because the password of your ${brand} account was changed.`,
  }),
  deleted: ({ brand }) => ({
    subject: 'Your account was deleted',
    preheader: 'Your account and your stored data are deleted.',
    eyebrow: 'Account deleted',
    headline: 'Your account',
    highlight: 'is deleted.',
    courier: true,
    blocks: [
      {
        type: 'paragraph',
        text: `Hello, your ${brand} account and your stored data have been deleted. Copies in our backups follow within the period stated in our privacy notice.`,
      },
      {
        type: 'paragraph',
        text: 'Brokers still have to process the requests that were already sent. We can no longer assign replies that reach us from now on, so we delete them after 30 days.',
      },
      { type: 'paragraph', text: `Thank you for using ${brand}.` },
    ],
    reason: `You’re getting this e-mail because you deleted your ${brand} account.`,
  }),
};

/** Renders one account mail. Pure, so the preview script and tests can use it without a database. */
export function accountMail(kind: AccountMailKind, locale: string, settings: MailSettings, code = ''): RenderedMail {
  const lang: SiteLocale = siteLocale(locale);
  const content = (lang === 'de' ? de : en)[kind]({
    brand: settings.brand,
    code,
    url: (page) => siteUrl(settings.origin, lang, page),
  });
  return renderNotice({ ...content, locale: lang }, settings);
}

export async function sendAccountMail(
  db: Db,
  vault: Vault,
  config: Config,
  input: { userId: string | null; to: string; locale: string; kind: AccountMailKind; code?: string },
): Promise<void> {
  const mail = accountMail(input.kind, input.locale, mailSettings(config), input.code);
  await queueNotification(db, vault, {
    userId: input.userId,
    messageIdDomain: config.FM_ACCOUNT_FROM.split('@')[1] ?? 'localhost',
    content: {
      from: { name: config.FM_BRAND_NAME, address: config.FM_ACCOUNT_FROM },
      to: [input.to],
      replyTo: null,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      inReplyTo: null,
      references: [],
      attachAuthorization: null,
    },
  });
}
