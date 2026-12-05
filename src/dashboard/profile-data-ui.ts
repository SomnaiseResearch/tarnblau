import { errorMessage } from './types.ts';
import type { ApiRequest, Modal, ProfileDataState, ProfileItem } from './types.ts';

const entities: Record<string, string> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);

const button = (action: string, label: string, id = '') =>
  '<button class="btn tiny" type="button" data-act="profile-data-' + action + '" data-id="' +
  escape(id) + '">' + escape(label) + '</button>';

export function profileDataCard() {
  return '<section class="card connected-mail"><div class="card-head"><div><h2>Daten zur Löschung</h2>' +
    '<p>Verwalte die Angaben, mit denen Anbieter deine Daten zuordnen können.</p></div>' +
    button('open', 'Daten verwalten') + '</div></section>';
}

export function linkedEmailForm() {
  return '<div data-linked-editor><label class="field">Weitere E-Mail-Adresse' +
    '<input type="email" data-linked-email maxlength="200" autocomplete="off"></label>' +
    '<label class="check"><input type="checkbox" data-linked-work>Diese Adresse nutze ich beruflich</label>' +
    '<div class="actions">' + button('start', 'Code anfordern') + '</div>' +
    '<div data-link-pending hidden><label class="field">Bestätigungscode' +
    '<input type="text" data-linked-code inputmode="numeric" autocomplete="one-time-code" maxlength="8"></label>' +
    '<div class="actions">' + button('verify', 'Adresse bestätigen') + button('resend', 'Code erneut senden') + '</div></div>' +
    '<p class="hint" role="status" data-link-status></p></div>';
}

export function advertisingIdForm() {
  return '<section class="profile-advertising" aria-labelledby="profile-advertising-title">' +
    '<h3 id="profile-advertising-title">Mobile Werbe-IDs</h3>' +
    '<p class="hint" id="profile-advertising-hint">Eine Werbe-ID ist eine Kennung deines Smartphones oder Tablets. ' +
    'Wir verwenden sie nur für Anfragen an Anbieter, die damit deine Werbedaten finden. Die Angabe ist freiwillig.</p>' +
    '<div data-advertising-list></div><div class="twocol"><label class="field">Gerät' +
    '<select data-profile-advertising-platform aria-describedby="profile-advertising-hint">' +
    '<option value="">Gerät auswählen</option><option value="ios">iPhone oder iPad</option><option value="android">Android</option>' +
    '</select></label><label class="field">Werbe-ID' +
    '<input type="text" data-profile-advertising-id maxlength="64" autocomplete="off" spellcheck="false" ' +
    'autocapitalize="none" aria-describedby="profile-advertising-hint"></label></div>' +
    '<div class="actions">' + button('advertisingId', 'Werbe-ID speichern') + '</div>' +
    '<p class="hint" role="status" data-advertising-status></p></section>';
}

function advertisingIdList(items: ProfileItem[]) {
  const rows = items.flatMap((item) => item.kind === 'advertisingId'
    ? ['<li><span>' + escape(item.value) + ' <small>' +
      (item.platform === 'ios' ? 'iPhone oder iPad' : 'Android') + '</small></span>' +
      button('advertising-remove', 'Werbe-ID entfernen', item.id) + '</li>']
    : []);
  return rows.length ? '<ul class="profile-data-list" aria-label="Gespeicherte Werbe-IDs">' + rows.join('') + '</ul>' : '';
}

function itemList(state: ProfileDataState) {
  return [
    ['email', 'E-Mail-Adressen'],
    ['address', 'Anschriften'],
    ['phone', 'Telefonnummern'],
  ].map(([kind, label]) => {
    const rows = (state.items ?? []).filter((item) => item.kind === kind).map((item) =>
      '<li><span>' + escape(item.value) +
      (kind === 'email' ? ' <small>' + (item.professional ? 'Beruflich · bestätigt' : 'Bestätigt') + '</small>' : '') +
      '</span>' + button('remove', 'Entfernen', item.id) + '</li>');
    if (kind === 'email') rows.unshift('<li><span>' + escape(state.primaryEmail) +
      ' <small>Konto-E-Mail</small></span></li>');
    return '<h3>' + label + '</h3>' + (rows.length
      ? '<ul class="profile-data-list">' + rows.join('') + '</ul>'
      : '<p class="hint">Noch keine Angaben.</p>');
  }).join('');
}

interface ProfileDataUiOptions {
  api: ApiRequest;
  modal: Modal;
  onChange: (items: ProfileItem[]) => void;
}

