import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../services/broker-inbox.ts', import.meta.url));
const textSha256 = 'a'.repeat(64);
const htmlSha256 = 'b'.repeat(64);
const subjectSha256 = 'c'.repeat(64);
const stub = `
  export async function inspectBrokerReply(id, key) {
    if (key !== 'test-inbound-key') throw new Error('Falscher Schlüssel: ' + key);
    if (id === 'unavailable') throw new Error('Vertraulicher Providerfehler: ' + key);
    if (id !== 'open-reply') throw new Error('Unerwartete Antwort-ID: ' + id);
    return {
      broker: 'apollo',
      exact: { textSha256: null, htmlSha256: '${htmlSha256}', subjectSha256: '${subjectSha256}', text: 'Private Antwort' },
      referenced: { textSha256: '${textSha256}', htmlSha256: null, referenceMode: 'case-v1', address: 'privat@example.invalid' },
      providerLink: 'https://downloads.example.invalid/confidential'
    };
  }
`;

const hook = `
  import { registerHooks } from 'node:module';
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === './broker-replies.ts')
        return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true };
      return next(specifier, context);
    }
  });
`;

function inspect(input: string) {
  return spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(hook), cli, '--fingerprint'], {
    input,
    encoding: 'utf8',
    timeout: 5000,
    env: { PRIVACY_RESEND_INBOUND_KEY: 'test-inbound-key' },
  });
}

test('Fingerabdruck-CLI gibt nur Broker-ID und erlaubte Regel-Felder aus', () => {
  const result = inspect('{"id":"open-reply"}');
  assert.ifError(result.error);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), {
    broker: 'apollo',
    exact: { textSha256: null, htmlSha256, subjectSha256 },
    referenced: { textSha256, htmlSha256: null, referenceMode: 'case-v1' },
  });
});

test('Fingerabdruck-CLI hält Eingabe und Providerfehler aus der Fehlerausgabe', () => {
  for (const input of ['{"id":"unavailable"}', '{"id":{"geheim":true}}', 'x'.repeat(1025), '{vertraulich']) {
    const result = inspect(input);
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, 'Antwort-Fingerabdruck nicht verfügbar.\n');
  }
});
