import { html, nothing, render as renderTemplate } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { icon } from '../shared/icons.ts';
import { familyInvitationFromFragment, invitationPattern } from '../shared/family-invitation.ts';
import { errorMessage } from './types.ts';
import type { ApiRequest, FamilyInvitation, FamilyInvitationCard, FamilyMember, FamilyState, Modal, ProtectionSummary } from './types.ts';

const entities: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);

const date = new Intl.DateTimeFormat('de-DE', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function invitationCode(value: FormDataEntryValue | string | null | undefined) {
  const input = typeof value === 'string' ? value.trim() : '';
  if (invitationPattern.test(input)) return input;
  try {
    return familyInvitationFromFragment(new URL(input).hash);
  } catch {
    return null;
  }
}

interface ButtonOptions {
  primary?: boolean;
  small?: boolean;
  glyph?: string;
  labelFor?: string;
  id?: string;
  email?: string;
}

function button(action: string, label: string, { primary, small, glyph, labelFor, id, email }: ButtonOptions = {}) {
  return `<button type="button" class="btn${primary ? ' primary' : ''}${small ? ' tiny' : ''}" data-act="${action}"
    ${id ? ` data-family-id="${escape(id)}"` : ''}
    ${email ? ` data-family-email="${escape(email)}"` : ''}
    ${labelFor ? ` aria-label="${escape(label + ' ' + labelFor)}"` : ''}>${glyph ? icon(glyph, 16) : ''}${escape(label)}</button>`;
}

function familyButton(action: string, label: string, { primary, small, glyph, labelFor, id, email }: ButtonOptions = {}) {
  return html`<button type="button" class="btn${primary ? ' primary' : ''}${small ? ' tiny' : ''}"
    data-act=${action} data-family-id=${ifDefined(id)} data-family-email=${ifDefined(email)}
    aria-label=${ifDefined(labelFor && label + ' ' + labelFor)}>${glyph ? unsafeHTML(icon(glyph, 16)) : nothing}${label}</button>`;
}

function summaryText(summary: ProtectionSummary | null) {
  if (!summary) return 'Status privat';
  return [
    summary.active ? 'Schutz aktiv' : 'Schutz inaktiv',
    `${summary.open} offen`,
    `${summary.completed} abgeschlossen`,
  ].join(' · ');
}

function memberList(members: FamilyMember[]) {
  if (!members.length) return 'Noch keine Mitglieder beigetreten.';
  return members.map(({ id, email, summary }) => html`
    <div class="event">
      <div>
        <strong>${email}</strong>
        <span class="item-sub">${summaryText(summary)}</span>
        ${familyButton('family-remove', 'Mitgliedschaft beenden', { small: true, id, email, labelFor: email })}
      </div>
    </div>`);
}

function formattedDate(value: number | undefined) {
  return value && Number.isFinite(value) ? date.format(value) : '';
}

function expiryText(expiresAt: number | undefined) {
  const formatted = formattedDate(expiresAt);
  return formatted ? 'Gültig bis ' + formatted : '';
}

function inviteList(invites: FamilyInvitationCard[]) {
  if (!invites.length) return 'Keine offenen Einladungslinks.';
  return invites.map(({ id, expiresAt }) => html`
    <div class="event">
      <div>
        <strong>Einladungslink</strong>
        <span class="item-sub">${expiryText(expiresAt)}</span>
        ${familyButton('family-revoke', 'Link widerrufen', { small: true, id })}
      </div>
    </div>`);
}

function requestList(requests: Extract<FamilyInvitationCard, { requested: true }>[]) {
  return requests.map(({ id, requestEmail, requestedAt, expiresAt }) => {
    const requested = formattedDate(requestedAt);
    const timestamp = [requested && 'Angefragt am ' + requested, expiryText(expiresAt)].filter(Boolean).join(' · ');
    return html`
      <div class="event">
        <div>
          <strong>${requestEmail}</strong>
          <span class="item-sub">${timestamp}</span>
          <div class="actions">
            ${familyButton('family-approve', 'Bestätigen', { primary: true, small: true, id, email: requestEmail, labelFor: requestEmail })}
            ${familyButton('family-deny', 'Ablehnen', { small: true, id, email: requestEmail, labelFor: requestEmail })}
          </div>
        </div>
      </div>`;
  });
}

function familyContent(family: FamilyState) {
  if (family.role === 'manager') {
    const requests = family.invites.filter((invitation) => invitation.requested === true);
    return html`
      <div class="card-head">
        <p>Erwachsene Mitglieder schützen ihre Daten mit einem eigenen Konto.</p>
        ${familyButton('family-invite', 'Einladungslink erstellen', { primary: true, glyph: 'send' })}
      </div>
      <dl class="facts">
        ${requests.length ? html`<dt>Beitrittsanfragen</dt><dd>${requestList(requests)}</dd>` : nothing}
        <dt>Mitglieder</dt><dd>${memberList(family.members)}</dd>
        <dt>Offene Links</dt><dd>${inviteList(family.invites.filter(({ requested }) => !requested))}</dd>
      </dl>
      <div class="actions">${familyButton('family-leave-manager', 'Familie auflösen')}</div>`;
  }
  if (family.role === 'applicant') {
    return html`
      <p>Deine Beitrittsanfrage wartet auf Bestätigung durch die Gruppenverwaltung.</p>
      ${family.expiresAt ? html`<p class="hint">${expiryText(family.expiresAt)}</p>` : nothing}
      <div class="actions">${familyButton('family-cancel-request', 'Anfrage zurückziehen')}</div>`;
  }
  if (family.role === 'member') {
    const manager = family.members[0];
    return html`
      <dl class="facts">
        ${manager ? html`<dt>Verwaltung</dt><dd>${manager.email}</dd>` : nothing}
        <dt>Dein Schutzstatus</dt><dd>${family.summaryShared ? 'Für die Verwaltung freigegeben' : 'Privat'}</dd>
      </dl>
      <div class="actions">
        ${family.summaryShared
          ? familyButton('family-share-off', 'Status privat stellen')
          : familyButton('family-share-on', 'Schutzstatus teilen')}
        ${familyButton('family-leave', 'Familie verlassen')}
      </div>`;
  }
  return html`
    <p>Richte eine Familie ein oder frage mit einem Einladungslink den Beitritt an. Jedes Mitglied erteilt seinen eigenen Schutzauftrag.</p>
    <div class="actions">
      ${familyButton('family-create', 'Familie einrichten', { primary: true, glyph: 'user' })}
      ${familyButton('family-join', 'Beitritt anfragen')}
    </div>`;
}

export function renderFamily(container: HTMLElement, family: FamilyState | undefined) {
  renderTemplate(family ? html`<section class="card connected-mail" aria-labelledby="family-heading">
    <h2 id="family-heading">Familie</h2>${familyContent(family)}
  </section>` : nothing, container);
}

const sharingText = 'Die Familienverwaltung sieht dann, ob dein Schutz aktiv ist und wie viele Fälle offen oder abgeschlossen sind.';
const invalidInvitationText = 'Die Einladung ist ungültig oder abgelaufen.';

function familyForm(action: string, html: string, label: string) {
  return `<form data-family-form="${action}">
    ${html}
    <p class="error" role="alert"></p>
    <div class="actions"><button type="submit" class="btn primary">${escape(label)}</button>
    ${button('close', 'Abbrechen')}</div>
  </form>`;
}

interface FamilyUiOptions {
  api: ApiRequest;
  modal: Modal;
  close: () => void;
  render: () => void;
  notify: (message: string) => void;
  updateState: (state: FamilyState) => void;
}

export function createFamilyUi({ api, modal, close, render, notify, updateState }: FamilyUiOptions) {
  function openInvitation(token = '') {
    modal('Beitritt zur Familie anfragen', familyForm('join', `
      <label class="field">Einladungslink oder Einmalcode
        <input name="invitation" value="${escape(token)}" maxlength="512" autocomplete="off" required>
      </label>
      <p>Erst wenn du die Anfrage absendest, sieht die Gruppenverwaltung deine bestätigte Konto-E-Mail. Sie entscheidet über den Beitritt.</p>
      <p class="hint" data-family-invitation-status role="status"></p>
      <label class="check"><input type="checkbox" name="shareSummary">Meinen Schutzstatus nach bestätigtem Beitritt teilen</label>
      <p class="hint">${sharingText}</p>`, 'Beitritt anfragen'));
    const form = document.querySelector<HTMLFormElement>('[data-family-form="join"]');
    const input = form?.querySelector<HTMLInputElement>('[name="invitation"]');
    const info = form?.querySelector('[data-family-invitation-status]');
    if (!form || !input || !info) return;
    const refresh = async () => {
      const current = invitationCode(input.value);
      if (!current) {
        info.textContent = input.value.trim() ? invalidInvitationText : '';
        return;
      }
      let copy;
      try {
        const { expiresAt } = await api<{ expiresAt: number }>('/api/family', { action: 'preview', token: current });
        copy = expiryText(expiresAt);
      } catch {
        copy = invalidInvitationText;
      }
      if (form.isConnected && invitationCode(input.value) === current) info.textContent = copy;
    };
    input.addEventListener('change', refresh);
    if (token) void refresh();
  }

  function confirm(action: string, title: string, copy: string, label: string, values: Record<string, string | undefined> = {}) {
    const inputs = Object.entries(values).map(([field, value]) =>
      `<input type="hidden" name="${field}" value="${escape(value)}">`).join('');
    modal(title, familyForm(action, `<p>${escape(copy)}</p>` + inputs, label));
  }

  function showInvitation(invitation: FamilyInvitation) {
    const { token, expiresAt } = invitation;
    const url = new URL('/app', location.origin);
    url.hash = 'profile?' + new URLSearchParams({ einladung: token });
    modal('Einladung teilen', `
      <p>Teile den Link privat. Sobald die Person den Beitritt anfragt, kannst du darüber entscheiden.</p>
      <p class="hint">${escape(expiryText(expiresAt))}. Der Link ist einmal nutzbar.</p>
      <label class="field">Einladungslink
        <input id="family-invite-link" readonly autocomplete="off" value="${escape(url.href)}">
      </label>
      <label class="field">Einmalcode
        <input id="family-invite-code" readonly autocomplete="off" value="${escape(token)}">
      </label>
      <p class="hint">Kopiere den Link oder den Einmalcode, bevor du dieses Fenster schließt.</p>
      <div class="actions">
        ${button('family-copy-link', 'Link kopieren', { primary: true })}
        ${button('family-copy-code', 'Code kopieren')}
      </div>`);
  }

  async function copyInvitation(action: string, element: HTMLElement) {
    const input = element.closest('dialog')?.querySelector<HTMLInputElement>(action === 'family-copy-link'
      ? '#family-invite-link'
      : '#family-invite-code');
    if (!input) return;
    try {
      await navigator.clipboard.writeText(input.value);
      notify('Einladung kopiert.');
    } catch {
      input.focus();
      input.select();
      notify('Einladung markiert. Du kannst sie jetzt kopieren.');
    }
  }

  async function click(action: string, element: HTMLElement) {
    const { familyEmail: email, familyId: id } = element?.dataset ?? {};
    switch (action) {
      case 'family-create':
        confirm('create', 'Familie einrichten', 'Du kannst anschließend Erwachsene zu deiner Familie einladen.', 'Familie einrichten');
        break;
      case 'family-invite':
        confirm('invite', 'Einladungslink erstellen', 'Du teilst den Link privat. Die Person fragt mit ihrem eigenen bestätigten Konto den Beitritt an.', 'Link erstellen');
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
        confirm('revoke', 'Link widerrufen', 'Der Einladungslink wird ungültig.', 'Link widerrufen', { inviteId: id });
        break;
      case 'family-approve':
        confirm('approve', 'Beitritt bestätigen', `${email} wird Mitglied deiner Familie.`, 'Beitritt bestätigen', { inviteId: id });
        break;
      case 'family-deny':
        confirm('revoke', 'Beitritt ablehnen', `Die Anfrage von ${email} wird abgelehnt und der Link wird ungültig.`, 'Beitritt ablehnen', { inviteId: id, denied: 'true' });
        break;
      case 'family-cancel-request':
        confirm('cancel-request', 'Anfrage zurückziehen', 'Deine offene Beitrittsanfrage wird zurückgezogen.', 'Anfrage zurückziehen');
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

  async function submit(event: SubmitEvent) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return false;
    const action = form.dataset.familyForm;
    if (!action) return false;
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const error = form.querySelector('.error');
    const submitButton = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!error || !submitButton) return false;
    const request: Record<string, unknown> = { action };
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
    if (action === 'revoke' || action === 'approve') request.inviteId = data.inviteId;
    error.textContent = '';
    submitButton.disabled = true;
    try {
      const result = await api<FamilyState | { invitation: FamilyInvitation; family: FamilyState }>('/api/family', request);
      if ('invitation' in result) {
        updateState(result.family);
        render();
        showInvitation(result.invitation);
      } else {
        updateState(result);
        close();
        render();
        const messages: Record<string, string> = {
          create: 'Familie eingerichtet.',
          join: 'Beitrittsanfrage gestellt.',
          approve: 'Beitritt bestätigt.',
          'cancel-request': 'Beitrittsanfrage zurückgezogen.',
          share: 'Deine Einstellung wurde gespeichert.',
          remove: 'Mitgliedschaft beendet.',
          revoke: data.denied === 'true' ? 'Beitrittsanfrage abgelehnt.' : 'Einladung widerrufen.',
          leave: 'Mitgliedschaft beendet.',
        };
        if (messages[action]) notify(messages[action]);
      }
    } catch (issue) {
      error.textContent = errorMessage(issue);
    } finally {
      submitButton.disabled = false;
    }
    return true;
  }

  return { click, submit, openInvitation };
}
