const receiptFormat = /^[A-Za-z0-9._~+\-/=]{1,160}$/;
export const isReceiptId = (id) => typeof id === 'string' && receiptFormat.test(id);

export async function sendBrokerMail(payload, id, key) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
      'Idempotency-Key': id,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw Object.assign(new Error('Versanddienst meldet HTTP ' + response.status + '.'), {
      permanent:
        response.status >= 400 && response.status < 500 && ![408, 409, 429].includes(response.status),
    });
  }
  return response.json();
}
