import { z } from 'zod';
import type { DeliveryJob, MailDraft, Profile } from './engine-types.ts';
import type { SpaceRow } from './flow-types.ts';
import { createHash, randomBytes } from 'node:crypto';
import { db, digest, log, now, privateIndex, seal, transaction, unseal } from './store.ts';
import { authorizedPersonalRoute, headerEmail } from './personal.ts';

export const gmailSendScope = 'https://www.googleapis.com/auth/gmail.send';
const tokenUrl = 'https://oauth2.googleapis.com/token';
const userInfoUrl = 'https://openidconnect.googleapis.com/v1/userinfo';
const sendUrl = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const randomToken = () => randomBytes(32).toString('base64url');

type Grant = { refresh: string; access: string; expires: number };
type GoogleConfig = NonNullable<ReturnType<typeof googleConfig>>;
const tokenResponse = z.object({
  access_token: z.string().min(1).max(10000),
  refresh_token: z.string().min(1).max(5000).optional(),
  scope: z.string().optional(),
  expires_in: z.unknown().optional(),
});
const googleIdentity = z.object({
  email: z.string(), hd: z.string().optional(), email_verified: z.literal(true), sub: z.string().min(1).max(255),
});

function failure(message: string, status = 400, data: { permanent?: boolean; waitForConnection?: boolean; invalidGrant?: boolean; scopeBlocked?: boolean } = {}) {
  return Object.assign(new Error(message), { status, ...data });
}
function googleConfig() {
  const {
    PRIVACY_GOOGLE_CLIENT_ID: clientId,
    PRIVACY_GOOGLE_CLIENT_SECRET: secret,
    PRIVACY_GOOGLE_REDIRECT: redirect,
  } = process.env;
  if (!clientId || !secret || !redirect) return null;
  try {
    const uri = new URL(redirect);
    const loopback = ['localhost', '127.0.0.1'].includes(uri.hostname);
    if (
      !loopback ||
      uri.protocol !== 'http:' ||
      uri.pathname !== '/api/gmail/callback' ||
      uri.search ||
      uri.hash ||
      uri.username ||
      uri.password ||
      uri.href !== redirect
    )
      return null;
    return { clientId, secret, redirect, host: uri.host };
  } catch {
    return null;
  }
}
export const gmailAvailable = () => !!googleConfig();
export const gmailConnected = (space: string) =>
  !!db.prepare('SELECT 1 FROM gmail_connections WHERE space=? AND grant_data IS NOT NULL').get(space);

const oauthSessionExists = `(o.session_hash=s.session_hash OR EXISTS(
  SELECT 1 FROM account_sessions t JOIN accounts a ON a.id=t.account
  WHERE a.space=s.id AND t.token_hash=o.session_hash AND t.expires>?))`;

export function startGmailConnection(space: Pick<SpaceRow, 'id' | 'profile' | 'session_hash' | 'mode' | 'mandate'>, host: string | undefined, sessionHash = space.session_hash) {
  const config = googleConfig();
  if (!config || config.host !== host)
    throw failure('Öffne das Dashboard unter der für Google eingerichteten lokalen Adresse.', 409);
  if (space.mode !== 'gmail' || !space.mandate || !space.profile || !sessionHash)
    throw failure('Für die Verbindung wird ein aktiver Gmail-Auftrag benötigt.', 409);
  const state = randomToken(),
    browser = randomToken(),
    verifier = randomToken();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirect,
    response_type: 'code',
    scope: ['openid', 'email', gmailSendScope].join(' '),
    access_type: 'offline',
    prompt: 'consent select_account',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    login_hint: unseal<Profile>(space.profile).email,
  }).toString();
  transaction(() => {
    db.prepare('DELETE FROM gmail_oauth WHERE expires<=? OR space=?').run(Date.now(), space.id);
    db.prepare('INSERT INTO gmail_oauth VALUES(?,?,?,?,?,?)').run(
      digest(state),
      space.id,
      digest(browser),
      sessionHash,
      Date.now() + 10 * 60000,
      seal(verifier),
    );
  });
  return { url: url.href, browser };
}

