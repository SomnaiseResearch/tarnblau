import { html, render as renderTemplate } from 'lit';
import { readAuthorizationProof, requiredElement as $, textFields } from '../forms.ts';
import { euList, fits, formatDay as day } from '../presentation.ts';
import type { createProfileDataUi } from '../profile-data-ui.ts';
import { errorMessage } from '../types.ts';
import type { ApiRequest, DashboardState, Modal, PilotPreview } from '../types.ts';
import {
  authorizationTerms, availableSetupModes, canExtendCoverage, canSelectWorkRoutes, canWaitForCoverage,
  presentedRoutes, selectedDirectory, setupChoiceKey, setupChoices, setupMode, setupOfferKey,
} from './offer.ts';
import { additionalProof, brokerChoices, onboardingForm, signaturePanel } from './view.ts';

interface OnboardingOptions {
  api: ApiRequest;
  modal: Modal;
  workspace: {
    read(): DashboardState;
    update(state: DashboardState, redraw?: boolean): void;
  };
  profileDataUi: Pick<ReturnType<typeof createProfileDataUi>, 'load' | 'saveAdvertisingId'>;
  onComplete(state: DashboardState, awaitingCoverage: boolean): void;
}

function isOpen(form: HTMLFormElement) {
  return form.isConnected && !!form.closest('dialog')?.open;
}

function formMode(form: HTMLFormElement, state: DashboardState) {
  return setupMode(state, form.querySelector<HTMLInputElement | HTMLSelectElement>('[name="sendMode"]')?.value);
}

function submissionKey(data: FormData) {
  return JSON.stringify(Array.from(data, ([key, value]) => [
    key, typeof value === 'string' ? value : value.name ? [value.name, value.lastModified, value.size, value.type] : [],
  ]));
}

