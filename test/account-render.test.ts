import assert from 'node:assert/strict';
import test from 'node:test';
import { renderAccount } from '../src/account/render.ts';

test('Kontoseiten liefern Sprache, richtigen Formularmodus und Passwort-Autofill schon bei der ersten Antwort', async () => {
  const page = async (path: string) => String(await renderAccount(path, 'en', { production: true, demo: false }));
  const login = await page('/anmelden');
  assert.match(login, /autocomplete="current-password"/);
  assert.doesNotMatch(login, /minlength="15"|href="\/demo"/);
  assert.match(login, /id="login-tab" aria-current="page"/);
  assert.match(login, /id="password-help" hidden/);
  const signup = await page('/registrieren');
  assert.match(signup, /autocomplete="new-password"/);
  assert.match(signup, /minlength="15"/);
  assert.match(signup, /id="signup-tab" aria-current="page"/);
  const recovery = await page('/konto-wiederherstellen');
  assert.match(recovery, /id="email-field" hidden/);
  assert.match(recovery, /id="code-field"\s*>/);
  assert.match(recovery, /for="account-password">New password</);
  const verification = await page('/email-bestaetigen');
  assert.match(verification, /<form id="access-form" method="post" hidden>/);
  assert.match(verification, /id="verification-panel">/);
  assert.match(verification, /<html lang="en" data-production="true">/);
});
