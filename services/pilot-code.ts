// Issue after verifying the participant's address, identity and scope of representation.
import { randomBytes } from 'node:crypto';
import { brokers, db, digest, transaction } from './store.ts';
import { makePilotInvite } from './pilot.ts';
import { renewPilotByService } from './flow.ts';

if (process.argv.includes('--legacy')) {
  const email = process.env.PRIVACY_PILOT_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error('Zuerst die geprüfte Pilotadresse konfigurieren.');
  const token = randomBytes(32).toString('base64url');
  transaction(() => {
    db.prepare('DELETE FROM pilot_grants WHERE expires<=? OR email_hash=?').run(Date.now(), digest(email));
    db.prepare('INSERT INTO pilot_grants(token_hash,expires,email_hash) VALUES(?,?,?)').run(
      digest(token),
      Date.now() + 10 * 60000,
      digest(email),
    );
  });
  console.log(token);
} else {
  let payload = '';
  const sizeLimit = 16000 + 699052 * brokers.filter(({ dispatch }) => dispatch === 'signed_mandate').length;
  for await (const chunk of process.stdin) {
    payload += chunk;
    if (Buffer.byteLength(payload) > sizeLimit) throw new Error('Freigabedaten sind zu groß.');
  }
  const input = JSON.parse(payload);
  if (process.argv.includes('--apply-renewal') && input.renew !== true)
    throw new Error('Für die direkte Verlängerung muss renew aktiviert sein.');
  const { token, expires } = makePilotInvite(input);
  if (process.argv.includes('--apply-renewal')) {
    renewPilotByService(token);
    console.log(JSON.stringify({ renewed: true, validUntil: new Date(input.validUntil).toISOString() }));
  } else {
    console.log(JSON.stringify({ pilotCode: token, expires: new Date(expires).toISOString() }));
  }
}
