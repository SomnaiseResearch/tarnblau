import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isRecord } from '../services/validation.ts';
import type { Profile } from '../services/engine-types.ts';
import { required, sqlNumber, sqlText } from './helpers/sql.ts';

const runtime = mkdtempSync(join(tmpdir(), 'privacy-drp-'));
process.env.PRIVACY_MANDATE_AGENT = 'Fiktiver Datenschutzdienst GmbH';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const base = 'https://partner.example.invalid/drp';
const verifyOrigin = 'https://verify.example.invalid';
const returnUrl = 'https://service.example.invalid/profile';
const agent = 'TEST_AGENT';
const business = 'TEST_BUSINESS';
const token = 'isolated-pairwise-token';
const partner = {
  business,
  base,
  action: 'deletion',
  regime: 'voluntary',
  countries: ['DE'],
  fields: ['email'],
  verificationOrigins: [verifyOrigin],
};
process.env.PRIVACY_DATA = runtime;
const { db, nextMonth, runtime: storeRuntime, seal, unseal } = await import('../services/store.ts');
assert.equal(storeRuntime, runtime, 'Die DRP-Tests müssen ihren eigenen Datenpfad geöffnet haben.');
const { identifierKeys } = await import('../services/identifiers.ts');
const { session, createProfile, caseDetail, scheduleCycles, snapshot, withdraw } = await import(
  '../services/flow.ts'
);
const { makePilotInvite, previewPilotInvite } = await import('../services/pilot.ts');
const { processDrp } = await import('../services/drp.ts');
const { tick } = await import('../services/worker.ts');
const originalFetch = globalThis.fetch;
const profile = {
  name: 'Fiktives Testprofil',
  email: 'drp-test@example.invalid',
  country: 'DE',
  address: 'Fiktive Anschrift, die lokal bleibt',
  mode: 'live',
  consent: true,
  intervalMonths: 2,
  brokers: ['apollo'],
};