export function createOnboarding({ api, modal, workspace, profileDataUi, onComplete }: OnboardingOptions) {
  let invitePreview: PilotPreview | null = null;
  let submissions = 0;
  const onboardingSelections = new Map<string, Set<FormDataEntryValue>>();
  const onboardingExclusions = new Map<string, string[]>();

  function open() {
    invitePreview = null;
    onboardingSelections.clear();
    onboardingExclusions.clear();
    const state = workspace.read();
    const modes = availableSetupModes(state);
    if (!modes.length)
      return modal('Dein Schutzprofil', html`<p>Der Versand ist derzeit noch nicht verfügbar. Sobald er freigegeben ist, kannst du dein Schutzprofil einrichten.</p>`);
    modal('Dein Schutzprofil', onboardingForm(state, modes));
    const form = $<HTMLFormElement>('#onboard-form');
    const entriesForm = $<HTMLFormElement>('#onboarding-profile-entries');
    const contactEditor = form.querySelector<HTMLDetailsElement>('#on-profile-entries');
    // Extra entries are saved independently and never get included in the signed profile payload.
    for (const entry of form.querySelectorAll('[data-profile-data-editor] :is(input, select)'))
      entry.setAttribute('form', entriesForm.id);
    entriesForm.addEventListener('submit', (event) => event.preventDefault());
    form.addEventListener('input', (event) => {
      if (event.target instanceof HTMLInputElement && event.target.name === 'pilotCode' && invitePreview) {
        invitePreview = null;
        updateTargets(form);
      }
    });
    form.addEventListener('change', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
      if (['country', 'sendMode', 'workEmail', 'futureBrokers', 'trackRecipients'].includes(target.name)) updateTargets(form);
      if (target.name === 'brokers') updateSetupFields(form);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void submit(form);
    });
    const inviteButton = form.querySelector<HTMLButtonElement>('[data-act="check-invite"]');
    if (inviteButton) inviteButton.addEventListener('click', () => void checkInvite(form, inviteButton));
    contactEditor?.addEventListener('toggle', () => {
      if (contactEditor.open && !contactEditor.hidden) loadProfileEditor(contactEditor);
    });
    updateTargets(form);
  }

  function loadProfileEditor(editor: HTMLElement) {
    if (editor.dataset.loading || editor.dataset.loaded) return;
    editor.dataset.loading = 'true';
    void profileDataUi.load(editor)
      .then(() => { editor.dataset.loaded = 'true'; }, () => {})
      .finally(() => { delete editor.dataset.loading; });
  }

  async function checkInvite(form: HTMLFormElement, button: HTMLButtonElement) {
    const entry = $<HTMLInputElement>('input[name="pilotCode"]', form);
    const code = entry.value.trim();
    button.disabled = true;
    try {
      const approved = await api<PilotPreview>('/api/pilot-preview', { pilotCode: code });
      if (!isOpen(form) || entry.value.trim() !== code) return;
      invitePreview = approved;
      $<HTMLSelectElement>('#on-country', form).value = approved.country;
      updateTargets(form);
    } catch (error) {
      if (isOpen(form)) $('#pilot-hint', form).textContent = errorMessage(error);
    } finally {
      button.disabled = false;
    }
  }

  function excludedSetupBrokers(form: HTMLFormElement, country: string) {
    const state = workspace.read();
    const excluded = new Set(onboardingExclusions.get(country));
    for (const input of form.querySelectorAll<HTMLInputElement>('input[name="brokers"]:enabled')) {
      if (input.checked) excluded.delete(input.value);
      else excluded.add(input.value);
    }
    return state.brokers.filter((broker) => excluded.has(broker.id) && fits(broker, country)).map(({ id }) => id);
  }

  async function refreshSetupOffer(form: HTMLFormElement) {
    const fresh = await api<DashboardState>('/api/state');
    if (!isOpen(form)) return 'closed';
    const before = workspace.read();
    const mode = formMode(form, before);
    const country = $<HTMLSelectElement>('#on-country', form).value;
    const changed = setupOfferKey(before, mode, country, invitePreview) !== setupOfferKey(fresh, mode, country, invitePreview);
    if (!changed) {
      workspace.update(fresh);
      return 'same';
    }
    const previous = new Map(setupChoices(before, mode, country, invitePreview).map((choice) => [choice.broker.id, setupChoiceKey(choice)]));
    const selected = new Set(new FormData(form).getAll('brokers'));
    const retained = new Set<FormDataEntryValue>();
    for (const choice of setupChoices(fresh, mode, country, invitePreview)) {
      const id = choice.broker.id;
      if (selected.has(id) && previous.get(id) === setupChoiceKey(choice)) retained.add(id);
    }
    if (mode === 'automatic') onboardingExclusions.set(country, excludedSetupBrokers(form, country));
    workspace.update(fresh, true);
    const signature = form.querySelector<HTMLInputElement>('[name="signatureName"]');
    if (signature) signature.value = '';
    $<HTMLInputElement>('[name="futureBrokers"]', form).checked = false;
    $<HTMLInputElement>('[name="trackRecipients"]', form).checked = false;
    updateTargets(form, retained);
    if (mode === 'automatic') {
      const list = form.querySelector<HTMLDetailsElement>('#on-targets details');
      if (list) list.open = true;
      const work = $<HTMLDetailsElement>('#on-work', form);
      if (!work.hidden) work.open = true;
    }
    const error = $('.error', form);
    error.tabIndex = -1;
    error.textContent = fresh.profile || fresh.workspaceUnavailable
      ? 'Dein Schutzprofil hat sich geändert. Schließe dieses Fenster, um den aktuellen Stand zu sehen.'
      : 'Versandwege oder Vollmacht wurden aktualisiert. Prüfe die Auswahl und unterschreibe erneut. Deine persönlichen Eingaben sind weiterhin eingetragen.';
    error.focus();
    return 'updated';
  }

  function updateSetupFields(form: HTMLFormElement) {
    const state = workspace.read();
    const mode = formMode(form, state);
    const work = $<HTMLDetailsElement>('#on-work', form);
    const linked = mode === 'automatic' ? state.linkedProfessional || 0 : 0;
    const canSelectWork = canSelectWorkRoutes(state, mode, $<HTMLInputElement>('input[name="workEmail"]', form).checked);
    for (const input of work.querySelectorAll<HTMLInputElement>('input[name=brokers]')) {
      input.disabled = !canSelectWork;
      if (input.disabled) input.checked = false;
    }
    const selected = new Set(new FormData(form).getAll('brokers'));
    const country = $<HTMLSelectElement>('#on-country', form).value;
    const available = setupChoices(state, mode, country, invitePreview);
    const choices = available.filter(({ broker }) => selected.has(broker.id));
    const selectableCount = available.filter(({ needsWork }) => !needsWork || canSelectWork).length;
    const continuing = $<HTMLInputElement>('input[name="futureBrokers"]', form).checked;
    const notifyRecipients = $<HTMLInputElement>('input[name="trackRecipients"]', form).checked;
    const waitingSelected = canWaitForCoverage(state, mode, country, selectableCount) && continuing;
    const needed = new Set(choices.flatMap(({ identifiers }) => identifiers));
    const live = mode === 'automatic' || mode === 'live';
    const contactEditor = form.querySelector<HTMLDetailsElement>('#on-profile-entries');
    const canEditContacts = live && contactEditor !== null;
    if (contactEditor) {
      contactEditor.hidden = !canEditContacts;
      contactEditor.dataset.phoneCountry = country === 'US-CA' ? 'US' : country;
      if (canEditContacts && contactEditor.open) loadProfileEditor(contactEditor);
    }
    const contactHint = form.querySelector('#setup-contact-hint');
    const directory = selectedDirectory(available, selected);
    const dtmSelected = selected.has('dastelefonbuch');
    if (contactHint instanceof HTMLElement) {
      contactHint.hidden = !canEditContacts || (!needed.has('address') && !needed.has('phone') && !dtmSelected);
      contactHint.textContent = dtmSelected
        ? 'Wir bearbeiten die Rufnummern deiner privaten Telefonbucheinträge einzeln. Hinterlege unter „Weitere Kontaktdaten“ die Nummern, unter denen dein Eintrag in Das Telefonbuch oder Das Örtliche veröffentlicht ist.'
        : 'Die ausgewählten Anbieter können Anschriften oder Telefonnummern zur Zuordnung benötigen. Du kannst sie unter „Weitere Kontaktdaten“ hinterlegen.';
    }
    const fields = $('#setup-identifiers', form);
    for (const field of fields.querySelectorAll<HTMLElement>('[data-identifier]')) {
      const kind = field.dataset.identifier ?? '';
      const advertising = kind === 'advertisingId';
      const savedSeparately = canEditContacts && (kind === 'address' || kind === 'phone');
      field.hidden = !needed.has(kind) || savedSeparately || (advertising && !live);
      for (const control of field.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'))
        control.disabled = field.hidden;
      if (advertising && !field.hidden) loadProfileEditor(field);
    }
    fields.hidden = !fields.querySelector('[data-identifier]:not([hidden])');
    $('[data-on-work-email-hint]', form).hidden = !canEditContacts || mode !== 'automatic' || !state.emailVerificationAvailable;
    const linkedCount = $('#linked-work-count', form);
    linkedCount.hidden = !linked;
    linkedCount.textContent = linked
      ? linked + (linked === 1 ? ' berufliche E-Mail bestätigt.' : ' berufliche E-Mails bestätigt.')
      : '';
    const personalCount = choices.filter(({ needsWork }) => !needsWork).length;
    const workCount = choices.length - personalCount;
    const personalSummary = form.querySelector('#on-targets summary');
    if (personalSummary) personalSummary.textContent = 'Persönliche Anbieter · ' + personalCount + ' ausgewählt';
    $('summary', work).textContent = workCount
      ? 'Berufliche Kontaktdaten · ' + workCount + ' ausgewählt'
      : 'Berufliche Kontaktdaten · freiwillig';
    updateSignature(form, authorizationTerms(state, mode, { continuing, notifyRecipients, directory }),
      live ? choices.map(({ broker }) => broker.id) : []);
    $<HTMLButtonElement>('button[type=submit]', form).disabled =
      (!selected.size && !waitingSelected) || form.dataset.submitting === 'true' ||
      !form.querySelector('[name="signatureName"]') || !!state.profile || !!state.workspaceUnavailable;
  }

  function updateSignature(
    form: HTMLFormElement, terms: ReturnType<typeof authorizationTerms>, recipients: string[],
  ) {
    const signature = $('#on-signature', form);
    const termsKey = JSON.stringify([terms ?? null, recipients.sort()]);
    if (signature.dataset.terms === termsKey) return;
    const hadSignature = !!form.querySelector<HTMLInputElement>('[name="signatureName"]')?.value;
    renderTemplate(signaturePanel(terms), signature);
    signature.dataset.terms = termsKey;
    const signatureInput = form.querySelector<HTMLInputElement>('[name="signatureName"]');
    if (signatureInput) signatureInput.value = '';
    const scopeNote = $('#signature-scope-change', form);
    if (hadSignature) {
      scopeNote.hidden = false;
      scopeNote.textContent = 'Der Umfang der Vollmacht wurde geändert. Prüfe ihn und unterschreibe erneut.';
    }
  }

  function updateTargets(form: HTMLFormElement, retained?: ReadonlySet<FormDataEntryValue>) {
    const state = workspace.read();
    const mode = formMode(form, state);
    const pilot = mode === 'live';
    const automatic = mode === 'automatic';
    const live = pilot || automatic;
    const country = $<HTMLSelectElement>('#on-country', form).value;
    const choices = setupChoices(state, mode, country, invitePreview);
    const personal = choices.filter(({ needsWork }) => !needsWork);
    const professional = choices.filter(({ needsWork }) => needsWork);
    const brokers = choices.map(({ broker }) => broker);
    const workEmail = $<HTMLInputElement>('input[name="workEmail"]', form);
    const future = $<HTMLInputElement>('input[name="futureBrokers"]', form);
    const canExpand = automatic && canExtendCoverage(state, country);
    const selectableCount = canSelectWorkRoutes(state, mode, workEmail.checked) ? choices.length : personal.length;
    const waitingAvailable = canWaitForCoverage(state, mode, country, selectableCount);
    $('#future-coverage', form).hidden = !canExpand;
    future.disabled = !canExpand;
    future.required = waitingAvailable;
    if (!canExpand) future.checked = false;
    $('[data-future-coverage-label]', form).textContent = waitingAvailable
      ? 'Künftige freigegebene Anbieter automatisch aufnehmen'
      : 'Weitere freigegebene Anbieter automatisch aufnehmen';
    $('[data-setup-submit-label]', form).textContent = waitingAvailable
      ? 'Unterschreiben und Auftrag einrichten'
      : 'Unterschreiben und starten';
    const notice = $<HTMLInputElement>('input[name="trackRecipients"]', form);
    const canTrack = automatic && euList.includes(country) && !!state.authorizationTerms.recipients &&
      brokers.some(({ route, removalScope }) => route === 'email' && removalScope !== 'directory_listing');
    $('#recipient-consent', form).hidden = !canTrack;
    notice.disabled = !canTrack;
    if (!canTrack) notice.checked = false;
    const targets = $('#on-targets', form);
    const scope = JSON.stringify([mode, country, choices.map(({ broker, needsWork }) => [broker.id, needsWork])]);
    if (targets.dataset.scope) onboardingSelections.set(targets.dataset.scope, new Set(new FormData(form).getAll('brokers')));
    const checked = retained ?? onboardingSelections.get(scope) ?? new Set(personal.map(({ broker }) => broker.id));
    if (retained) onboardingSelections.set(scope, new Set(retained));
    const isOpen = targets.querySelector('details')?.open;
    $('[data-setup-notice]', form).textContent = waitingAvailable
      ? 'Du kannst den Schutzauftrag jetzt unterschreiben. Wir starten, sobald ein passender Anbieter freigegeben ist.'
      : live
        ? automatic && !brokers.length
          ? 'Für deinen Wohnort ist der automatische Versand noch nicht verfügbar.'
          : 'Du gibst deine Angaben und Vollmacht einmal ab. Danach bearbeiten wir die Löschanfragen für dich.'
        : 'Testanfragen gehen nur an das Testpostfach von Vergissmich.';
    const pilotInput = form.querySelector<HTMLInputElement>('[name="pilotCode"]');
    if (pilotInput) {
      $('#pilot-field', form).hidden = !pilot;
      pilotInput.disabled = !pilot;
      pilotInput.required = pilot;
      $('#pilot-hint', form).textContent = invitePreview
        ? 'Versandfreigabe bis ' + day(invitePreview.validUntil, true)
        : 'Wenn du einen Einladungscode von Vergissmich hast, kannst du damit die verfügbaren Anbieter ansehen.';
    }
    const eligibleProof = pilot
      ? brokers.filter(
          (b) =>
            b.dispatch === 'signed_mandate' &&
            !invitePreview?.drpBrokers?.includes(b.id) &&
            !invitePreview?.inlineMandateBrokers?.includes(b.id) &&
            !invitePreview?.reviewedMandateBrokers?.includes(b.id),
        )
      : [];
    targets.dataset.scope = scope;
    renderTemplate(personal.length ? html`<details .open=${!!isOpen}><summary>Persönliche Anbieter</summary>
      <p class="hint">Die Auswahl richtet sich nach deinem Wohnsitz. Hier kannst du Anbieter einzeln abwählen.</p>
      ${brokerChoices(personal, checked)}</details>`
      : html`<p class="hint">${pilot && !invitePreview && !brokers.length
        ? 'Prüfe deinen Einladungscode, um die freigegebenen Anbieter zu sehen.'
        : waitingAvailable
          ? brokers.length
            ? 'Die derzeit freigegebenen Anbieter brauchen eine berufliche E-Mail-Adresse.'
            : 'Für deinen Wohnsitz sind aktuell keine Anbieter freigegeben.'
          : 'Für deinen Wohnsitz ist in dieser Auswahl derzeit kein Anbieter für persönliche Daten freigegeben.'}</p>`, targets);
    const work = $<HTMLDetailsElement>('#on-work', form);
    work.hidden = professional.length === 0;
    workEmail.disabled = work.hidden;
    if (work.hidden) work.open = false;
    renderTemplate(brokerChoices(professional, checked), $('#on-work-targets', work));
    renderTemplate(additionalProof(eligibleProof), $('#on-proof', form));
    updateSetupFields(form);
  }

  async function submit(form: HTMLFormElement) {
    if (form.dataset.submitting === 'true') return;
    const submitted = new FormData(form);
    const data = textFields(submitted);
    const button = $<HTMLButtonElement>('button[type=submit]', form);
    button.disabled = true;
    form.dataset.submitting = 'true';
    submissions++;
    try {
      if (await refreshSetupOffer(form) !== 'same') return;
      if (submissionKey(submitted) !== submissionKey(new FormData(form)))
        throw Error('Deine Angaben wurden während der Prüfung geändert. Prüfe sie und sende das Formular erneut ab.');
      const proof = await readAuthorizationProof(form, data.proofBroker);
      delete data.proofFile;
      delete data.proofBroker;
      const state = workspace.read();
      const selection = setupMode(state, data.sendMode);
      const mode = selection === 'automatic' ? 'live' : selection;
      if (selection === 'live' && !invitePreview && !state.pilotBrokers.length)
        throw Error('Zeige die Empfänger für deinen Pilotcode an.');
      const brokers = submitted.getAll('brokers').filter((value) => typeof value === 'string'),
        country = data.country ?? '';
      const futureBrokers = data.futureBrokers === 'on';
      const trackRecipients = data.trackRecipients === 'on';
      const canSelectWork = canSelectWorkRoutes(state, selection, data.workEmail === 'on');
      const offered = setupChoices(state, selection, country, invitePreview);
      const selectableCount = offered.filter(({ needsWork }) => !needsWork || canSelectWork).length;
      const awaitingCoverage = !brokers.length && futureBrokers &&
        canWaitForCoverage(state, selection, country, selectableCount);
      if (!brokers.length && !awaitingCoverage) throw Error('Wähle mindestens einen passenden Anbieter aus.');
      const terms = authorizationTerms(state, mode, {
        continuing: futureBrokers, notifyRecipients: trackRecipients, directory: selectedDirectory(offered, new Set(brokers)),
      });
      if (!terms) throw Error('Die Vollmacht ist gerade nicht verfügbar.');
      const { version, agent } = terms;
      const signature = { name: data.signatureName, version, agent };
      const automaticChoice = selection === 'automatic' ? {
        enrollment: 'automatic',
        presentedRoutes: presentedRoutes(state, country),
        ...(futureBrokers ? { excludedBrokers: excludedSetupBrokers(form, country) } : {}),
      } : {};
      delete data.signatureName;
      const advertising = form.querySelector('[data-identifier="advertisingId"]:not([hidden])');
      if (advertising) await profileDataUi.saveAdvertisingId(advertising);
      const updated = await api<DashboardState>('/api/profile', {
        ...data,
        proof,
        workEmail: data.workEmail === 'on',
        consent: true,
        signature,
        futureBrokers,
        trackRecipients,
        mode,
        ...automaticChoice,
        ...(awaitingCoverage ? { awaitingCoverage: true } : {}),
        brokers,
        intervalMonths: Number(data.intervalMonths),
        autoExpand: brokers.length === state.brokers.filter((b) => fits(b, country)).length,
      });
      onComplete(updated, awaitingCoverage);
    } catch (error) {
      if (isOpen(form) && error instanceof Error && 'status' in error && (error.status === 409 || error.status === 400)) {
        try {
          if (await refreshSetupOffer(form) !== 'same') return;
        } catch {
          // Keep the original error if the updated offer cannot be read.
        }
      }
      $('.error', form).textContent = errorMessage(error);
    } finally {
      delete form.dataset.submitting;
      submissions--;
      if (isOpen(form)) updateSetupFields(form);
      else button.disabled = false;
    }
  }

  return {
    open,
    get pending() { return submissions > 0; },
    linkedAddressesChanged() {
      const form = document.querySelector<HTMLFormElement>('#onboard-form');
      if (form && isOpen(form)) updateTargets(form);
    },
  };
}