async function googleToken(config: GoogleConfig, params: Record<string, string>) {
  const body = new URLSearchParams({ client_id: config.clientId, client_secret: config.secret, ...params });
  const response = await fetch(tokenUrl, {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
  });
  const raw: unknown = await response.json().catch(() => null);
  const data = tokenResponse.safeParse(raw);
  if (!response.ok || !data.success) {
    throw failure('Google konnte die Versandfreigabe nicht erneuern.', 502, {
      invalidGrant: !!raw && typeof raw === 'object' && 'error' in raw && raw.error === 'invalid_grant',
    });
  }
  return data.data;
}

function takeChallenge(state: string | null, browser: string | undefined) {
  if (!state || !browser || !tokenPattern.test(state) || !tokenPattern.test(browser))
    throw failure('Die Google-Anmeldung ist abgelaufen. Starte die Verbindung erneut.', 403);
  const stateHash = digest(state);
  return transaction(() => {
    const challenge = db
      .prepare(
        `SELECT o.*,s.profile FROM gmail_oauth o JOIN spaces s ON s.id=o.space
      WHERE o.state_hash=? AND o.browser_hash=? AND o.expires>? AND o.verifier<>''
      AND ${oauthSessionExists} AND s.mandate IS NOT NULL AND s.mode='gmail'`,
      )
      .get(stateHash, digest(browser), Date.now(), Date.now());
    if (!challenge || typeof challenge.space !== 'string' || typeof challenge.verifier !== 'string' ||
        typeof challenge.state_hash !== 'string' || typeof challenge.profile !== 'string') throw failure('Die Google-Anmeldung ist abgelaufen. Starte die Verbindung erneut.', 403);
    db.prepare("UPDATE gmail_oauth SET verifier='' WHERE state_hash=?").run(stateHash);
    const { state_hash, space, profile, verifier } = challenge;
    return { state_hash, space, profile, verifier };
  });
}