beforeEach(() => {
  db.exec(
    'DELETE FROM spaces; DELETE FROM pilot_invites; DELETE FROM drp_tokens; DELETE FROM drp_pair_leases',
  );
  delete process.env.RESEND_API_KEY;
  delete process.env.PRIVACY_OFFICE_ENABLED;
  Object.assign(process.env, {
    PRIVACY_DRP_AGENT_ID: agent,
    PRIVACY_DRP_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    PRIVACY_DRP_PARTNERS: JSON.stringify({ apollo: partner }),
    PRIVACY_DRP_RETURN_URL: returnUrl,
  });
  globalThis.fetch = async () => assert.fail('Ein echter Anbieter darf im Test nie kontaktiert werden.');
});
after(() => {
  globalThis.fetch = originalFetch;
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

function approve(input: Partial<typeof profile> = {}) {
  const data = { ...profile, ...input };
  const { token: code } = makePilotInvite({
    ...data,
    validUntil: new Date(Date.now() + 210 * 86400000).toISOString(),
    drp: data.brokers,
  });
  return { ...data, pilotCode: code };
}
async function enrolled(data = approve()) {
  const { id } = required(session(undefined).space);
  await createProfile(id, {
    ...data,
    signature: { name: data.name, version: 2, agent: process.env.PRIVACY_MANDATE_AGENT },
  });
  return { id, caseId: snapshot(id).cases[0].id };
}
type Workspace = Awaited<ReturnType<typeof enrolled>>;
const ownCase = (workspace: Workspace) => required(snapshot(workspace.id).cases[0]);
const requests = ({ caseId }: Workspace) =>
  db.prepare('SELECT * FROM drp_requests WHERE case_id=? ORDER BY rowid').all(caseId);
const pending = (workspace: Workspace) => required(requests(workspace).at(-1));
const targetOf = (workspace: Workspace) =>
  db.prepare('SELECT identifier_key FROM drp_request_targets WHERE request_id=?').get(sqlText(pending(workspace), 'id'));
const detailOf = ({ id, caseId }: Workspace) => caseDetail(id, caseId);
async function advance(workspace: Workspace) {
  assert.equal(await processDrp(Math.max(Date.now(), sqlNumber(pending(workspace), 'next_at'))), true);
}

type RemoteRequest = { agent_request_id: string; request_id: string; status: 'open' };
type PartnerFixture = {
  register?: () => void | Promise<void>;
  submit?: (result: RemoteRequest) => Response | Promise<Response>;
  poll?: (result: RemoteRequest) => Response | Promise<Response>;
  remove?: (result: RemoteRequest) => Response | Promise<Response>;
};
type PartnerCall = { method: string | undefined; path: string; claim: Record<string, unknown> | null };

function partnerServer(handlers: PartnerFixture = {}) {
  const calls: PartnerCall[] = [];
  const remote = new Map<string, RemoteRequest>();
  globalThis.fetch = async (url, options) => {
    assert.ok(options);
    assert.equal(options.redirect, 'error');
    assert.ok(typeof url === 'string' && url.startsWith(base + '/v1/'));
    const path = url.slice(base.length);
    const { method, body } = options;
    const headers = new Headers(options.headers);
    let claim: Record<string, unknown> | null = null;
    if (method !== 'GET') {
      assert.equal(headers.get('content-type'), 'text/plain');
      if (typeof body !== 'string') assert.fail('Expected a signed DRP payload');
      const decoded = Buffer.from(body, 'base64');
      assert.ok(verify(null, decoded.subarray(64), publicKey, decoded.subarray(0, 64)));
      const payload: unknown = JSON.parse(decoded.subarray(64).toString('utf8'));
      assert.ok(isRecord(payload));
      claim = payload;
    }
    calls.push({ method, path, claim });
    if (path === '/v1/agent/' + agent) {
      assert.equal(method, 'POST');
      assert.equal(headers.has('authorization'), false);
      await handlers.register?.();
      return Response.json({ 'agent-id': agent, token });
    }
    assert.equal(headers.get('authorization'), 'Bearer ' + token);
    if (path === '/v1/data-rights-request') {
      assert.equal(method, 'POST');
      const requestId = required(claim)['agent-request-id'];
      if (typeof requestId !== 'string') assert.fail('Expected an agent request identifier');
      const result: RemoteRequest = {
        agent_request_id: requestId,
        request_id: 'PIP_' + (remote.size + 1),
        status: 'open',
      };
      remote.set(result.request_id, result);
      return handlers.submit ? handlers.submit(result) : Response.json(result);
    }
    const result = required(remote.get(required(path.split('/').at(-1))));
    if (method === 'DELETE') {
      assert.deepEqual(Object.keys(required(claim)), ['reason']);
      return handlers.remove ? handlers.remove(result) : Response.json({ ...result, status: 'revoked' });
    }
    assert.equal(method, 'GET');
    return handlers.poll ? handlers.poll(result) : Response.json(result);
  };
  return calls;
}

const receivedAt = '2026-12-05T07:15:00Z';

test('Registrierter Dienst sendet datensparsam und eröffnet erst nach Abschluss die nächste Runde', async () => {
  const data = approve();
  assert.deepEqual(previewPilotInvite(data.pilotCode).drpBrokers, ['apollo']);
  const workspace = await enrolled(data);
  const calls = partnerServer({
    poll: (result) => Response.json({ ...result, status: 'in_progress', received_at: receivedAt }),
  });
  assert.equal(await tick(), false);
  assert.equal(ownCase(workspace).status, 'queued');
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'sent');
  const first = pending(workspace);
  assert.equal(first.remote_id, 'PIP_1');
  assert.equal(sqlText(targetOf(workspace), 'identifier_key'), identifierKeys({ email: profile.email })[0]);
  assert.deepEqual(detailOf(workspace).identifierCoverage, [
    { field: 'email', value: profile.email, result: null, requestOpen: true, history: [] },
  ]);
  assert.deepEqual(detailOf(workspace).evidenceEvents, []);
  const pairing = required(calls[0].claim);
  const claim = required(calls[1].claim);
  assert.equal(pairing['agent-id'], agent);
  assert.equal(pairing['business-id'], business);
  assert.equal(pairing['drp.version'], '1.0');
  assert.equal(claim['agent-request-id'], first.id);
  assert.equal(claim.email, profile.email);
  assert.equal(claim.email_verified, true);
  assert.equal(claim.exercise, 'deletion');
  const expiresAt = claim['expires-at'], issuedAt = claim['issued-at'];
  assert.ok(typeof expiresAt === 'string' && typeof issuedAt === 'string');
  assert.ok(Date.parse(expiresAt) - Date.parse(issuedAt) < 10 * 60000);
  assert.deepEqual(
    Object.keys(claim)
      .filter((k) => !(k in pairing))
      .sort(),
    ['agent-request-id', 'email', 'email_verified', 'exercise'],
  );
  const sealedToken = sqlText(db.prepare('SELECT credential FROM drp_tokens').get(), 'credential');
  assert.notEqual(sealedToken, token);
  assert.equal(unseal(sealedToken), token);
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'received');
  assert.equal(ownCase(workspace).due, nextMonth(receivedAt));
  const due = required(snapshot(workspace.id).nextRun);
  scheduleCycles(due);
  assert.equal(requests(workspace).length, 1);
  assert.equal(ownCase(workspace).id, workspace.caseId);

  // A new server response closes this request without creating an e-mail job.
  const original = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    const payload: unknown = await (await original(...args)).json();
    assert.ok(isRecord(payload));
    return Response.json({ ...payload, status: 'fulfilled' });
  };
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'confirmed');
  assert.equal(ownCase(workspace).due, null);
  const { identifierCoverage, evidenceEvents } = detailOf(workspace);
  const fulfilled = required(evidenceEvents[0]);
  assert.equal(fulfilled.caseId, workspace.caseId);
  assert.equal(fulfilled.kind, 'confirmed');
  assert.deepEqual(identifierCoverage, [
    { field: 'email', value: profile.email, result: 'confirmed', requestOpen: false,
      history: [{ status: 'confirmed', at: fulfilled.at, eventId: fulfilled.id }] },
  ]);
  assert.ok(!fulfilled.detail.includes(profile.email));
  scheduleCycles(required(snapshot(workspace.id).nextRun));
  assert.equal(ownCase(workspace).status, 'queued');
  assert.notEqual(pending(workspace).id, first.id);
  assert.equal(caseDetail(workspace.id, workspace.caseId).preparation, null);
  globalThis.fetch = original;
  await advance(workspace);
  assert.deepEqual(detailOf(workspace).identifierCoverage, [{ ...identifierCoverage[0], requestOpen: true }]);
  assert.equal(calls.filter(({ path }) => path.startsWith('/v1/agent/')).length, 1);
  assert.equal(
    calls.filter(({ method, path }) => method === 'POST' && path.endsWith('data-rights-request')).length,
    2,
  );
  globalThis.fetch = async (...args) => {
    const payload: unknown = await (await original(...args)).json();
    assert.ok(isRecord(payload));
    return Response.json({ ...payload, status: 'denied', reason: 'no_match' });
  };
  await advance(workspace);
  const latest = detailOf(workspace);
  assert.deepEqual(latest.identifierCoverage.flatMap(({ history }) => history.map(({ status }) => status)), ['no_match', 'confirmed']);
  assert.deepEqual(latest.evidenceEvents.map(({ kind }) => kind), ['no_match', 'confirmed']);
  assert.equal(await processDrp(sqlNumber(pending(workspace), 'next_at')), false);
  assert.deepEqual(detailOf(workspace).evidenceEvents, latest.evidenceEvents);
});

