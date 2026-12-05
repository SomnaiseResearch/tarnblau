import { icon } from './icons.js';

const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

const date = new Intl.DateTimeFormat('de-DE', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const invitationPattern = /^[A-Za-z0-9_-]{43}$/;
const invitationStorageKey = 'vergissmich-family-invitation';
const invitationStorageDuration = 30 * 60 * 1000;

export function familyInvitationFromFragment(hash) {
  if (typeof hash !== 'string' || !hash.startsWith('#profile?')) return null;
  const token = new URLSearchParams(hash.slice('#profile?'.length)).get('einladung');
  return token && invitationPattern.test(token) ? token : null;
}

export function rememberFamilyInvitation(hash, storage, at = Date.now()) {
  const token = familyInvitationFromFragment(hash);
  if (!token || !storage) return false;
  try {
    storage.setItem(invitationStorageKey, JSON.stringify({ token, expiresAt: at + invitationStorageDuration }));
    return true;
  } catch {
    return false;
  }
}

export function takeFamilyInvitation(hash, storage, at = Date.now()) {
  const fragmentToken = familyInvitationFromFragment(hash);
  if (!storage) return fragmentToken;
  try {
    const stored = storage.getItem(invitationStorageKey);
    storage.removeItem(invitationStorageKey);
    if (fragmentToken || !stored) return fragmentToken;
    const { token, expiresAt } = JSON.parse(stored);
    return typeof token === 'string' && invitationPattern.test(token) &&
      Number.isFinite(expiresAt) && expiresAt > at && expiresAt <= at + invitationStorageDuration
      ? token : null;
  } catch {
    return fragmentToken;
  }
}

function invitationCode(value) {
  const input = String(value ?? '').trim();
  if (invitationPattern.test(input)) return input;
  try {
    return familyInvitationFromFragment(new URL(input).hash);
  } catch {
    return null;
  }
}

function button(action, label, { primary, small, glyph, labelFor, id, email } = {}) {
  return `<button type="button" class="btn${primary ? ' primary' : ''}${small ? ' tiny' : ''}" data-act="${action}"
    ${id ? ` data-family-id="${escape(id)}"` : ''}
    ${email ? ` data-family-email="${escape(email)}"` : ''}
    ${labelFor ? ` aria-label="${escape(label + ' ' + labelFor)}"` : ''}>${glyph ? icon(glyph, 16) : ''}${escape(label)}</button>`;
}

function summaryText(summary) {
  if (!summary) return 'Status privat';
  return [
    summary.active ? 'Schutz aktiv' : 'Schutz inaktiv',
    `${summary.open} offen`,
    `${summary.completed} abgeschlossen`,
  ].join(' · ');
}

function memberList(members) {
  if (!members.length) return 'Noch keine Mitglieder beigetreten.';
  return members.map(({ id, email, summary }) => `
    <div class="event">
      <div>
      <strong>${escape(email)}</strong>
      <span class="item-sub">${escape(summaryText(summary))}</span>
      ${button('family-remove', 'Mitgliedschaft beenden', { small: true, id, email, labelFor: email })}
      </div>
    </div>
  `).join('');
}

function inviteList(invites) {
  if (!invites.length) return 'Keine offenen Einladungen.';
  return invites.map(({ id, email, expiresAt }) => `
    <div class="event">
      <div>
      <strong>${escape(email)}</strong>
      <span class="item-sub">Gültig bis ${escape(date.format(new Date(expiresAt)))}</span>
      ${button('family-revoke', 'Einladung widerrufen', { small: true, id, email, labelFor: email })}
      </div>
    </div>
  `).join('');
}

export function renderFamily(family) {
  if (!family) return '';
  let contents;
  if (family.role === 'manager') {
    contents = `
      <div class="card-head">
        <p>Erwachsene Mitglieder schützen ihre Daten mit einem eigenen Konto.</p>
        ${button('family-invite', 'Mitglied einladen', { primary: true, glyph: 'send' })}
      </div>
      <dl class="facts">
        <dt>Mitglieder</dt><dd>${memberList(family.members)}</dd>
        <dt>Einladungen</dt><dd>${inviteList(family.invites)}</dd>
      </dl>
      <div class="actions">${button('family-leave-manager', 'Familie auflösen')}</div>`;
  } else if (family.role === 'member') {
    const manager = family.members[0];
    contents = `
      <dl class="facts">
        ${manager ? `<dt>Verwaltung</dt><dd>${escape(manager.email)}</dd>` : ''}
        <dt>Dein Schutzstatus</dt><dd>${family.summaryShared ? 'Für die Verwaltung freigegeben' : 'Privat'}</dd>
      </dl>
      <div class="actions">
        ${family.summaryShared
          ? button('family-share-off', 'Status privat stellen')
          : button('family-share-on', 'Schutzstatus teilen')}
        ${button('family-leave', 'Familie verlassen')}
      </div>`;
  } else {
    contents = `
      <p>Richte eine Familie ein oder nimm eine Einladung an. Jedes Mitglied erteilt seinen eigenen Schutzauftrag.</p>
      <div class="actions">
        ${button('family-create', 'Familie einrichten', { primary: true, glyph: 'user' })}
        ${button('family-join', 'Einladung annehmen')}
      </div>`;
  }
  return `<section class="card connected-mail" aria-labelledby="family-heading">
    <h2 id="family-heading">Familie</h2>${contents}
  </section>`;
}

const sharingText = 'Die Familienverwaltung sieht dann, ob dein Schutz aktiv ist und wie viele Fälle offen oder abgeschlossen sind.';

function familyForm(action, html, label) {
  return `<form data-family-form="${action}">
    ${html}
    <p class="error" role="alert"></p>
    <div class="actions"><button type="submit" class="btn primary">${escape(label)}</button>
    ${button('close', 'Abbrechen')}</div>
  </form>`;
}

export function createFamilyUi({ api, modal, close, render, notify, updateState }) {
  function openInvitation(token = '') {
    modal('Familieneinladung annehmen', familyForm('join', `
      <label class="field">Einladungslink oder Einmalcode
        <input name="invitation" value="${escape(token)}" maxlength="512" required>
      </label>
      <p class="hint" data-family-inviter aria-live="polite">Die Einladung gilt für die E-Mail-Adresse des eingeladenen Kontos.</p>
      <label class="check"><input type="checkbox" name="shareSummary">Meinen Schutzstatus mit der Familienverwaltung teilen</label>
      <p class="hint">${sharingText}</p>`, 'Familie beitreten'));
    const form = document.querySelector('[data-family-form="join"]');
    const input = form.elements.invitation;
    const info = form.querySelector('[data-family-inviter]');
    const refresh = async () => {
      const current = invitationCode(input.value);
      if (!current) {
        info.textContent = 'Die Einladung gilt für die E-Mail-Adresse des eingeladenen Kontos.';
        return;
      }
      let copy;
      try {
        const { email } = await api('/api/family', { action: 'preview', token: current });
        copy = 'Eingeladen von ' + email + '.';
      } catch (issue) {
        copy = issue.message;
      }
      if (form.isConnected && invitationCode(input.value) === current) info.textContent = copy;
    };
    input.addEventListener('change', refresh);
    if (token) void refresh();
  }

  function confirm(action, title, copy, label, values = {}) {
    const inputs = Object.entries(values).map(([field, value]) =>
      `<input type="hidden" name="${field}" value="${escape(value)}">`).join('');
    modal(title, familyForm(action, `<p>${escape(copy)}</p>` + inputs, label));
  }

  function showInvitation(invitation) {
    const { email, token, expiresAt } = invitation;
    const url = new URL('/app', location.origin);
    url.hash = 'profile?' + new URLSearchParams({ einladung: token });
    modal('Einladung teilen', `
      <p>Für ${escape(email)} bis ${escape(date.format(new Date(expiresAt)))}.</p>
      <label class="field">Einladungslink
        <input id="family-invite-link" readonly value="${escape(url.href)}">
      </label>
      <label class="field">Einmalcode
        <input id="family-invite-code" readonly value="${escape(token)}">
      </label>
      <p class="hint">Teile einen der beiden Zugänge mit der eingeladenen Person, bevor du dieses Fenster schließt.</p>
      <div class="actions">
        ${button('family-copy-link', 'Link kopieren', { primary: true })}
        ${button('family-copy-code', 'Code kopieren')}
      </div>`);
  }

  async function copyInvitation(action, element) {
    const input = element.closest('dialog').querySelector(action === 'family-copy-link'
      ? '#family-invite-link'
      : '#family-invite-code');
    try {
      await navigator.clipboard.writeText(input.value);
      notify('Einladung kopiert.');
    } catch {
      input.focus();
      input.select();
      notify('Einladung markiert. Du kannst sie jetzt kopieren.');
    }
  }

  async function click(action, element) {
    const { familyEmail: email, familyId: id } = element?.dataset ?? {};
    switch (action) {
      case 'family-create':
        confirm('create', 'Familie einrichten', 'Du kannst anschließend Erwachsene zu deiner Familie einladen.', 'Familie einrichten');
        break;
      case 'family-invite':
        modal('Mitglied einladen', familyForm('invite', `
          <label class="field">E-Mail-Adresse des Mitglieds
            <input name="email" type="email" autocomplete="off" maxlength="200" required>
          </label>
          <p class="hint">Die eingeladene Person tritt mit ihrem eigenen bestätigten Konto bei.</p>`, 'Einladung erstellen'));
        break;
      case 'family-join':
        openInvitation();
        break;
      case 'family-share-on':
        confirm('share', 'Schutzstatus teilen', sharingText, 'Status teilen', { enabled: 'true' });
        break;
      case 'family-share-off':
        confirm('share', 'Schutzstatus privat stellen', 'Der Zugriff der Familienverwaltung auf deinen Schutzstatus endet sofort.', 'Privat stellen', { enabled: 'false' });
        break;
      case 'family-remove':
        confirm('remove', 'Mitgliedschaft beenden', `Die Familienmitgliedschaft von ${email} endet.`, 'Mitgliedschaft beenden', { memberId: id });
        break;
      case 'family-revoke':
        confirm('revoke', 'Einladung widerrufen', `Der Einladungslink für ${email} wird ungültig.`, 'Einladung widerrufen', { inviteId: id });
        break;
      case 'family-leave':
        confirm('leave', 'Familie verlassen', 'Deine Familienmitgliedschaft endet.', 'Familie verlassen');
        break;
      case 'family-leave-manager':
        confirm('leave', 'Familie auflösen', 'Damit enden alle Mitgliedschaften und offenen Einladungen dieser Familie.', 'Familie auflösen');
        break;
      case 'family-copy-link':
      case 'family-copy-code':
        await copyInvitation(action, element);
        break;
      default:
        return false;
    }
    return true;
  }

  async function submit(event) {
    const form = event.target;
    const action = form.dataset.familyForm;
    if (!action) return false;
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const error = form.querySelector('.error');
    const submitButton = form.querySelector('button[type="submit"]');
    const request = { action };
    if (action === 'invite') request.email = data.email;
    if (action === 'join') {
      const token = invitationCode(data.invitation);
      if (!token) {
        error.textContent = 'Gib einen gültigen Einmalcode oder Einladungslink ein.';
        return true;
      }
      request.token = token;
      request.shareSummary = data.shareSummary === 'on';
    }
    if (action === 'share') request.enabled = data.enabled === 'true';
    if (action === 'remove') request.memberId = data.memberId;
    if (action === 'revoke') request.inviteId = data.inviteId;
    error.textContent = '';
    submitButton.disabled = true;
    try {
      const result = await api('/api/family', request);
      updateState(result.family ?? result);
      if (result.invitation) {
        render();
        showInvitation(result.invitation);
      } else {
        close();
        render();
        notify({
          create: 'Familie eingerichtet.',
          join: 'Du bist der Familie beigetreten.',
          share: 'Deine Einstellung wurde gespeichert.',
          remove: 'Mitgliedschaft beendet.',
          revoke: 'Einladung widerrufen.',
          leave: 'Mitgliedschaft beendet.',
        }[action]);
      }
    } catch (issue) {
      error.textContent = issue.message;
    } finally {
      submitButton.disabled = false;
    }
    return true;
  }

  return { click, submit, openInvitation };
}
