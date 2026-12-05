import { icon } from './icons.js';
import { familyInvitationFromFragment, rememberFamilyInvitation } from './family-ui.js';

const $ = (selector) => document.querySelector(selector);
const production = document.documentElement.dataset.production === 'true';
let familyFallback = '';
if (familyInvitationFromFragment(location.hash)) {
  familyFallback = location.hash;
  try {
    if (rememberFamilyInvitation(location.hash, sessionStorage)) {
      familyFallback = '';
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  } catch {}
}
const preserveFamilyInvitation = (destination) =>
  familyFallback ? destination.split('#')[0] + familyFallback : destination;
const mode =
  {
    '/anmelden': 'login',
    '/konto-wiederherstellen': 'recover',
    '/email-bestaetigen': 'verify',
  }[location.pathname] ?? 'signup';
const signup = mode === 'signup';
const verifying = mode === 'verify';
const recovering = mode === 'recover';
const form = $('#access-form');
const password = $('#account-password');
const reveal = $('#toggle-password');
const accessError = $('#access-error');
const submit = $('#access-submit');
const switchLink = $('#access-switch');
const heading = {
  signup: 'Konto erstellen',
  login: 'Willkommen zurück',
  recover: 'Zugang wiederherstellen',
  verify: 'Bestätige deine E-Mail-Adresse',
}[mode];
const intros = {
  signup: 'Richte deinen persönlichen Arbeitsbereich ein.',
  login: 'Melde dich an, um deine Schutzaufträge zu sehen.',
  recover: 'Nutze deinen gespeicherten Code und lege ein neues Passwort fest.',
  verify: 'Gib den Code aus deinem Postfach ein.',
};

for (const element of document.querySelectorAll('[data-icon]'))
  element.innerHTML = icon(element.dataset.icon, 18);
$('#access-title').textContent = heading;
$('#access-intro').textContent = intros[mode];
$('#submit-label').textContent = mode === 'login' ? 'Anmelden' : heading;
$('#verification-panel').hidden = !verifying;
form.hidden = verifying;
if (signup) $('#signup-tab').setAttribute('aria-current', 'page');
if (mode === 'login') $('#login-tab').setAttribute('aria-current', 'page');
$('#email-field').hidden = recovering || verifying;
$('#account-email').required = !recovering && !verifying;
$('#code-field').hidden = !recovering;
$('#restore-code').required = recovering;
if (mode === 'login') {
  password.autocomplete = 'current-password';
  password.removeAttribute('minlength');
  $('#password-help').hidden = true;
  switchLink.href = '/konto-wiederherstellen';
  switchLink.textContent = 'Zugang mit gespeichertem Code wiederherstellen';
} else if (verifying) {
  switchLink.href = '/registrieren';
  switchLink.textContent = 'Andere E-Mail-Adresse verwenden';
} else {
  password.setAttribute('aria-describedby', 'password-help');
  if (recovering) {
    switchLink.textContent = 'Zur Anmeldung';
    $('label[for="account-password"]').textContent = 'Neues Passwort';
  } else switchLink.hidden = true;
}
$('#local-note').hidden = production || !['localhost', '127.0.0.1'].includes(location.hostname);
if (familyFallback) {
  for (const link of [$('#signup-tab'), $('#login-tab'), switchLink])
    link.href = preserveFamilyInvitation(link.href);
}

async function callAuth(action, body) {
  const response = await fetch(
    '/api/auth/' + action,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
reveal.addEventListener('click', () => {
  const visible = password.type === 'password';
  password.type = visible ? 'text' : 'password';
  reveal.setAttribute('aria-pressed', String(visible));
  reveal.setAttribute('aria-label', visible ? 'Passwort verbergen' : 'Passwort anzeigen');
});
async function existingSession() {
  const fromGmail = !production && new URLSearchParams(location.search).has('gmail');
  try {
    const { account } = await callAuth('session');
    if (fromGmail) location.replace((account ? '/app' : '/demo') + location.search + location.hash);
    else if (account && !recovering) location.replace(preserveFamilyInvitation('/app'));
  } catch {}
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  accessError.hidden = true;
  submit.disabled = true;
  const fields = new FormData(form);
  const input = recovering
    ? { code: fields.get('code').trim(), password: fields.get('password') }
    : { email: fields.get('email'), password: fields.get('password') };
  try {
    const result = await callAuth(mode, input);
    form.reset();
    if (result.verification) location.replace(preserveFamilyInvitation('/email-bestaetigen'));
    else if (result.signInRequired) location.replace(preserveFamilyInvitation('/anmelden'));
    else location.replace(preserveFamilyInvitation(recovering ? '/app#profile' : signup ? '/app#einrichten' : '/app'));
  } catch (error) {
    accessError.textContent = error.message || 'Anfrage fehlgeschlagen.';
    accessError.hidden = false;
    submit.disabled = false;
  }
});

if (verifying) {
  const codeForm = $('#verification-form');
  const resend = $('#resend-code');
  const codeError = $('#verification-error');
  const status = $('#verification-status');
  const showError = (error) => {
    codeError.textContent = error.message || 'Anfrage fehlgeschlagen.';
    codeError.hidden = false;
  };
  const render = (verification) => {
    const message = verification
      ? {
          accepted: 'Der Code wurde an ' + verification.email + ' gesendet.',
          queued: 'Die Bestätigungs-E-Mail an ' + verification.email + ' wird vorbereitet.',
          failed: 'Die E-Mail konnte nicht versendet werden. Du kannst einen neuen Code anfordern.',
        }[verification.delivery]
      : 'Diese Bestätigung ist abgelaufen. Starte die Registrierung oder Anmeldung erneut.';
    if (status.textContent !== message) status.textContent = message;
    codeForm.hidden = !verification;
    resend.disabled = !verification?.canResend || verification.resendAt > Date.now();
  };
  const refresh = async () => {
    try {
      render((await callAuth('verification')).verification);
    } catch (error) {
      status.textContent = error.message;
    }
  };
  codeForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = codeForm.querySelector('button[type=submit]');
    button.disabled = true;
    codeError.hidden = true;
    try {
      await callAuth('verify', { code: new FormData(codeForm).get('code') });
      location.replace(preserveFamilyInvitation('/app#einrichten'));
    } catch (error) {
      showError(error);
      button.disabled = false;
    }
  });
  resend.addEventListener('click', async () => {
    resend.disabled = true;
    codeError.hidden = true;
    try {
      render((await callAuth('resend', {})).verification);
      $('#email-code').focus();
    } catch (error) {
      showError(error);
    }
  });
  refresh();
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 3500);
}
existingSession();
