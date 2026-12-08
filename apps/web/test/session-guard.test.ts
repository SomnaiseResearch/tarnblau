import { describe, expect, it } from 'vitest';
import {
  appSessionState,
  isAuthError,
  isSignedInSession,
  shouldRedirectAuthPageToApp,
} from '../src/lib/session-guard.ts';

const verified = { user: { verified: true } };
const unverified = { user: { verified: false } };
const unauthorized = { status: 401 };
const forbidden = { status: 403 };
const serverError = { status: 500 };

describe('session guard', () => {
  it('recognises 401 and 403 as authentication errors and ignores other errors', () => {
    expect(isAuthError(unauthorized)).toBe(true);
    expect(isAuthError(forbidden)).toBe(true);
    expect(isAuthError(serverError)).toBe(false);
    expect(isAuthError(new Error('network'))).toBe(false);
    expect(isAuthError(null)).toBe(false);
  });

  it('never treats stale data paired with an error as signed in', () => {
    expect(isSignedInSession({ data: verified })).toBe(true);
    expect(isSignedInSession({ data: unverified })).toBe(false);
    expect(isSignedInSession({ data: verified, error: unauthorized })).toBe(false);
    expect(isSignedInSession({ error: unauthorized })).toBe(false);
  });

  it('prevents sign-in and sign-up from bouncing back to the app on stale or validating cache state', () => {
    // Stale verified session left over in SWR cache after logout or expiry while revalidating or after 401.
    expect(shouldRedirectAuthPageToApp({ data: verified, isLoading: false, isValidating: true })).toBe(false);
    expect(
      shouldRedirectAuthPageToApp({ data: verified, error: unauthorized, isLoading: false, isValidating: false }),
    ).toBe(false);
    expect(shouldRedirectAuthPageToApp({ data: undefined, isLoading: true, isValidating: true })).toBe(false);
    // Suppressed during an explicit login/signup handoff so it does not race with /app/onboarding.
    expect(shouldRedirectAuthPageToApp({ data: verified, isLoading: false, isValidating: false, active: false })).toBe(
      false,
    );
    // Fresh verified session with no error redirects cleanly to the account.
    expect(shouldRedirectAuthPageToApp({ data: verified, isLoading: false, isValidating: false })).toBe(true);
  });

  it('computes the app shell state safely across loading, sign-out, expiry and transient errors', () => {
    expect(appSessionState({ isLoading: true, isValidating: true })).toBe('loading');
    expect(appSessionState({ data: verified, isLoading: false, isValidating: false })).toBe('signed-in');
    // While signing out, immediately hide private UI and treat as signed out.
    expect(appSessionState({ data: verified, isLoading: false, isValidating: false, signingOut: true })).toBe(
      'signed-out',
    );
    // While revalidating after a prior 401 (e.g. right after sign-in), wait instead of redirecting.
    expect(appSessionState({ data: verified, error: unauthorized, isLoading: false, isValidating: true })).toBe(
      'loading',
    );
    // Once revalidation finishes with 401, treat as signed out even if SWR retained stale data.
    expect(appSessionState({ data: verified, error: unauthorized, isLoading: false, isValidating: false })).toBe(
      'signed-out',
    );
    // A transient 500 does not sign out an already loaded session.
    expect(appSessionState({ data: verified, error: serverError, isLoading: false, isValidating: false })).toBe(
      'signed-in',
    );
  });
});
