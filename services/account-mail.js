import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { db, transaction, unseal } from './store.js';
import { verificationSender } from './account-verification.js';

const claimable = "expires>? AND next_at<=? AND lease_until<=? AND stage IN ('queued','sending')";
function reserve(at) {
  if (
    !db.prepare('SELECT 1 FROM account_verification_intents WHERE ' + claimable + ' LIMIT 1').get(at, at, at)
  )
    return null;
  return transaction(() => {
    const row = db
      .prepare(
        'SELECT delivery_id,mail,tries,expires FROM account_verification_intents WHERE ' +
          claimable +
          ' ORDER BY next_at LIMIT 1',
      )
      .get(at, at, at);
    if (!row) return null;
    const lease = randomUUID();
    db.prepare(
      "UPDATE account_verification_intents SET lease=?,lease_until=?,stage='sending' WHERE delivery_id=?",
    ).run(lease, at + 45000, row.delivery_id);
    return { ...row, lease };
  });
}
function settle(row, stage, now, retryAt = 0) {
  db.prepare(
    `UPDATE account_verification_intents SET stage=?,mail=CASE WHEN ?='queued' THEN mail ELSE NULL END,
     next_at=?,tries=tries+1,lease=NULL,lease_until=0 WHERE delivery_id=? AND lease=? AND expires>?`,
  ).run(stage, stage, retryAt, row.delivery_id, row.lease, now);
}
async function send(row, config) {
  const { from, email, code, workEmail } = unseal(row.mail);
  if (from !== config.from) return 'failed';
  const reply = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + config.key,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'account-verification/' + row.delivery_id,
    },
    body: JSON.stringify({
      from: 'Vergissmich <' + from + '>',
      to: [email],
      subject: workEmail ? 'Weitere E-Mail-Adresse für Vergissmich bestätigen' : 'Bestätigungscode für Vergissmich',
      text:
        'Dein Bestätigungscode: ' +
        code +
        (workEmail ? '\n\nDamit bestätigst du diese Adresse für deinen Schutzauftrag.' : '') +
        '\n\nGib den Code im geöffneten Vergissmich-Fenster ein. Er läuft nach kurzer Zeit ab. Falls du die Bestätigung nicht angefordert hast, kannst du diese Nachricht ignorieren.',
    }),
  });
  // The provider response can contain details that are irrelevant for account verification.
  await reply.body?.cancel();
  if (reply.ok) return 'accepted';
  return reply.status === 429 || reply.status === 409 || reply.status >= 500 ? 'queued' : 'failed';
}
export async function processVerificationMail(at = Date.now()) {
  const config = verificationSender();
  if (!config) return false;
  const row = reserve(at);
  if (!row) return false;
  if (row.expires <= Math.max(at, Date.now())) return true;
  let stage;
  try {
    stage = await send(row, config);
  } catch {
    stage = 'queued';
  }
  const now = Math.max(at, Date.now());
  const retryAt = now + 15000 * 2 ** row.tries;
  if (stage === 'queued' && (row.tries >= 4 || retryAt >= row.expires)) stage = 'failed';
  settle(row, stage, now, retryAt);
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Dienst für Kontobestätigung bereit.');
  for (;;) {
    await processVerificationMail();
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