export function createProfileDataUi({ api, modal, onChange }: ProfileDataUiOptions) {
  function showState(editor: Element, state: ProfileDataState, message?: string, updateVerification = true) {
    const pending = editor.querySelector<HTMLElement>('[data-link-pending]');
    const pendingStatus = editor.querySelector('[data-link-status]');
    if (updateVerification && pending && pendingStatus) {
      pending.hidden = !state.verification;
      pendingStatus.textContent = message || (state.verification
        ? 'Bestätigungscode für ' + state.verification.email + '.'
        : '');
    }
    const list = editor.querySelector('[data-profile-data-list]');
    if (list && state.items) list.innerHTML = itemList(state);
    const advertising = editor.querySelector('[data-advertising-list]');
    if (advertising && state.items) advertising.innerHTML = advertisingIdList(state.items);
    if (state.items) onChange(state.items);
  }
  async function load(editor: Element | null) {
    if (!editor) return;
    const state = await api<ProfileDataState>('/api/profile-data');
    if (editor.isConnected) showState(editor, state);
  }
  async function saveAdvertisingId(editor: Element) {
    const input = editor.querySelector<HTMLInputElement>('[data-profile-advertising-id]');
    const select = editor.querySelector<HTMLSelectElement>('[data-profile-advertising-platform]');
    const value = input?.value.trim();
    if (!input || input.disabled || !value) return false;
    const platform = select?.value;
    if (platform !== 'ios' && platform !== 'android')
      throw Error('Wähle iPhone oder iPad beziehungsweise Android für diese Kennung.');
    const result = await api<ProfileDataState>('/api/profile-data', {
      action: 'add', kind: 'advertisingId', value: { value, platform },
    });
    if (input.value.trim() === value) input.value = '';
    if (select?.value === platform) select.value = '';
    showState(editor, result, undefined, false);
    const status = editor.querySelector('[data-advertising-status]');
    if (status) status.textContent = 'Werbe-ID gespeichert.';
    return true;
  }
  async function click(action: string, element: HTMLButtonElement) {
    if (action === 'profile-data-open') {
      const state = await api<ProfileDataState>('/api/profile-data');
      modal('Daten zur Löschung', '<div data-profile-data-editor>' +
        '<p>Wir verwenden deine Angaben nur, wenn der Datenbroker sie zur Zuordnung braucht.</p>' +
        '<div data-profile-data-list></div>' +
        (state.emailVerificationAvailable ? linkedEmailForm()
          : '<p class="hint">E-Mail-Bestätigung ist derzeit nicht verfügbar.</p>') +
        '<label class="field">Weitere Anschrift<input type="text" data-profile-address maxlength="240" autocomplete="street-address"></label>' +
        '<div class="actions">' + button('address', 'Anschrift hinzufügen') + '</div>' +
        '<label class="field">Weitere Telefonnummer<input type="tel" data-profile-phone maxlength="36" autocomplete="tel" placeholder="+49 …"></label>' +
        '<div class="actions">' + button('phone', 'Telefonnummer hinzufügen') + '</div>' +
        advertisingIdForm() +
        '<p class="hint" role="status" data-profile-status></p></div>');
      const editor = document.querySelector('#dialog [data-profile-data-editor]');
      if (editor) showState(editor, state);
      return;
    }
    const editor = element.closest('[data-profile-data-editor]');
    if (!editor) return;
    const selector = <T extends HTMLElement = HTMLElement>(name: string) => editor.querySelector<T>('[data-' + name + ']');
    const operation = action.slice('profile-data-'.length);
    const email = selector<HTMLInputElement>('linked-email');
    const code = selector<HTMLInputElement>('linked-code');
    element.disabled = true;
    try {
      if (operation === 'start') {
        if (!email?.value.trim() || !email.reportValidity()) throw Error('Gib eine gültige E-Mail-Adresse ein.');
        const result = await api<ProfileDataState>('/api/profile-data', {
          action: 'start', email: email.value, professional: selector<HTMLInputElement>('linked-work')?.checked ?? false,
        });
        showState(editor, result, result.verification
          ? 'Ein Code wurde für ' + result.verification.email + ' angefordert.'
          : 'Diese Adresse ist bereits verknüpft.');
      } else if (operation === 'verify' || operation === 'resend') {
        const result = await api<ProfileDataState>('/api/profile-data', { action: operation, ...(operation === 'verify' ? { code: code?.value.trim() } : {}) });
        if (code) code.value = '';
        if (email && !result.verification) email.value = '';
        showState(editor, result, operation === 'verify' ? 'E-Mail-Adresse bestätigt.' : 'Ein neuer Code wurde angefordert.');
      } else if (operation === 'advertisingId') {
        if (!(await saveAdvertisingId(editor))) throw Error('Gib die Werbe-ID ein, die du speichern möchtest.');
      } else if (operation === 'advertising-remove' || operation === 'remove') {
        const result = await api<ProfileDataState>('/api/profile-data', { action: 'remove', id: element.dataset.id });
        showState(editor, result, undefined, false);
        const status = selector(operation === 'advertising-remove' ? 'advertising-status' : 'profile-status');
        if (status) status.textContent = operation === 'advertising-remove' ? 'Werbe-ID entfernt.' : 'Angabe entfernt.';
      } else if (operation === 'address' || operation === 'phone') {
        const input = selector<HTMLInputElement>('profile-' + operation);
        if (!input) return;
        const result = await api<ProfileDataState>('/api/profile-data', {
          action: 'add', kind: operation, value: input.value,
        });
        input.value = '';
        showState(editor, result);
        const status = selector('profile-status');
        if (status) status.textContent = 'Angabe gespeichert.';
      }
    } catch (error) {
      const status = ['start', 'verify', 'resend'].includes(operation) ? selector('link-status')
        : operation === 'advertisingId' || operation === 'advertising-remove' ? selector('advertising-status')
        : selector('profile-status');
      if (status) status.textContent = errorMessage(error);
    } finally {
      element.disabled = false;
    }
  }
  return { click, load, saveAdvertisingId };
}
