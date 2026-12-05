import { html } from 'hono/html';
import { iconGlyph } from '../shared/icons.ts';
import { accountCopy, accountMode, type AccountLocale } from './copy.ts';

function accountIcon(name: string) {
  const { shape, detail } = iconGlyph(name);
  return html`<svg class="pixel-icon" width="18" height="18" viewBox="0 0 16 16" shape-rendering="crispEdges"
    fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="${shape}"></path>
    ${detail ? html`<path d="${detail}" opacity=".55"></path>` : null}</svg>`;
}

export function renderAccount(path: string, locale: AccountLocale, settings: { production: boolean; demo: boolean }) {
  const copy = accountCopy[locale];
  const mode = accountMode(path);
  const [heading, intro] = copy.modes[mode];
  const recovering = mode === 'recover';
  const verifying = mode === 'verify';
  const emailRequired = !recovering && !verifying;
  const submit = mode === 'login' ? copy.login : heading;
  const secondaryPath = mode === 'login' ? '/konto-wiederherstellen' : verifying ? '/registrieren' : '/anmelden';
  const secondaryLabel = mode === 'login' ? copy.recoverLink : verifying ? copy.otherEmail : copy.signInLink;
  return html`<!doctype html>
<html lang="${locale}"${settings.production ? html` data-production="true"` : null}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#111f34" />
    <meta
      name="description"
      content="${copy.metaDescription}"
    />
    <title>${copy.docTitle}</title>
    <link rel="icon" href="/assets/mark.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/style.css" />
    <link rel="stylesheet" href="/account.css" />
    <link rel="stylesheet" href="/flower-pointer.css" />
  </head>
  <body class="account-site">
    <a class="skip" href="#access-title">${copy.skip}</a>
    <div class="access-top">
      <a class="access-brand" href="/" aria-label="${copy.homeLabel}">
        <img src="/assets/mark.svg" width="34" height="34" alt="" />
        <span>Vergissmich</span>
      </a>
      <nav class="access-languages" aria-label="${copy.language}">
        <a id="language-de"${locale === 'de' ? html` aria-current="true"` : null} href="?lang=de" lang="de" aria-label="Deutsch">DE</a>
        <a id="language-en"${locale === 'en' ? html` aria-current="true"` : null} href="?lang=en" lang="en" aria-label="English">EN</a>
      </nav>
    </div>
    <main class="access-layout">
      <section class="access-story" aria-labelledby="story-title">
        <div class="story-art" aria-hidden="true"></div>
        <div class="story-copy">
          <h2 id="story-title">${copy.storyTitle}</h2>
          <p>
            ${copy.storyIntro}
          </p>
        </div>
        <ol class="story-steps" aria-label="${copy.stepsLabel}">
          <li><span class="story-icon">${accountIcon('user')}</span><span>${copy.storyProfile}</span></li>
          <li><span class="story-icon">${accountIcon('send')}</span><span>${copy.storyMandate}</span></li>
          <li><span class="story-icon">${accountIcon('activity')}</span><span>${copy.storyStatus}</span></li>
        </ol>
      </section>
      <section class="access-panel" aria-labelledby="access-title">
        <nav class="access-tabs" aria-label="${copy.tabsLabel}">
          <a href="/registrieren" id="signup-tab"${mode === 'signup' ? html` aria-current="page"` : null}>${copy.signup}</a>
          <a href="/anmelden" id="login-tab"${mode === 'login' ? html` aria-current="page"` : null}>${copy.login}</a>
        </nav>
        <h1 id="access-title" tabindex="-1">${heading}</h1>
        <p id="access-intro">${intro}</p>
        <p class="access-privacy">
          <a class="source" href="/datenschutz" target="_blank" rel="noopener noreferrer" aria-label="${copy.privacyHint}">${copy.privacyLink}</a>
        </p>
        <form id="access-form" method="post"${verifying ? html` hidden` : null}>
          <label class="field" id="email-field"${emailRequired ? null : html` hidden`}
            >${copy.email}
            <input
              id="account-email"
              name="email"
              type="email"
              autocomplete="username"
              maxlength="200"${emailRequired ? html` required` : null}
            />
          </label>
          <label class="field" id="code-field"${recovering ? null : html` hidden`}
            >${copy.recoveryCode}
            <input
              id="restore-code"
              name="code"
              type="text"
              autocomplete="off"
              autocapitalize="none"
              spellcheck="false"
              maxlength="51"${recovering ? html` required` : null}
            />
          </label>
          <div class="password-field">
            <label class="field" for="account-password">${recovering ? copy.newPassword : copy.password}</label>
            <div class="password-control">
              <input
                id="account-password"
                name="password"
                type="password"
                autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"
                ${mode === 'login' ? null : html`minlength="15" aria-describedby="password-help"`}
                maxlength="256"
                required
              />
              <button
                type="button"
                class="iconbtn"
                id="toggle-password"
                aria-label="${copy.showPassword}"
                aria-pressed="false"
              >${accountIcon('eye')}</button>
            </div>
          </div>
          <p class="password-help" id="password-help"${mode === 'login' ? html` hidden` : null}>${copy.passwordHint}</p>
          <p class="access-error" id="access-error" role="alert" hidden></p>
          <button type="submit" id="access-submit" class="btn primary">
            <span>${accountIcon('lock')}</span> <span id="submit-label">${submit}</span>
          </button>
        </form>
        <div id="verification-panel"${verifying ? null : html` hidden`}>
          <p class="verification-status" id="verification-status" role="status"></p>
          <form id="verification-form" method="post">
            <label class="field" for="email-code">${copy.verificationCode}</label>
            <input
              id="email-code"
              name="code"
              type="text"
              inputmode="numeric"
              pattern="[0-9]{8}"
              maxlength="8"
              autocomplete="one-time-code"
              required
            />
            <p class="access-error" id="verification-error" role="alert" hidden></p>
            <button type="submit" class="btn primary">
              <span>${accountIcon('shield')}</span> ${copy.verify}
            </button>
            <button type="button" class="inline-link" id="resend-code" disabled>${copy.resend}</button>
          </form>
        </div>
        <a id="access-switch" class="access-switch" href="${secondaryPath}"${mode === 'signup' ? html` hidden` : null}>${secondaryLabel}</a>
        ${settings.demo ? html`<p class="access-demo">${copy.demoLead} <a class="source" href="/demo">${copy.demo}</a>.</p>` : null}
      </section>
    </main>
    <footer class="legal-footer">
      <nav aria-label="${copy.legalLabel}">
        <a href="/impressum">${copy.imprint}</a>
        <a href="/datenschutz">${copy.privacy}</a>
      </nav>
    </footer>
    <script type="module" src="/build/account.js"></script>
    <script type="module" src="/build/landing-motion.js"></script>
  </body>
</html>`;
}
