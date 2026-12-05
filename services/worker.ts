import type { DeliveryMode, MailDraft } from './engine-types.ts';
import { sendWithGmail } from './gmail.ts';
import { pathToFileURL } from 'node:url';
import { unseal, transaction, mailboxAuth } from './store.ts';
import { acceptDelivery, authorizeBrokerEnvelope, deliveryFailure, rejectDelivery, reserveDelivery } from './delivery.ts';
import { fingerprintKey, remoteBrokerDelivery } from './dispatch-config.ts';
import { sendBrokerMail } from './resend-delivery.ts';

export async function tick() {
  if (process.env.PRIVACY_DEPLOYMENT === 'production')
    throw new Error('Der Produktionsversand läuft ausschließlich über den getrennten Broker-Worker.');
  const key = process.env.RESEND_API_KEY;
  const modes: DeliveryMode[] = remoteBrokerDelivery() ? ['test', 'gmail'] : ['test', 'gmail', 'live'];
  const reservation = transaction(() => {
    const job = reserveDelivery(modes);
    if (!job) return null;
    if (job.mode !== 'live') return { job, envelope: null };
    try {
      return { job, envelope: authorizeBrokerEnvelope(job, key ? fingerprintKey(key) : null) };
    } catch (error) {
      const failure = deliveryFailure(error);
      if (!failure.permanent) throw error;
      rejectDelivery(job, failure);
      return 'rejected';
    }
  });
  if (!reservation) return false;
  if (reservation === 'rejected') return true;
  const { job, envelope } = reservation;
  try {
    let receipt: unknown;
    if (job.mode === 'gmail') receipt = await sendWithGmail(job, unseal<MailDraft>(job.payload));
    else if (job.mode === 'live') {
      if (!key || !envelope || Date.now() >= envelope.sendBefore) {
        transaction(() => rejectDelivery(job, { waitForConnection: true }));
        return true;
      }
      receipt = await sendBrokerMail(envelope.payload, job.id, key);
    } else {
      const response = await fetch('http://127.0.0.1:' + (process.env.MAILBOX_PORT || 4388) + '/deliver', {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + mailboxAuth },
        body: JSON.stringify({ id: job.id }),
      });
      if (!response.ok)
        throw Object.assign(new Error('Testpostfach meldet HTTP ' + response.status + '.'), {
          permanent:
            response.status >= 400 && response.status < 500 && ![408, 409, 429].includes(response.status),
        });
      receipt = await response.json();
    }
    const id = receipt && typeof receipt === 'object' && 'id' in receipt ? receipt.id : undefined;
    transaction(() => acceptDelivery(job, id));
  } catch (error) {
    transaction(() => rejectDelivery(job, deliveryFailure(error)));
  }
  return true;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Auftragsdienst bereit.');
  for (;;) {
    await tick();
    await new Promise((resolve) => setTimeout(resolve, 900));
  }
}
