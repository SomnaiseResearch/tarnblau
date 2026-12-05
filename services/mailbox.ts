import type { Profile } from './engine-types.ts';
import { Hono } from 'hono';
import { serve, type HttpBindings } from '@hono/node-server';
import { z } from 'zod';
import { readBody } from './http/request.ts';
import { db, mailboxAuth, now, unseal, transaction, setStatus, nextMonth } from './store.ts';
import { applySuppressionOutcome } from './case-outcomes.ts';
const app = new Hono<{ Bindings: HttpBindings }>();
const localDelivery = z.object({ id: z.string() });
app.notFound(c => c.json({}, 403));
app.post('/deliver', async c => {
  if (c.env.incoming.url !== '/deliver' || c.req.header('authorization') !== 'Bearer ' + mailboxAuth)
    return c.json({}, 403);
  try {
    const raw = await readBody(c, 2048, 'Eingabe zu groß.');
    if (raw.length > 512) return c.json({}, 400);
    const input = localDelivery.safeParse(JSON.parse(raw));
    if (!input.success) return c.json({}, 400);
    const { id } = input.data;
    const job = db.prepare("SELECT payload FROM jobs WHERE id=? AND mode='test' AND stage='leased'").get(id);
    if (!job) return c.json({}, 404);
    db.prepare('INSERT OR IGNORE INTO mail(id,content,accepted) VALUES(?,?,?)').run(id, job.payload, now());
    return c.json({ id });
  } catch {
    return c.json({}, 400);
  }
});
serve({
  fetch: app.fetch, hostname: '127.0.0.1', port: Number(process.env.MAILBOX_PORT || 4388),
  overrideGlobalObjects: false,
}, () => console.log('Lokales Testpostfach bereit.'));

// Only the dedicated, server-created example profile receives synthetic broker replies.
setInterval(() => {
  transaction(() => {
    const open = db
      .prepare(
        `SELECT c.*,s.profile,m.accepted FROM cases c JOIN spaces s ON s.id=c.space
      JOIN jobs j ON j.case_id=c.id JOIN mail m ON m.id=j.id
      WHERE s.mode='test' AND s.paused=0 AND s.mandate IS NOT NULL AND c.status IN ('testing','received') AND j.kind='initial'
      AND j.rowid=(SELECT MAX(rowid) FROM jobs WHERE case_id=c.id AND kind='initial')`,
      )
      .all() as { id: string; space: string; broker: string; status: string; profile: string; accepted: string }[];
    for (const c of open) {
      if (!unseal<Profile>(c.profile).sample) continue;
      const elapsed = Date.now() - Date.parse(c.accepted);
      if (c.status === 'testing' && elapsed >= 3000) {
        setStatus(c, 'received', 'Simulierte Antwort des lokalen Testbrokers: Eingang bestätigt.');
        db.prepare('UPDATE cases SET due=? WHERE id=?').run(nextMonth(now()), c.id);
      } else if (c.status === 'received' && elapsed >= 9500) {
        if (c.broker === 'hunter') {
          applySuppressionOutcome(
            c,
            'suppressed',
            { suppressionScope: 'Lokales Testverzeichnis' },
            'Simulierte Antwort des lokalen Testbrokers: Dauerhafte Sperre bestätigt.',
          );
          db.prepare('UPDATE cases SET due=NULL WHERE id=?').run(c.id);
          continue;
        }
        const outcome = c.broker === 'vatengi' ? 'no_match' : c.broker === 'achivix' ? 'action' : 'confirmed';
        setStatus(
          c,
          outcome,
          'Simulierte Antwort des lokalen Testbrokers: ' +
            {
              confirmed: 'Löschung bestätigt.',
              no_match: 'Kein Treffer.',
              action: 'Eigene Identitätsbestätigung erbeten.',
            }[outcome],
        );
        if (outcome !== 'action') db.prepare('UPDATE cases SET due=NULL WHERE id=?').run(c.id);
      }
    }
  });
}, 1500);