test('Partnerbeleg bleibt an die gesendete Hauptadresse gebunden, auch bei einem Formularanbieter', async () => {
  process.env.PRIVACY_DRP_PARTNERS = JSON.stringify({ quadress: partner });
  const workspace = await enrolled(approve({ brokers: ['quadress'] }));
  const newEmail = 'new-primary@example.invalid';
  const stored = unseal<Profile>(sqlText(db.prepare('SELECT profile FROM spaces WHERE id=?').get(workspace.id), 'profile'));
  const replaceProfile = (email: string) => {
    db.prepare('UPDATE spaces SET profile=? WHERE id=?').run(seal({
      ...stored, email, workEmail: true, address: 'Später erfasster synthetischer Testweg',
    }), workspace.id);
  };
  const calls = partnerServer({
    submit: (result) => {
      replaceProfile(newEmail);
      return Response.json(result);
    },
    poll: (result) => Response.json({ ...result, status: 'fulfilled' }),
  });
  await advance(workspace);
  assert.equal(required(calls[1].claim).email, profile.email);
  assert.notEqual(sqlText(targetOf(workspace), 'identifier_key'), newEmail);
  assert.equal(sqlText(targetOf(workspace), 'identifier_key'), identifierKeys({ email: profile.email })[0]);
  assert.deepEqual(detailOf(workspace).identifierCoverage, []);
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'confirmed');
  assert.deepEqual(detailOf(workspace).identifierCoverage, []);
  assert.deepEqual(detailOf(workspace).evidenceEvents, []);
  replaceProfile(profile.email);
  const detail = detailOf(workspace);
  const event = required(detail.evidenceEvents[0]);
  assert.deepEqual(detail.identifierCoverage, [
    { field: 'email', value: profile.email, result: 'confirmed', requestOpen: false,
      history: [{ status: 'confirmed', at: event.at, eventId: event.id }] },
  ]);
});

