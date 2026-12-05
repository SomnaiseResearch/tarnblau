import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const runtime = mkdtempSync(join(tmpdir(), 'coverage-batch-'));
process.env.PRIVACY_DATA = runtime;
const { db, now, transaction } = await import('../services/store.ts');
const { nextCoverageBatch } = await import('../services/coverage-batch.ts');
after(() => {
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

test('Freigabeprüfung holt höchstens 20 Profile je Transaktion und kann einen abgebrochenen Stapel wiederholen', () => {
  const revision = 'm:office';
  const expected = new Set<string>();
  const saveSpace = db.prepare("INSERT INTO spaces(id,demo,created,mode,profile,mandate,paused) VALUES(?,0,?,'live','unused',?,?)");
  const saveScope = db.prepare("INSERT INTO pilot_scopes(space,identity,valid_until,scope) VALUES(?,?,0,'unused')");
  const saveAutomatic = db.prepare('INSERT INTO automatic_scopes(space) VALUES(?)');
  const saveCoverage = db.prepare('INSERT INTO automatic_coverage(space,enabled,checked_policy) VALUES(?,?,?)');
  transaction(() => {
    for (let i = 0; i < 100; i++) {
      const id = 'workspace-' + i;
      const previous = [null, revision, 'a:mail', 'z:office'][i % 4];
      const paused = i % 7 === 0;
      const enabled = i % 11 !== 0;
      const mandate = i % 17 === 0 ? null : Date.now();
      saveSpace.run(id, now(), mandate, +paused);
      saveScope.run(id, id);
      saveAutomatic.run(id);
      saveCoverage.run(id, +enabled, previous);
      if (enabled && !paused && mandate && previous !== revision) expected.add(id);
    }
  });
  assert.throws(() => transaction(() => {
    assert.equal(nextCoverageBatch(revision).more, true);
    throw new Error('Abbruch vor dem Anlegen der Fälle');
  }), /Abbruch/);
  const seen = new Set<string>();
  let more = true;
  while (more) {
    const page = transaction(() => nextCoverageBatch(revision));
    assert.ok(page.profiles.length <= 20);
    for (const { id } of page.profiles) {
      assert.ok(!seen.has(id));
      seen.add(id);
    }
    more = page.more;
  }
  assert.deepEqual(seen, expected);
  assert.deepEqual(transaction(() => nextCoverageBatch(revision)), { more: false, profiles: [] });
});
