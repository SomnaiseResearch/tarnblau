const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

const button = (action, label, id = '') =>
  '<button class="btn tiny" type="button" data-act="profile-data-' + action + '" data-id="' +
  escape(id) + '">' + escape(label) + '</button>';

export function profileDataCard() {
  return '<section class="card connected-mail"><div class="card-head"><div><h2>Daten zur Löschung</h2>' +
    '<p>Verwalte bestätigte E-Mails, Anschriften und Telefonnummern für deine Anfragen.</p></div>' +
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

function itemList(state) {
  return [
    ['email', 'E-Mail-Adressen'],
    ['address', 'Anschriften'],
    ['phone', 'Telefonnummern'],
  ].map(([kind, label]) => {
    let rows = state.items.filter((item) => item.kind === kind).map((item) =>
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

export function createProfileDataUi({ api, modal, onChange }) {
  function showState(editor, state, message) {
    const pending = editor.querySelector('[data-link-pending]');
    if (pending) {
      pending.hidden = !state.verification;
      editor.querySelector('[data-link-status]').textContent = message || (state.verification
        ? 'Bestätigungscode für ' + state.verification.email + '.'
        : '');
    }
    const list = editor.querySelector('[data-profile-data-list]');
    if (list && state.items) list.innerHTML = itemList(state);
    if (state.items) onChange(state.items);
  }
  async function load(editor) {
    const state = await api('/api/profile-data');
    if (editor.isConnected) showState(editor, state);
  }
  async function click(action, element) {
    if (action === 'profile-data-open') {
      const state = await api('/api/profile-data');
      modal('Daten zur Löschung', '<div data-profile-data-editor>' +
        '<p>Wir verwenden deine Angaben nur, wenn der Datenbroker sie zur Zuordnung braucht.</p>' +
        '<div data-profile-data-list></div>' +
        (state.emailVerificationAvailable ? linkedEmailForm()
          : '<p class="hint">E-Mail-Bestätigung ist derzeit nicht verfügbar.</p>') +
        '<label class="field">Weitere Anschrift<input type="text" data-profile-address maxlength="240" autocomplete="street-address"></label>' +
        '<div class="actions">' + button('address', 'Anschrift hinzufügen') + '</div>' +
        '<label class="field">Weitere Telefonnummer<input type="tel" data-profile-phone maxlength="36" autocomplete="tel" placeholder="+49 …"></label>' +
        '<div class="actions">' + button('phone', 'Telefonnummer hinzufügen') + '</div>' +
        '<p class="hint" role="status" data-profile-status></p></div>');
      showState(document.querySelector('[data-profile-data-editor]'), state);
      return;
    }
    const editor = element.closest('[data-profile-data-editor]');
    if (!editor) return;
    const selector = (name) => editor.querySelector('[data-' + name + ']');
    const operation = action.slice('profile-data-'.length);
    const email = selector('linked-email');
    const code = selector('linked-code');
    element.disabled = true;
    try {
      if (operation === 'start') {
        if (!email.value.trim() || !email.reportValidity()) throw Error('Gib eine gültige E-Mail-Adresse ein.');
        const result = await api('/api/profile-data', {
          action: 'start', email: email.value, professional: selector('linked-work').checked,
        });
        showState(editor, result, result.verification
          ? 'Ein Code wurde für ' + result.verification.email + ' angefordert.'
          : 'Diese Adresse ist bereits verknüpft.');
      } else if (operation === 'verify' || operation === 'resend') {
        const result = await api('/api/profile-data', { action: operation, ...(operation === 'verify' ? { code: code.value.trim() } : {}) });
        code.value = '';
        if (!result.verification) email.value = '';
        showState(editor, result, operation === 'verify' ? 'E-Mail-Adresse bestätigt.' : 'Ein neuer Code wurde angefordert.');
      } else {
        const input = ['address', 'phone'].includes(operation) ? selector('profile-' + operation) : null;
        const result = await api('/api/profile-data', input
          ? { action: 'add', kind: operation, value: input.value }
          : { action: 'remove', id: element.dataset.id });
        if (input) input.value = '';
        showState(editor, result);
        selector('profile-status').textContent = input ? 'Angabe gespeichert.' : 'Angabe entfernt.';
      }
    } catch (error) {
      const status = ['start','verify','resend'].includes(operation) ? selector('link-status') : selector('profile-status');
      status.textContent = error.message;
    } finally {
      element.disabled = false;
    }
  }
  return { click, load };
}
