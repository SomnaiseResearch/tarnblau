import type { Profile } from './engine-types.ts';
import { createServer } from 'node:http';
import { db, mailboxAuth, now, unseal, transaction, setStatus, nextMonth } from './store.ts';
import { applySuppressionOutcome } from './case-outcomes.ts';
const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (
    req.method !== 'POST' ||
    req.url !== '/deliver' ||
    req.headers.authorization !== 'Bearer ' + mailboxAuth
  ) {
    res.writeHead(403).end('{}');
    return;
  }
  try {
    let data = '';
    for await (const part of req) {
      data += part;
      if (data.length > 512) throw Error();
    }
    const parsed: unknown = JSON.parse(data);
    if (!parsed || typeof parsed !== 'object' || !('id' in parsed) || typeof parsed.id !== 'string') throw Error();
    const { id } = parsed;
    const job = db.prepare("SELECT payload FROM jobs WHERE id=? AND mode='test' AND stage='leased'").get(id);
    if (!job) {
      res.writeHead(404).end('{}');
      return;
    }
    db.prepare('INSERT OR IGNORE INTO mail(id,content,accepted) VALUES(?,?,?)').run(id, job.payload, now());
    res.end(JSON.stringify({ id }));
  } catch {
    res.writeHead(400).end('{}');
  }
});
server.listen(Number(process.env.MAILBOX_PORT || 4388), '127.0.0.1', () =>
  console.log('Lokales Testpostfach bereit.'),
);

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
