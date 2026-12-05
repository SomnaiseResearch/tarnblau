import type { activeAccount } from '../accounts.ts';
import { verificationAvailable } from '../account-verification.ts';
import { familyState } from '../family.ts';
import { own } from '../flow.ts';
import { availableAutomaticRoutes } from '../pilot.ts';
import { linkedProfessionalCount } from '../profile-data.ts';
import type { Context } from 'hono';
import { identityFor, production, type HttpBindings } from './environment.ts';
import { rejectRequest } from './request.ts';
import { accountSummary } from './session.ts';
import { snapshotWithEventSync } from './event-sync.ts';

export function availableWorkspace(account: ReturnType<typeof activeAccount>) {
  const workspace = production && account ? own(account.space) : null;
  const unavailable = !!(workspace && !workspace.demo && workspace.mode !== 'live');
  return { workspace, unavailable };
}

export function workspaceIdentity(c: Context<HttpBindings>) {
  const identity = identityFor(c);
  if (availableWorkspace(identity.account).unavailable)
    rejectRequest('Dieses Schutzprofil ist hier nicht verfügbar.', 409);
  return identity;
}

export function currentState(space: string, account: ReturnType<typeof activeAccount>, eventCursor?: string) {
  const { current, eventSync } = snapshotWithEventSync(space, account, eventCursor);
  const { test: _test, ...publicTerms } = current.authorizationTerms;
  const state = production ? {
    ...current,
    production: true,
    mode: 'live',
    gmailAvailable: false,
    gmailConnected: false,
    personalRoutes: {},
    authorizationTerms: publicTerms,
    ...(current.demo ? { cases: [], events: [] } : {}),
  } : current;
  if (!account) return state;

  const accountState = {
    ...state,
    demo: false,
    setupRequired: !state.profile,
    account: accountSummary(account),
    ...(eventSync ? { eventSync } : {}),
    automaticRoutes: account.emailVerified && !state.profile ? availableAutomaticRoutes() : [],
    ...(account.emailVerified ? {
      profileDataAvailable: true,
      emailVerificationAvailable: verificationAvailable(),
      linkedProfessional: linkedProfessionalCount(account.space),
      family: familyState(account),
    } : {}),
  };
  if (eventSync?.kind !== 'delta') return accountState;
  const { brokers: _unchangedCatalog, ...delta } = accountState;
  return delta;
}
