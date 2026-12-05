export type AccountLocale = 'de' | 'en';
type AccountMode = 'login' | 'signup' | 'recover' | 'verify';
const paths: Record<string, AccountMode> = {
  '/anmelden': 'login',
  '/registrieren': 'signup',
  '/konto-wiederherstellen': 'recover',
  '/email-bestaetigen': 'verify',
};
export const accountPaths = Object.keys(paths);

export function accountMode(path: string): AccountMode {
  return Object.hasOwn(paths, path) ? paths[path] : 'signup';
}

export function preferredAccountLocale(explicit: string | null, acceptLanguage: string | null): AccountLocale {
  if (explicit === 'de' || explicit === 'en') return explicit;

  const preferences = (acceptLanguage ?? '').split(',').map((entry) => {
    const [range, weight] = entry.trim().toLowerCase().split(';');
    return { language: range.split('-')[0], weight: weight ? Number(weight.trim().replace(/^q=/, '')) : 1 };
  });
  const supported = preferences.sort((a, b) => b.weight - a.weight)
    .find(({ language, weight }) => weight > 0 && weight <= 1 && (language === 'de' || language === 'en'));
  return supported?.language === 'en' ? 'en' : 'de';
}

const de = {
  lang: 'de',
  docTitle: 'Vergissmich · Konto',
  metaDescription: 'Vergissmich reicht Löschanfragen bei Datenbrokern ein und verfolgt die Antworten für dich.',
  skip: 'Zum Formular',
  homeLabel: 'Vergissmich – Startseite',
  language: 'Sprache',
  storyTitle: 'Lass deine persönlichen Daten löschen.',
  storyIntro: 'Du erteilst den Auftrag. Vergissmich übernimmt die Löschanfragen bei Datenbrokern und hält dich auf dem Laufenden.',
  stepsLabel: 'So funktioniert dein Schutzauftrag',
  storyProfile: 'Persönliche Daten angeben',
  storyMandate: 'Vollmacht unterschreiben',
  storyStatus: 'Fortschritt verfolgen',
  tabsLabel: 'Kontozugang',
  signup: 'Registrieren',
  login: 'Anmelden',
  privacy: 'Datenschutz',
  privacyLink: 'So verwenden wir deine Angaben',
  privacyHint: 'Datenschutzhinweise (neuer Tab)',
  email: 'E-Mail-Adresse',
  recoveryCode: 'Wiederherstellungscode',
  password: 'Passwort',
  newPassword: 'Neues Passwort',
  showPassword: 'Passwort anzeigen',
  hidePassword: 'Passwort verbergen',
  passwordHint: 'Mindestens 15 Zeichen.',
  verificationCode: 'Achtstelliger Bestätigungscode',
  verify: 'E-Mail bestätigen',
  resend: 'Neuen Code senden',
  recoverLink: 'Zugang wiederherstellen',
  otherEmail: 'Andere E-Mail-Adresse verwenden',
  signInLink: 'Zur Anmeldung',
  demoLead: 'Erst umsehen?',
  demo: 'Demo kostenlos ansehen',
  legalLabel: 'Rechtliches',
  imprint: 'Impressum',
  genericError: 'Das hat gerade nicht geklappt. Bitte versuche es erneut.',
  verificationExpired: 'Diese Bestätigung ist abgelaufen. Melde dich erneut an oder starte die Registrierung noch einmal.',
  deliveryFailed: 'Die E-Mail konnte nicht gesendet werden. Fordere einen neuen Code an.',
  accepted: (email: string) => 'Wir haben den Code an ' + email + ' gesendet.',
  queued: (email: string) => 'Die Bestätigungs-E-Mail an ' + email + ' wird vorbereitet.',
  modes: {
    signup: ['Konto erstellen', 'Richte deinen Datenschutz ein.'],
    login: ['Willkommen zurück', 'Verfolge deine Löschanfragen.'],
    recover: ['Zugang wiederherstellen', 'Gib deinen gespeicherten Code ein und lege ein neues Passwort fest.'],
    verify: ['Bestätige deine E-Mail-Adresse', 'Gib den Code aus deinem Postfach ein.'],
  },
};