test('Altanfragen ohne festgehaltenes Ziel und unklare Endzustände erhalten keinen nachträglichen Kennungsbeleg', async () => {
  const legacy = await enrolled();
  partnerServer({ poll: (result) => Response.json({ ...result, status: 'fulfilled' }) });
  await advance(legacy);
  db.prepare('DELETE FROM drp_request_targets WHERE request_id=?').run(sqlText(pending(legacy), 'id'));
  await advance(legacy);
  assert.equal(ownCase(legacy).status, 'confirmed');
  assert.deepEqual(detailOf(legacy).identifierCoverage, []);
  assert.deepEqual(detailOf(legacy).evidenceEvents, []);

  const unclear = await enrolled(approve({ email: 'expired@example.invalid' }));
  partnerServer({ poll: (result) => Response.json({ ...result, status: 'expired' }) });
  await advance(unclear);
  await advance(unclear);
  assert.equal(ownCase(unclear).status, 'review');
  assert.deepEqual(detailOf(unclear).evidenceEvents, []);
  assert.deepEqual(detailOf(unclear).identifierCoverage.map(({ result, requestOpen, history }) => [result, requestOpen, history]),
    [[null, false, []]]);
});

test('Persönliche Partnerprüfung bleibt beim Dienst, während Statusprüfungen automatisch weiterlaufen', async () => {
  let link = 'https://unrelated.example.invalid/verify';
  let expires = new Date(Date.now() + 86400000).toISOString();
  let changeStatus: { agent_request_id?: string; status: 'fulfilled' } | null = null;
  const workspace = await enrolled();
  const outsider = required(session(undefined).space).id;
  partnerServer({
    poll: (result) =>
      Response.json({
        ...result,
        status: 'in_progress',
        reason: 'need_user_verification',
        user_verification_url: link,
        expires_at: expires,
        ...changeStatus,
      }),
  });
  await advance(workspace);
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'review');
  assert.equal(pending(workspace).verification, null);

  link = verifyOrigin + '/verify?token=synthetic-secret';
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'review');
  assert.equal(pending(workspace).verification, null);
  assert.doesNotMatch(
    JSON.stringify(caseDetail(workspace.id, workspace.caseId)),
    /synthetic-secret|verificationUrl/,
  );
  assert.doesNotMatch(JSON.stringify(snapshot(workspace.id)), /synthetic-secret|officeWaiting/);
  assert.throws(() => caseDetail(outsider, workspace.caseId), { status: 404 });

  changeStatus = { agent_request_id: 'another-agent-request', status: 'fulfilled' };
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'review');
  assert.equal(pending(workspace).failures, 1);
  assert.deepEqual(detailOf(workspace).evidenceEvents, []);
  changeStatus = null;
  expires = new Date(Date.now() - 60000).toISOString();
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'review');
  assert.equal(pending(workspace).verification, null);
  changeStatus = { status: 'fulfilled' };
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'confirmed');
});

test('Parallele Worker verwenden eine Registrierung und reservieren jeden Antrag genau einmal', async () => {
  const one = await enrolled();
  const two = await enrolled(approve({ email: 'second@example.invalid' }));
  const { promise: waiting, resolve: connected } = Promise.withResolvers<void>();
  const calls = partnerServer({ register: () => waiting });
  const first = processDrp();
  assert.equal(await processDrp(), true);
  assert.equal(await processDrp(), false);
  assert.equal(calls.length, 1);
  connected();
  await first;
  assert.equal(await processDrp(Date.now() + 4000), true);
  assert.equal(ownCase(one).status, 'sent');
  assert.equal(ownCase(two).status, 'sent');
  assert.deepEqual(
    calls.map(({ method, path }) => [method, path]),
    [
      ['POST', '/v1/agent/' + agent],
      ['POST', '/v1/data-rights-request'],
      ['POST', '/v1/data-rights-request'],
    ],
  );
});