export async function finishGmailConnection(query: URLSearchParams, browser: string | undefined, host: string | undefined) {
  const config = googleConfig();
  if (!config || config.host !== host)
    throw failure('Die lokale Google-Weiterleitung stimmt nicht überein.', 403);
  const challenge = takeChallenge(query.get('state'), browser);
  try {
    if (query.has('error')) throw failure('Die Gmail-Freigabe wurde nicht erteilt.', 403);
    const code = query.get('code');
    if (!code || code.length > 2048) throw failure('Der Bestätigungscode fehlt.', 403);
    const token = await googleToken(config, {
      code,
      code_verifier: unseal<string>(challenge.verifier),
      redirect_uri: config.redirect,
      grant_type: 'authorization_code',
    });
    if (
      typeof token.refresh_token !== 'string' ||
      token.refresh_token.length < 1 ||
      token.refresh_token.length > 5000 ||
      !String(token.scope).split(/\s+/).includes(gmailSendScope)
    )
      throw failure('Google hat keine dauerhafte Sendefreigabe erteilt.', 403);
    const response = await fetch(userInfoUrl, {
      headers: { Authorization: 'Bearer ' + token.access_token },
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
    if (!response.ok) throw failure('Die E-Mail-Adresse ließ sich bei Google nicht prüfen.', 502);
    const identityResponse = googleIdentity.safeParse(await response.json());
    if (!identityResponse.success) throw failure('Google hat keine bestätigte Identität für dieses Postfach zurückgegeben.', 403);
    const info = identityResponse.data;
    const email = info.email.toLowerCase();
    const domain = email.split('@').at(-1);
    const authoritative =
      domain === 'gmail.com' || (typeof info.hd === 'string' && info.hd.toLowerCase() === domain);
    if (
      !headerEmail.test(email) ||
      email !== unseal<Profile>(challenge.profile).email || !authoritative
    )
      throw failure(
        'Das Google-Konto muss zu der im Schutzprofil angegebenen und von Google bestätigten Adresse gehören.',
        403,
      );
    const identity = privateIndex('google subject v1', info.sub);
    const expires = Number(token.expires_in);
    const grant = {
      refresh: token.refresh_token,
      access: token.access_token,
      expires: Date.now() + (Number.isFinite(expires) ? expires : 300) * 1000,
    };
    transaction(() => {
      const current = db
        .prepare(
          `SELECT 1 FROM gmail_oauth o JOIN spaces s ON s.id=o.space WHERE o.state_hash=?
        AND ${oauthSessionExists} AND s.mandate IS NOT NULL AND o.expires>?`,
        )
        .get(challenge.state_hash, Date.now(), Date.now());
      if (!current) throw failure('Die Google-Anmeldung ist abgelaufen.', 403);
      const existing = db.prepare('SELECT space FROM gmail_connections WHERE identity=?').get(identity);
      const previous = db
        .prepare('SELECT identity FROM gmail_connections WHERE space=?')
        .get(challenge.space);
      if ((existing && existing.space !== challenge.space) || (previous && previous.identity !== identity))
        throw failure('Dieses Konto lässt sich nicht mit diesem Schutzprofil verknüpfen.', 409);
      db.prepare(
        `INSERT INTO gmail_connections(space,identity,grant_data) VALUES(?,?,?)
        ON CONFLICT(space) DO UPDATE SET grant_data=excluded.grant_data`,
      ).run(challenge.space, identity, seal(grant));
      log(
        challenge.space,
        null,
        'profile',
        'Eigenes Gmail-Postfach für die beauftragten Empfänger verbunden.',
      );
    });
  } finally {
    db.prepare('DELETE FROM gmail_oauth WHERE state_hash=?').run(challenge.state_hash);
  }
}

export function forgetGmailInTransaction(space: string) {
  db.prepare('DELETE FROM gmail_oauth WHERE space=?').run(space);
  const previous = db
    .prepare('SELECT grant_data FROM gmail_connections WHERE space=?')
    .get(space)?.grant_data;
  db.prepare('UPDATE gmail_connections SET grant_data=NULL WHERE space=?').run(space);
  return typeof previous === 'string' ? unseal<Grant>(previous).refresh : null;
}

export async function disconnectGmail(space: string) {
  const refresh = transaction(() => {
    const token = forgetGmailInTransaction(space);
    if (token) log(space, null, 'profile', 'Lokale Gmail-Verbindung getrennt.');
    return token;
  });
  if (!refresh) return { revoked: true };
  try {
    const response = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refresh }),
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    return { revoked: response.ok };
  } catch {
    return { revoked: false };
  }
}

