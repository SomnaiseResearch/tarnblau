import type { BrokerEnvelope } from './engine-types.ts';
import { isRecord } from './validation.ts';

// Persisted envelopes created before delivery tags were introduced still use their original payload.
export type BrokerMailPayload = Omit<BrokerEnvelope, 'tags'> & { tags?: BrokerEnvelope['tags'] };

const receiptFormat = /^[A-Za-z0-9._~+\-/=]{1,160}$/;
export const isReceiptId = (id: unknown): id is string => typeof id === 'string' && receiptFormat.test(id);
export const brokerDeliveryTag = 'forget_me_dispatch';

export const minResendRetryAfterMs = 1000;
export const maxResendRetryAfterMs = 24 * 60 * 60 * 1000;

const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const weekdays = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
const imfDate = /^(?<weekday>[A-Z][a-z]{2}), (?<day>\d{2}) (?<month>[A-Z][a-z]{2}) (?<year>\d{4}) (?<time>\d{2}:\d{2}:\d{2}) GMT$/;
const rfc850Date = /^(?<weekday>[A-Z][a-z]{5,8}), (?<day>\d{2})-(?<month>[A-Z][a-z]{2})-(?<year>\d{2}) (?<time>\d{2}:\d{2}:\d{2}) GMT$/;
const asctimeDate = /^(?<weekday>[A-Z][a-z]{2}) (?<month>[A-Z][a-z]{2}) (?<day>\d{2}| \d) (?<time>\d{2}:\d{2}:\d{2}) (?<year>\d{4})$/;

function parseHttpDate(value: string, now: number) {
  const parts = imfDate.exec(value)?.groups ?? rfc850Date.exec(value)?.groups ?? asctimeDate.exec(value)?.groups;
  if (!parts) return NaN;
  const day = Number(parts.day);
  const month = months.indexOf(parts.month);
  const [hours, minutes, seconds] = parts.time.split(':').map(Number);
  const leapSecond = hours === 23 && minutes === 59 && seconds === 60;
  if (month < 0 || hours > 23 || minutes > 59 || (seconds > 59 && !leapSecond)) return NaN;
  const date = new Date(0);
  const year = Number(parts.year);
  date.setUTCHours(hours, minutes, leapSecond ? 59 : seconds, 0);
  if (parts.year.length === 2) {
    // RFC 9110 resolves an obsolete two-digit year against a fifty-year future limit.
    const horizon = new Date(now);
    const horizonYear = horizon.getUTCFullYear() + 50;
    horizon.setUTCFullYear(horizonYear);
    const candidate = Math.floor(horizonYear / 100) * 100 + year;
    date.setUTCFullYear(candidate, month, day);
    if (date > horizon) date.setUTCFullYear(candidate - 100, month, day);
  } else {
    date.setUTCFullYear(year, month, day);
  }
  const weekday = weekdays[date.getUTCDay()];
  if (date.getUTCMonth() !== month || date.getUTCDate() !== day ||
      (parts.year.length === 2 ? weekday : weekday.slice(0, 3)) !== parts.weekday) return NaN;
  return date.getTime() + (leapSecond ? 1000 : 0);
}

function resendRetryAfterMs(header: string | null | undefined) {
  const value = header?.replace(/^[ \t]+|[ \t]+$/g, '') ?? '';
  const now = Date.now();
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : parseHttpDate(value, now) - now;
  return Number.isNaN(delay)
    ? minResendRetryAfterMs
    : Math.min(maxResendRetryAfterMs, Math.max(minResendRetryAfterMs, delay));
}

export async function sendBrokerMail(payload: BrokerMailPayload, id: string, key: string): Promise<{ id: string } | null> {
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
    const { status } = response;
    const retry = status === 429 ? { retryAfterMs: resendRetryAfterMs(response.headers?.get('Retry-After')) } : {};
    await response.body?.cancel().catch(() => {});
    throw Object.assign(new Error('Versanddienst meldet HTTP ' + status + '.'), {
      permanent: status >= 400 && status < 500 && ![408, 409, 429].includes(status),
      ...retry,
    });
  }
  const receipt: unknown = await response.json().catch(() => null);
  return isRecord(receipt) && isReceiptId(receipt.id) ? { id: receipt.id } : null;
}