test('Unklare Einreichung und abgelaufene Versandreservierung erzeugen keinen zweiten Antrag', async () => {
  const workspace = await enrolled();
  const interrupted = await enrolled(approve({ email: 'interrupted@example.invalid' }));
  db.prepare("UPDATE drp_requests SET stage='sending',lease_until=0 WHERE case_id=?").run(interrupted.caseId);
  const calls = partnerServer({
    submit: () => {
      throw new Error('Partner hat den Empfang möglicherweise gespeichert.');
    },
  });
  assert.equal(await processDrp(), true);
  assert.equal(await processDrp(), true);
  assert.equal(await processDrp(Date.now() + 86400000), false);
  assert.equal(calls.length, 2);
  assert.equal(ownCase(workspace).status, 'review');
  assert.equal(ownCase(interrupted).status, 'review');
  assert.equal(targetOf(workspace), undefined);
  assert.equal(targetOf(interrupted), undefined);
  const rows = execFileSync(
    process.execPath,
    [fileURLToPath(new URL('../services/worklist.ts', import.meta.url))],
    { encoding: 'utf8', env: { ...process.env, PRIVACY_DATA: runtime } },
  );
  assert.ok(rows.includes(sqlText(pending(workspace), 'id')), rows);
  assert.ok(rows.includes(sqlText(pending(interrupted), 'id')), rows);
  assert.ok(!rows.includes(profile.email));
});

test('Widerruf während der Einreichung holt den Partnerbeleg nach und sendet keine neue Runde', async () => {
  const workspace = await enrolled();
  let revoked = false;
  const { promise: acceptance, resolve: accept } = Promise.withResolvers<void>();
  const { promise: submission, resolve: submitted } = Promise.withResolvers<void>();
  const calls = partnerServer({
    submit: async (result) => {
      submitted();
      await acceptance;
      return Response.json(result);
    },
    remove: () => {
      revoked = true;
      throw new Error('Antwort auf Rücknahme ging verloren.');
    },
    poll: (result) => Response.json({ ...result, status: revoked ? 'revoked' : 'open' }),
  });
  const attempt = processDrp();
  await submission;
  withdraw(workspace.id);
  accept();
  await attempt;
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'remote_revoked');
  assert.deepEqual(
    calls.map((r) => r.method),
    ['POST', 'POST', 'DELETE', 'GET'],
  );
  scheduleCycles(new Date(Date.now() + 100 * 86400000).toISOString());
  assert.equal(await processDrp(Date.now() + 100 * 86400000), false);
  assert.equal(requests(workspace).length, 1);
});

test('Widerruf erreicht einen Partnerfall auch nach mehreren ausgefallenen Statusabfragen', async () => {
  const workspace = await enrolled();
  const calls = partnerServer({
    poll: () => new Response(null, { status: 503 }),
  });
  await advance(workspace);
  for (let failure = 0; failure < 6; failure++) await advance(workspace);
  assert.equal(ownCase(workspace).status, 'review');
  assert.equal(pending(workspace).stage, 'review');
  assert.equal(pending(workspace).remote_id, 'PIP_1');
  withdraw(workspace.id);
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'remote_revoked');
  assert.equal(required(calls.at(-1)).method, 'DELETE');
  assert.equal(pending(workspace).stage, 'terminal');
});

test('Eine zwischenzeitlich abgelaufene Freigabe übermittelt keine Identität', async () => {
  const workspace = await enrolled();
  const { promise: waiting, resolve: connected } = Promise.withResolvers<void>();
  const calls = partnerServer({ register: () => waiting });
  const processing = processDrp();
  assert.equal(calls.length, 1);
  db.prepare('UPDATE pilot_scopes SET valid_until=? WHERE space=?').run(Date.now() - 1, workspace.id);
  connected();
  assert.equal(await processing, true);
  assert.equal(calls.length, 1);
  assert.equal(ownCase(workspace).status, 'review');
});

test('Geänderter Partner-Endpunkt sperrt den Auftrag und Kalifornien verwendet den passenden Rechtsraum', async () => {
  const workspace = await enrolled();
  process.env.PRIVACY_DRP_PARTNERS = JSON.stringify({
    apollo: { ...partner, base: 'https://changed.example.invalid' },
  });
  const calls = partnerServer();
  await advance(workspace);
  assert.equal(ownCase(workspace).status, 'review');
  assert.equal(calls.length, 0);
  process.env.PRIVACY_DRP_PARTNERS = JSON.stringify({
    apollo: { ...partner, countries: ['US-CA'], regime: 'ccpa' },
  });
  assert.throws(() => approve({ email: 'wrong-region@example.invalid', country: 'DE' }), /Wohnsitz/);
  const california = await enrolled(approve({ email: 'california@example.invalid', country: 'US-CA' }));
  await advance(california);
  assert.equal(ownCase(california).status, 'sent');
  assert.equal(required(calls[1].claim).regime, 'ccpa');
});