const en: typeof de = {
  lang: 'en',
  docTitle: 'Vergissmich · Account',
  metaDescription: 'Vergissmich sends data removal requests to data brokers and follows up on your behalf.',
  skip: 'Skip to form',
  homeLabel: 'Vergissmich home',
  language: 'Language',
  storyTitle: 'Get your personal data removed.',
  storyIntro: 'Give permission once. Vergissmich sends deletion requests to data brokers and keeps you updated.',
  stepsLabel: 'How data removal works',
  storyProfile: 'Add your personal details',
  storyMandate: 'Sign the authorization',
  storyStatus: 'Follow your progress',
  tabsLabel: 'Account access',
  signup: 'Sign up',
  login: 'Sign in',
  privacy: 'Privacy policy',
  privacyLink: 'How we use your information',
  privacyHint: 'Privacy policy (opens in a new tab)',
  email: 'Email address',
  recoveryCode: 'Recovery code',
  password: 'Password',
  newPassword: 'New password',
  showPassword: 'Show password',
  hidePassword: 'Hide password',
  passwordHint: 'At least 15 characters.',
  verificationCode: 'Eight-digit verification code',
  verify: 'Verify email',
  resend: 'Send a new code',
  recoverLink: 'Recover access with a saved code',
  otherEmail: 'Use a different email address',
  signInLink: 'Back to sign in',
  demoLead: 'Want to look around?',
  demo: 'Try the free demo',
  legalLabel: 'Legal',
  imprint: 'Legal notice',
  genericError: 'Something went wrong. Please try again.',
  verificationExpired: 'This verification has expired. Sign in again or restart registration.',
  deliveryFailed: 'The email could not be sent. Request a new code.',
  accepted: (email) => 'We sent the code to ' + email + '.',
  queued: (email) => 'We are preparing the verification email for ' + email + '.',
  modes: {
    signup: ['Create your account', 'Set up your data protection.'],
    login: ['Welcome back', 'Track your removal requests.'],
    recover: ['Recover your account', 'Enter your saved code and choose a new password.'],
    verify: ['Verify your email address', 'Enter the code from your inbox.'],
  },
};

export const accountCopy = { de, en };

const authErrors = {
  auth_invalid_email: ['Bitte gib eine gültige E-Mail-Adresse ein.', 'Enter a valid email address.'],
  auth_invalid_password: ['Prüfe, ob du das Passwort vollständig eingegeben hast.', 'Check that you entered the full password.'],
  auth_password_too_short: ['Wähle ein Passwort mit mindestens 15 Zeichen.', 'Choose a password with at least 15 characters.'],
  auth_rate_limited: ['Zu viele Versuche. Bitte warte und versuche es später erneut.', 'Too many attempts. Wait a while and try again.'],
  auth_temporarily_unavailable: ['Der Kontozugang ist gerade ausgelastet. Bitte versuche es gleich noch einmal.', 'Account access is busy. Please try again shortly.'],
  auth_registration_failed: ['Das Konto konnte nicht erstellt werden. Falls du schon ein Konto hast, melde dich an.', 'We could not create the account. If you already have one, sign in.'],
  auth_profile_email_mismatch: ['Verwende die E-Mail-Adresse deines bestehenden Schutzprofils.', 'Use the email address from your existing protection profile.'],
  auth_invalid_credentials: ['Die Anmeldung ist fehlgeschlagen. Prüfe deine E-Mail-Adresse und dein Passwort oder nutze deinen Wiederherstellungscode.', 'We could not sign you in. Check your email and password or use your recovery code.'],
  auth_session_expired: ['Deine Sitzung ist abgelaufen. Melde dich erneut an.', 'Your session has expired. Sign in again.'],
  auth_wrong_password: ['Prüfe dein Passwort und versuche es erneut.', 'Check your password and try again.'],
  auth_invalid_recovery_code: ['Der Wiederherstellungscode ist ungültig. Prüfe den gespeicherten Code und versuche es erneut.', 'This recovery code is invalid. Check your saved code and try again.'],
  auth_verification_unavailable: ['Der E-Mail-Versand ist gerade nicht verfügbar. Bitte versuche es später erneut.', 'Email delivery is unavailable. Please try again later.'],
  auth_invalid_verification_code: ['Der Code ist ungültig oder abgelaufen. Prüfe deine Eingabe oder fordere einen neuen Code an.', 'This code is invalid or has expired. Check it or request a new code.'],
  auth_verification_resend_limited: ['Warte kurz, bevor du einen neuen Code anforderst.', 'Wait a moment before requesting a new code.'],
} satisfies Record<string, [string, string]>;

export type AuthErrorCode = keyof typeof authErrors;

export function isAuthErrorCode(value: unknown): value is AuthErrorCode {
  return typeof value === 'string' && Object.hasOwn(authErrors, value);
}

export function localizedAuthError(locale: AccountLocale, code: AuthErrorCode): string {
  return authErrors[code][locale === 'de' ? 0 : 1];
}
