import type { activeAccount } from '../accounts.ts';
import { verificationAvailable } from '../account-verification.ts';
import { familyState } from '../family.ts';
import { own, snapshot } from '../flow.ts';
import { availableAutomaticRoutes } from '../pilot.ts';
import { linkedProfessionalCount } from '../profile-data.ts';
import { production } from './environment.ts';
import { accountSummary } from './session.ts';

export function availableWorkspace(account: ReturnType<typeof activeAccount>) {
  const workspace = production && account ? own(account.space) : null;
  const unavailable = !!(workspace && !workspace.demo && workspace.mode !== 'live');
  return { workspace, unavailable };
}

export function currentState(space: string, account: ReturnType<typeof activeAccount>) {
  const current = snapshot(space);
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
  return account
    ? {
        ...state,
        demo: false,
        setupRequired: !state.profile,
        account: accountSummary(account),
        automaticRoutes: account.emailVerified && !state.profile ? availableAutomaticRoutes() : [],
        ...(account.emailVerified ? {
          profileDataAvailable: true,
          emailVerificationAvailable: verificationAvailable(),
          linkedProfessional: linkedProfessionalCount(account.space),
          family: familyState(account),
        } : {}),
      }
    : state;
}
