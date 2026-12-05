import { euList, fits } from '../presentation.ts';
import type { DashboardState, PilotPreview } from '../types.ts';

export type SetupMode = 'automatic' | 'live' | 'test';

type OfferState = Pick<DashboardState, 'account' | 'authorizationTerms' | 'automaticRoutes' | 'brokers' |
  'countries' | 'linkedProfessional' | 'pilotAvailable' | 'pilotBrokers' | 'production' | 'profile' | 'workspaceUnavailable'>;

export function setupMode(state: OfferState, value: string | undefined): SetupMode {
  if (value === 'automatic' || value === 'live' || value === 'test') return value;
  return state.production ? 'automatic' : 'test';
}

export function canExtendCoverage(state: OfferState, country: string) {
  return !!state.account?.emailVerified && !!state.authorizationTerms.continuing && euList.includes(country);
}

export function canWaitForCoverage(state: OfferState, mode: SetupMode, country: string, availableCount: number) {
  return mode === 'automatic' && availableCount === 0 && canExtendCoverage(state, country);
}

export function availableSetupModes(state: OfferState) {
  const automaticAvailable = !!state.automaticRoutes?.length;
  const canWait = state.countries.some((country) => canExtendCoverage(state, country));
  const modes: [SetupMode, string][] = [];
  const testMode: [SetupMode, string] = ['test', 'Mit Testanfragen ausprobieren'];
  if (!state.production && !automaticAvailable) modes.push(testMode);
  if (automaticAvailable || canWait) modes.push(['automatic', automaticAvailable
    ? 'Vergissmich übernimmt den Versand'
    : 'Schutzauftrag für künftige Anbieter einrichten']);
  if (state.pilotAvailable) modes.push(['live', 'Mit Einladungscode starten']);
  if (!state.production && automaticAvailable) modes.push(testMode);
  return modes;
}

export function authorizationTerms(state: OfferState, mode: SetupMode, continuing = false, notifyRecipients = false) {
  if (mode === 'test') return state.authorizationTerms.test;
  if (notifyRecipients) return state.authorizationTerms[continuing ? 'continuingRecipients' : 'recipients'];
  return state.authorizationTerms[continuing ? 'continuing' : 'live'];
}

export function presentedRoutes(state: OfferState, country: string) {
  return (state.automaticRoutes ?? []).filter((route) => route.country === country)
    .map(({ id, channel, identifiers }) => ({ id, channel, identifiers: [...identifiers].sort() }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

export function setupChoices(state: OfferState, mode: SetupMode, country: string, invitePreview: PilotPreview | null) {
  const automatic = mode === 'automatic';
  const approved = new Map(presentedRoutes(state, country).map((route) => [route.id, route]));
  const pilot = new Set(invitePreview?.brokers || state.pilotBrokers);
  return state.brokers
    .filter((broker) => fits(broker, country) &&
      (automatic ? approved.has(broker.id) : mode !== 'live' || pilot.has(broker.id)))
    .map((broker) => {
      const partner = mode === 'live' && invitePreview?.drpBrokers?.includes(broker.id);
      const offeredRoute = automatic ? approved.get(broker.id) : undefined;
      const identifiers = automatic ? (offeredRoute?.identifiers ?? []) : partner ? ['email'] : broker.identifiers;
      const needsWork = identifiers.includes('workEmail') || (mode === 'live' && !invitePreview);
      return { broker, identifiers, needsWork, channel: offeredRoute?.channel ?? broker.route };
    });
}

export function canSelectWorkRoutes(state: OfferState, mode: SetupMode, primaryWorkEmail: boolean) {
  return primaryWorkEmail || (mode === 'automatic' && !!state.linkedProfessional);
}

type SetupChoice = ReturnType<typeof setupChoices>[number];

export function setupChoiceKey({ broker, channel, identifiers }: SetupChoice) {
  return JSON.stringify([broker.id, broker.name, channel, identifiers]);
}

export function setupOfferKey(state: OfferState, mode: SetupMode, country: string, invitePreview: PilotPreview | null) {
  return JSON.stringify([
    state.account, state.workspaceUnavailable, !!state.profile,
    setupChoices(state, mode, country, invitePreview).map(setupChoiceKey).sort(),
    mode === 'automatic' ? [
      presentedRoutes(state, country),
      state.linkedProfessional ?? 0,
      authorizationTerms(state, mode, true),
      authorizationTerms(state, mode, false, true),
      authorizationTerms(state, mode, true, true),
    ] : null,
    authorizationTerms(state, mode),
  ]);
}