async function getAccess(space: string, config: GoogleConfig) {
  const current = db.prepare('SELECT grant_data FROM gmail_connections WHERE space=?').get(space)?.grant_data;
  if (typeof current !== 'string') throw failure('Gmail-Verbindung fehlt.', 409, { waitForConnection: true });
  const grant = unseal<Grant>(current);
  if (grant.expires > Date.now() + 60000) return { version: current, access: grant.access };
  let token;
  try {
    token = await googleToken(config, { refresh_token: grant.refresh, grant_type: 'refresh_token' });
  } catch (error) {
    if (!(error instanceof Error && 'invalidGrant' in error && error.invalidGrant === true)) throw error;
    const change = db
      .prepare('UPDATE gmail_connections SET grant_data=NULL WHERE space=? AND grant_data=?')
      .run(space, current);
    if (change.changes)
      log(
        space,
        null,
        'profile',
        'Google hat die Sendefreigabe beendet. Das Postfach kann erneut verbunden werden.',
      );
    throw failure('Gmail erneut verbinden.', 409, { waitForConnection: true });
  }
  const access = token.access_token;
  const seconds = Number(token.expires_in);
  const version = seal({
    access,
    refresh: token.refresh_token || grant.refresh,
    expires: Date.now() + (Number.isFinite(seconds) ? seconds : 300) * 1000,
  });
  if (
    !db
      .prepare('UPDATE gmail_connections SET grant_data=? WHERE space=? AND grant_data=?')
      .run(version, space, current).changes
  )
    throw failure('Gmail-Verbindung wurde zwischenzeitlich geändert.', 409, { waitForConnection: true });
  return { version, access };
}
function encodeMessage(message: MailDraft, from: string, jobId: string) {
  if (!headerEmail.test(from) || !headerEmail.test(message.to))
    throw failure('Ungültiger Absender oder Empfänger.', 400, { permanent: true });
  const subject = '=?UTF-8?B?' + Buffer.from(message.subject).toString('base64') + '?=';
  // Keep the RFC 2047 encoded words below 75 characters without cutting a UTF-8 character.
  const chunks = [];
  let chunk = '';
  for (const char of message.subject) {
    if (Buffer.byteLength(chunk + char) > 42) {
      chunks.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  if (chunk) chunks.push(chunk);
  const encodedSubject =
    chunks.length > 1
      ? chunks.map((value) => '=?UTF-8?B?' + Buffer.from(value).toString('base64') + '?=').join('\r\n ')
      : subject;
  const content = Buffer.from(message.text)
    .toString('base64')
    .match(/.{1,76}/g)?.join('\r\n') ?? '';
  return Buffer.from(
    [
      'From: ' + from,
      'To: ' + message.to,
      'Subject: ' + encodedSubject,
      'Date: ' + new Date().toUTCString(),
      'Message-ID: <' + jobId + '@' + from.split('@')[1] + '>',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      '' + content,
      '',
    ].join('\r\n'),
  ).toString('base64url');
}

export async function sendWithGmail(job: Pick<DeliveryJob, 'id' | 'space' | 'kind' | 'lease'>, message: MailDraft) {
  const config = googleConfig();
  if (!config) throw failure('Gmail-Versand ist nicht eingerichtet.', 409, { waitForConnection: true });
  if (db.prepare('SELECT 1 FROM gmail_send_attempts WHERE job=?').get(job.id))
    throw failure('Der frühere Gmail-Versand ist ungeklärt.', 409, { permanent: true });
  const { version, access } = await getAccess(job.space, config);
  const raw = transaction(() => {
    const current = db
      .prepare(
        `SELECT s.profile,c.broker,c.status,c.due FROM jobs j JOIN cases c ON c.id=j.case_id
      JOIN spaces s ON s.id=c.space JOIN gmail_connections g ON g.space=s.id
      WHERE j.id=? AND j.lease=? AND j.stage='leased' AND s.mandate IS NOT NULL AND s.paused=0 AND g.grant_data=?`,
      )
      .get(job.id, job.lease, version) as { profile: string; broker: string; status: string; due: string | null } | undefined;
    if (
      !current ||
      (job.kind === 'initial'
        ? current.status !== 'queued'
        : !['sent', 'received'].includes(current.status) ||
          (current.due && Date.parse(current.due) > Date.now()))
    )
      throw failure('Der Auftrag oder die Verbindung hat sich geändert.', 409, { waitForConnection: true });
    const profile = unseal<Profile>(current.profile);
    const authorized = authorizedPersonalRoute(job.space, profile, current.broker);
    if (!authorized || authorized.broker.email !== message.to)
      throw failure('Der beauftragte Empfänger muss erneut geprüft werden.', 409, {
        permanent: true,
        scopeBlocked: true,
      });
    const raw = encodeMessage(message, profile.email, job.id);
    if (!db.prepare('INSERT OR IGNORE INTO gmail_send_attempts VALUES(?,?)').run(job.id, now()).changes)
      throw failure('Der frühere Gmail-Versand ist ungeklärt.', 409, { permanent: true });
    return raw;
  });
  try {
    const response = await fetch(sendUrl, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (!response.ok) throw failure('Der Gmail-Versand wurde nicht bestätigt.', 502);
    const receipt = z.object({ id: z.string().min(1).max(200) }).safeParse(await response.json());
    if (!receipt.success)
      throw failure('Gmail hat keinen Zustellbeleg geliefert.', 502);
    return receipt.data;
  } catch (error) {
    throw Object.assign(error instanceof Error ? error : new Error('Der Gmail-Versand wurde nicht bestätigt.'), { permanent: true });
  }
}
