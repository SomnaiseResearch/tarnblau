import { sendWithGmail } from './gmail.ts';
import { pathToFileURL } from 'node:url';
import { unseal, transaction, mailboxAuth } from './store.ts';
import { acceptDelivery, authorizeBrokerEnvelope, rejectDelivery, reserveDelivery } from './delivery.ts';
import { fingerprintKey, remoteBrokerDelivery } from './dispatch-config.ts';
import { sendBrokerMail } from './resend-delivery.ts';

export async function tick() {
  if (process.env.PRIVACY_DEPLOYMENT === 'production')
    throw new Error('Der Produktionsversand läuft ausschließlich über den getrennten Broker-Worker.');
  const key = process.env.RESEND_API_KEY;
  const modes = remoteBrokerDelivery() ? ['test', 'gmail'] : ['test', 'gmail', 'live'];
  let job, envelope;
  try {
    transaction(() => {
      job = reserveDelivery(modes);
      if (!job || job.mode !== 'live') return;
      try {
        envelope = authorizeBrokerEnvelope(job, key ? fingerprintKey(key) : null);
      } catch (error) {
        if (!error.permanent) throw error;
        rejectDelivery(job, error);
      }
    });
    if (!job) return false;
    if (job.mode === 'live' && !envelope) {
      transaction(() => rejectDelivery(job, { waitForConnection: true }));
      return true;
    }
    if (envelope && Date.now() >= envelope.sendBefore) {
      transaction(() => rejectDelivery(job, { waitForConnection: true }));
      return true;
    }
    let receipt;
    if (job.mode === 'gmail') receipt = await sendWithGmail(job, unseal(job.payload));
    else if (job.mode === 'live') receipt = await sendBrokerMail(envelope.payload, job.id, key);
    else {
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
    transaction(() => acceptDelivery(job, receipt?.id));
  } catch (error) {
    if (!job) throw error;
    transaction(() => rejectDelivery(job, error));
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
