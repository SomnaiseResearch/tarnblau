import { icon } from '../shared/icons.ts';
import { familyInvitationFromFragment, rememberFamilyInvitation } from '../shared/family-invitation.ts';
import { accountCopy, accountMode } from './copy.ts';
import { callAuth } from './contract.ts';
import type { Verification } from './contract.ts';

function find<T extends Element>(selector: string, parent: ParentNode = document): T {
  const element = parent.querySelector<T>(selector);
  if (!element) throw new Error('Missing account element: ' + selector);
  return element;
}

const production = document.documentElement.dataset.production === 'true';
const locale = document.documentElement.lang === 'en' ? 'en' : 'de';
const copy = accountCopy[locale];
const mode = accountMode(location.pathname);
const signup = mode === 'signup';
const verifying = mode === 'verify';
const recovering = mode === 'recover';
let familyFragment = '';

if (familyInvitationFromFragment(location.hash)) {
  familyFragment = location.hash;
  try {
    if (rememberFamilyInvitation(location.hash, sessionStorage)) {
      familyFragment = '';
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  } catch {
    // The invite remains in the URL while session storage is disabled.
  }
}

function destination(path: string, language?: string): string {
  const url = new URL(path, location.origin);
  if (language === 'de' || language === 'en') url.searchParams.set('lang', language);
  if (familyFragment) url.hash = familyFragment;
  return url.pathname + url.search + url.hash;
}
const currentUrl = new URL(location.href);
const manualLanguage = currentUrl.searchParams.get('lang') ?? undefined;
const form = find<HTMLFormElement>('#access-form');
const email = find<HTMLInputElement>('#account-email');
const password = find<HTMLInputElement>('#account-password');
const reveal = find<HTMLButtonElement>('#toggle-password');
const accessError = find<HTMLElement>('#access-error');
const submit = find<HTMLButtonElement>('#access-submit');
const switchLink = find<HTMLAnchorElement>('#access-switch');
const signupTab = find<HTMLAnchorElement>('#signup-tab');
const loginTab = find<HTMLAnchorElement>('#login-tab');
const passwordHelp = find<HTMLElement>('#password-help');

for (const element of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  if (element.dataset.icon) element.innerHTML = icon(element.dataset.icon, 18);
}
find<HTMLElement>('#verification-panel').hidden = !verifying;
form.hidden = verifying;
if (signup) signupTab.setAttribute('aria-current', 'page');
if (mode === 'login') loginTab.setAttribute('aria-current', 'page');
find<HTMLElement>('#email-field').hidden = recovering || verifying;
email.required = !recovering && !verifying;
find<HTMLElement>('#code-field').hidden = !recovering;
find<HTMLInputElement>('#restore-code').required = recovering;
signupTab.href = destination('/registrieren', manualLanguage);
loginTab.href = destination('/anmelden', manualLanguage);

if (mode === 'login') {
  password.autocomplete = 'current-password';
  password.removeAttribute('minlength');
  passwordHelp.hidden = true;
  switchLink.href = destination('/konto-wiederherstellen', manualLanguage);
  switchLink.textContent = copy.recoverLink;
} else if (verifying) {
  switchLink.href = signupTab.href;
  switchLink.textContent = copy.otherEmail;
} else {
  password.setAttribute('aria-describedby', 'password-help');
  if (recovering) {
    switchLink.href = loginTab.href;
    find('label[for="account-password"]').textContent = copy.newPassword;
  } else switchLink.hidden = true;
}

for (const language of ['de', 'en']) {
  find<HTMLAnchorElement>('#language-' + language).href = destination(location.href, language);
}

reveal.addEventListener('click', () => {
  const visible = password.type === 'password';
  password.type = visible ? 'text' : 'password';
  reveal.setAttribute('aria-pressed', String(visible));
  reveal.setAttribute('aria-label', visible ? copy.hidePassword : copy.showPassword);
});

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : copy.genericError;
}

function formValue(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (verifying) return;
  accessError.hidden = true;
  submit.disabled = true;
  const fields = new FormData(form);
  const input = {
    password: formValue(fields, 'password'),
    ...(recovering ? { code: formValue(fields, 'code').trim() } : { email: formValue(fields, 'email') }),
  };
  try {
    const result = await callAuth(locale, mode, input);
    form.reset();
    if (result.verification) location.replace(destination('/email-bestaetigen', manualLanguage));
    else if (result.signInRequired) location.replace(destination('/anmelden', manualLanguage));
    else location.replace(destination(recovering ? '/app#profile' : signup ? '/app#einrichten' : '/app'));
  } catch (error) {
    accessError.textContent = errorMessage(error);
    accessError.hidden = false;
    submit.disabled = false;
  }
});

function verificationForm() {
  const codeForm = find<HTMLFormElement>('#verification-form');
  const resend = find<HTMLButtonElement>('#resend-code');
  const codeError = find<HTMLElement>('#verification-error');
  const status = find<HTMLElement>('#verification-status');
  const code = find<HTMLInputElement>('#email-code');
  let pending = false;
  const showError = (error: unknown) => {
    codeError.textContent = errorMessage(error);
    codeError.hidden = false;
  };
  const render = (verification: Verification | null | undefined) => {
    const message = verification
      ? verification.delivery === 'failed' ? copy.deliveryFailed : copy[verification.delivery](verification.email)
      : copy.verificationExpired;
    if (status.textContent !== message) status.textContent = message;
    codeForm.hidden = !verification;
    resend.disabled = !verification?.canResend || verification.resendAt > Date.now();
  };
  const refresh = async () => {
    if (pending) return;
    pending = true;
    try {
      render((await callAuth(locale, 'verification')).verification);
    } catch (error) {
      status.textContent = errorMessage(error);
    } finally {
      pending = false;
    }
  };
  codeForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = find<HTMLButtonElement>('button[type=submit]', codeForm);
    button.disabled = true;
    codeError.hidden = true;
    try {
      await callAuth(locale, 'verify', { code: code.value });
      location.replace(destination('/app#einrichten'));
    } catch (error) {
      showError(error);
      button.disabled = false;
    }
  });
  resend.addEventListener('click', async () => {
    resend.disabled = true;
    codeError.hidden = true;
    try {
      render((await callAuth(locale, 'resend', {})).verification);
      code.focus();
    } catch (error) {
      showError(error);
    }
  });
  void refresh();
  setInterval(() => {
    if (!document.hidden) void refresh();
  }, 3500);
}

async function existingSession() {
  const fromGmail = !production && currentUrl.searchParams.has('gmail');
  try {
    const { account } = await callAuth(locale, 'session');
    if (fromGmail) location.replace(destination((account ? '/app' : '/demo') + location.search + location.hash));
    else if (account && !recovering) location.replace(destination('/app'));
  } catch {
    // The form remains available when the initial session lookup is unavailable.
  }
}

if (verifying) verificationForm();
void existingSession();
