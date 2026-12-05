import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('../services/scheduler.ts', import.meta.url));

test('Kalenderprozess holt mehrere Stapel zügig und genau einmal nach', { timeout: 12000 }, async () => {
  const runtime = mkdtempSync(join(tmpdir(), 'privacy-scheduler-'));
  process.env.PRIVACY_DATA = runtime;
  const { db, now, seal, transaction } = await import('../services/store.ts');
  const yesterday = new Date(Date.now() - 86400000).toISOString();
  const profile = seal({ country: 'DE', name: 'Fiktives Testprofil', email: 'preview@example.invalid' });
  const active = 63;
  let scheduler;
  let diagnostics = '';
  try {
    transaction(() => {
      const addSpace = db.prepare(`INSERT INTO spaces
        (id,demo,profile,mandate,paused,mode,created,next_run) VALUES(?,0,?,1,?,'test',?,?)`);
      const addCase = db.prepare(`INSERT INTO cases(id,space,broker,status,created,updated,due)
        VALUES(?,?,'apollo','received',?,?,?)`);
      for (let n = 0; n <= active; n++) {
        addSpace.run('space-' + n, profile, +(n === active), yesterday, yesterday);
        addCase.run('case-' + n, 'space-' + n, yesterday, yesterday, yesterday);
      }
    });
    scheduler = spawn(process.execPath, [script], { stdio: ['ignore', 'ignore', 'pipe'] });
    scheduler.stderr.on('data', (data) => { diagnostics += data.toString(); });
    const count = db.prepare('SELECT COUNT(*) AS n FROM events WHERE kind=?');
    const countEvents = (kind: 'cycle' | 'deadline') => {
      const value = count.get(kind)?.n;
      assert.ok(typeof value === 'number');
      return value;
    };
    const stop = performance.now() + 8000;
    while (performance.now() < stop && scheduler.exitCode === null &&
      (countEvents('cycle') < active || countEvents('deadline') < active)) await delay(50);
    assert.equal(scheduler.exitCode, null, diagnostics);
    assert.equal(countEvents('cycle'), active);
    assert.equal(countEvents('deadline'), active);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM spaces WHERE paused=0 AND next_run<=?').get(now())?.n, 0);
    assert.equal(db.prepare('SELECT next_run FROM spaces WHERE paused=1').get()?.next_run, yesterday);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM jobs').get()?.n, 0);
  } finally {
    if (scheduler && scheduler.exitCode === null && scheduler.signalCode === null) {
      const exit = once(scheduler, 'exit');
      scheduler.kill();
      await exit;
    }
    db.close();
    rmSync(runtime, { recursive: true, force: true });
  }
});
