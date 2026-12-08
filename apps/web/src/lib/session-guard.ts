/**
 * Session redirect rules shared by the app shell, sign-in pages and site header.
 *
 * SWR keeps the previous `data` when a revalidation fails with 401 or 403. Acting on `data` without checking `error`
 * or clearing the cache on sign-out bounces the browser back and forth between the app and sign-in.
 */

export interface SessionSnapshot {
  user: { verified: boolean };
}

export interface SessionQueryState {
  data?: SessionSnapshot;
  error?: unknown;
  isLoading?: boolean;
  isValidating?: boolean;
}

/** True when the session endpoint refused the request because there is no valid session. */
export function isAuthError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('status' in error)) return false;
  const status = (error as { status: unknown }).status;
  return status === 401 || status === 403;
}

/** True when the session is confirmed signed in and not superseded by an error. */
export function isSignedInSession(state: Pick<SessionQueryState, 'data' | 'error'>): boolean {
  return !state.error && Boolean(state.data?.user.verified);
}

/**
 * Whether sign-in or sign-up should take the visitor straight to their account. Waits for a fresh, error-free
 * answer so cached session data from before sign-out or expiry never bounces the visitor back to the app.
 */
export function shouldRedirectAuthPageToApp(state: SessionQueryState & { active?: boolean }): boolean {
  if (state.active === false) return false;
  if (state.isLoading || state.isValidating) return false;
  return isSignedInSession(state);
}

/**
 * State of the signed-in app frame:
 * - `signed-out`: confirmed unauthenticated (or signing out); redirect to sign-in and keep private UI hidden.
 * - `loading`: waiting for the first or revalidated session answer; render the loading skeleton.
 * - `signed-in`: confirmed session; render the app.
 */
export function appSessionState(
  state: SessionQueryState & { signingOut?: boolean },
): 'loading' | 'signed-in' | 'signed-out' {
  if (state.signingOut) return 'signed-out';
  const authError = isAuthError(state.error);
  if (authError && !state.isValidating) return 'signed-out';
  if (state.isLoading || !state.data || authError) return 'loading';
  return 'signed-in';
}
