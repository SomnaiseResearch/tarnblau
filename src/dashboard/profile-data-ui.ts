import { html, nothing, render as renderTemplate } from 'lit';
import type { TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { errorMessage } from './types.ts';
import type { ApiRequest, ProfileDataKind, ProfileDataState, ProfileItem } from './types.ts';

type ProfileAction = 'open' | 'start' | 'verify' | 'resend' | 'address' | 'phone' | 'advertisingId'
  | 'remove' | 'advertising-remove';

function button(action: ProfileAction, label: string, id = ''): TemplateResult {
  return html`<button class="btn tiny" type="button" data-act=${'profile-data-' + action} data-id=${id}>${label}</button>`;
}

export function profileDataCard(): TemplateResult {
  return html`
    <section class="card connected-mail">
      <div class="card-head">
        <div>
          <h2>Daten zur Löschung</h2>
          <p>Verwalte die Angaben, mit denen Anbieter deine Daten zuordnen können.</p>
        </div>
        ${button('open', 'Daten verwalten')}
      </div>
    </section>
  `;
}

export function linkedEmailForm(): TemplateResult {
  return html`
    <div data-linked-editor>
      <label class="field">Weitere E-Mail-Adresse
        <input type="email" data-linked-email maxlength="200" autocomplete="off">
      </label>
      <label class="check"><input type="checkbox" data-linked-work>Diese Adresse nutze ich beruflich</label>
      <div class="actions">${button('start', 'Code anfordern')}</div>
      <div data-link-pending hidden>
        <label class="field">Bestätigungscode
          <input type="text" data-linked-code inputmode="numeric" autocomplete="one-time-code" maxlength="8">
        </label>
        <div class="actions">${button('verify', 'Adresse bestätigen')} ${button('resend', 'Code erneut senden')}</div>
      </div>
      <p class="hint" role="status" data-link-status></p>
    </div>
  `;
}

export function advertisingIdForm(): TemplateResult {
  return html`
    <section class="profile-advertising" aria-labelledby="profile-advertising-title">
      <h3 id="profile-advertising-title">Mobile Werbe-IDs</h3>
      <p class="hint" id="profile-advertising-hint">
        Eine Werbe-ID ist eine Kennung deines Smartphones oder Tablets.
        Wir verwenden sie nur für Anfragen an Anbieter, die damit deine Werbedaten finden. Die Angabe ist freiwillig.
      </p>
      <div data-advertising-list></div>
      <div class="twocol">
        <label class="field">Gerät
          <select data-profile-advertising-platform aria-describedby="profile-advertising-hint">
            <option value="">Gerät auswählen</option>
            <option value="ios">iPhone oder iPad</option>
            <option value="android">Android</option>
          </select>
        </label>
        <label class="field">Werbe-ID
          <input type="text" data-profile-advertising-id maxlength="64" autocomplete="off" spellcheck="false"
            autocapitalize="none" aria-describedby="profile-advertising-hint">
        </label>
      </div>
      <div class="actions">${button('advertisingId', 'Werbe-ID speichern')}</div>
      <p class="hint" role="status" data-advertising-status></p>
    </section>
  `;
}

function advertisingIdList(items: ProfileItem[]) {
  const ids = items.filter((item) => item.kind === 'advertisingId');
  if (!ids.length) return nothing;
  return html`
    <ul class="profile-data-list" aria-label="Gespeicherte Werbe-IDs">
      ${repeat(ids, (item) => item.id, (item) => html`
        <li>
          <span><bdi>${item.value}</bdi> <small>${item.platform === 'ios' ? 'iPhone oder iPad' : 'Android'}</small></span>
          ${button('advertising-remove', 'Werbe-ID entfernen', item.id)}
        </li>
      `)}
    </ul>
  `;
}

const groups: { kind: Exclude<ProfileDataKind, 'advertisingId'>; label: string }[] = [
  { kind: 'email', label: 'E-Mail-Adressen' },
  { kind: 'address', label: 'Anschriften' },
  { kind: 'phone', label: 'Telefonnummern' },
];

function itemList(state: ProfileDataState, onlyAdditional: boolean): TemplateResult {
  return html`${groups.map(({ kind, label }) => {
    const items = (state.items ?? []).filter((item) => item.kind === kind);
    if (onlyAdditional && !items.length) return nothing;
    const showPrimary = !onlyAdditional && kind === 'email';
    return html`
      <h3>${label}</h3>
      ${items.length || showPrimary ? html`
        <ul class="profile-data-list">
          ${showPrimary ? html`<li><span><bdi>${state.primaryEmail}</bdi> <small>Konto-E-Mail</small></span></li>` : nothing}
          ${repeat(items, (item) => item.id, (item) => html`
            <li>
              <span><bdi>${item.value}</bdi>
                ${kind === 'email' ? html`<small>${item.professional ? 'Beruflich · bestätigt' : 'Bestätigt'}</small>` : nothing}
              </span>
              ${button('remove', 'Entfernen', item.id)}
            </li>
          `)}
        </ul>
      ` : html`<p class="hint">Noch keine Angaben.</p>`}
    `;
  })}`;
}

export function profileContactFields(emailVerificationAvailable: boolean | undefined, onlyAdditional = false): TemplateResult {
  return html`
    <div data-profile-data-list ?data-show-additional-only=${onlyAdditional}></div>
    ${emailVerificationAvailable ? linkedEmailForm() : html`<p class="hint">E-Mail-Bestätigung ist derzeit nicht verfügbar.</p>`}
    <label class="field">Weitere Anschrift
      <input type="text" data-profile-address maxlength="240" autocomplete="street-address">
    </label>
    <div class="actions">${button('address', 'Anschrift hinzufügen')}</div>
    <label class="field">Weitere Telefonnummer
      <input type="tel" data-profile-phone maxlength="36" autocomplete="tel" aria-describedby="profile-phone-hint">
    </label>
    <p class="hint" id="profile-phone-hint">Nummern aus deinem Wohnsitzland kannst du wie gewohnt eingeben. Für andere Länder oder ohne hinterlegten Wohnsitz gib die Vorwahl mit + ein.</p>
    <div class="actions">${button('phone', 'Telefonnummer hinzufügen')}</div>
  `;
}

function profileEditor(emailVerificationAvailable: boolean | undefined): TemplateResult {
  return html`
    <div data-profile-data-editor>
      <p>Wir verwenden deine Angaben nur, wenn der Datenbroker sie zur Zuordnung braucht.</p>
      ${profileContactFields(emailVerificationAvailable)}
      ${advertisingIdForm()}
      <p class="hint" role="status" data-profile-status></p>
    </div>
  `;
}

interface ProfileDataUiOptions {
  api: ApiRequest;
  modal: (title: string, content: TemplateResult) => void;
  onChange: (items: ProfileItem[]) => void;
}

type StatusArea = 'link-status' | 'profile-status' | 'advertising-status';

function setStatus(editor: Element, area: StatusArea, message: string) {
  const node = editor.querySelector<HTMLElement>('[data-' + area + ']');
  if (node) renderTemplate(message, node);
}

export function createProfileDataUi({ api, modal, onChange }: ProfileDataUiOptions) {
  const renderRevision = new WeakMap<Element, number>();

  function showState(editor: Element, state: ProfileDataState, message?: string, updateVerification = true) {
    if (!editor.isConnected) return;
    renderRevision.set(editor, (renderRevision.get(editor) ?? 0) + 1);
    const pending = editor.querySelector<HTMLElement>('[data-link-pending]');
    if (updateVerification && pending) {
      pending.hidden = !state.verification;
      setStatus(editor, 'link-status', message || (state.verification
        ? 'Bestätigungscode für ' + state.verification.email + '.'
        : ''));
    }
    if (state.items) {
      const list = editor.querySelector<HTMLElement>('[data-profile-data-list]');
      if (list) renderTemplate(itemList(state, list.hasAttribute('data-show-additional-only')), list);
      const advertising = editor.querySelector<HTMLElement>('[data-advertising-list]');
      if (advertising) renderTemplate(advertisingIdList(state.items), advertising);
      onChange(state.items);
    }
  }

  async function load(editor: Element | null) {
    if (!editor) return;
    const revision = renderRevision.get(editor);
    const state = await api<ProfileDataState>('/api/profile-data');
    if (renderRevision.get(editor) === revision) showState(editor, state);
  }

  async function saveAdvertisingId(editor: Element) {
    const input = editor.querySelector<HTMLInputElement>('[data-profile-advertising-id]');
    const select = editor.querySelector<HTMLSelectElement>('[data-profile-advertising-platform]');
    const value = input?.value.trim();
    if (!input || input.disabled || !select || !value) return false;
    const platform = select.value;
    if (platform !== 'ios' && platform !== 'android')
      throw Error('Wähle iPhone oder iPad beziehungsweise Android für diese Kennung.');
    const result = await api<ProfileDataState>('/api/profile-data', {
      action: 'add', kind: 'advertisingId', value: { value, platform },
    });
    if (input.value.trim() === value && select.value === platform) {
      input.value = '';
      select.value = '';
    }
    showState(editor, result, undefined, false);
    setStatus(editor, 'advertising-status', 'Werbe-ID gespeichert.');
    return true;
  }

  async function click(action: string, element: HTMLButtonElement) {
    if (action === 'profile-data-open') {
      const state = await api<ProfileDataState>('/api/profile-data');
      modal('Daten zur Löschung', profileEditor(state.emailVerificationAvailable));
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
    const focusedButton = document.activeElement === element;
    let replacement: HTMLElement | null = null;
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
        const enteredCode = code?.value;
        const enteredEmail = email?.value;
        const result = await api<ProfileDataState>('/api/profile-data', {
          action: operation, ...(operation === 'verify' ? { code: enteredCode?.trim() } : {}),
        });
        if (code && code.value === enteredCode) code.value = '';
        if (email && email.value === enteredEmail && !result.verification) email.value = '';
        showState(editor, result, operation === 'verify' ? 'E-Mail-Adresse bestätigt.' : 'Ein neuer Code wurde angefordert.');
        if (operation === 'verify' && !result.verification) replacement = email;
      } else if (operation === 'advertisingId') {
        if (!(await saveAdvertisingId(editor))) throw Error('Gib die Werbe-ID ein, die du speichern möchtest.');
      } else if (operation === 'advertising-remove' || operation === 'remove') {
        const advertising = operation === 'advertising-remove';
        const row = element.closest('li');
        replacement = row?.nextElementSibling?.querySelector('button') ??
          row?.previousElementSibling?.querySelector('button') ??
          selector(advertising ? 'profile-advertising-id' : 'profile-address');
        const result = await api<ProfileDataState>('/api/profile-data', { action: 'remove', id: element.dataset.id });
        showState(editor, result, undefined, false);
        setStatus(editor, advertising ? 'advertising-status' : 'profile-status',
          advertising ? 'Werbe-ID entfernt.' : 'Angabe entfernt.');
      } else if (operation === 'address' || operation === 'phone') {
        const input = selector<HTMLInputElement>('profile-' + operation);
        if (!input) return;
        const value = input.value;
        const country = operation === 'phone' ? editor.getAttribute('data-phone-country') : null;
        const result = await api<ProfileDataState>('/api/profile-data', {
          action: 'add', kind: operation, value, ...(country ? { country } : {}),
        });
        if (input.value === value) input.value = '';
        showState(editor, result, undefined, false);
        setStatus(editor, 'profile-status', 'Angabe gespeichert.');
      }
    } catch (error) {
      replacement = null;
      const area = ['start', 'verify', 'resend'].includes(operation) ? 'link-status'
        : operation === 'advertisingId' || operation === 'advertising-remove' ? 'advertising-status'
        : 'profile-status';
      setStatus(editor, area, errorMessage(error));
    } finally {
      element.disabled = false;
      const dialog = editor.closest('dialog');
      const currentFocus = document.activeElement;
      if (focusedButton && dialog?.open && (currentFocus === document.body || currentFocus === dialog))
        (replacement ?? element).focus({ preventScroll: true });
    }
  }
  return { click, load, saveAdvertisingId };
}
