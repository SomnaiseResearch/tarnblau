const mobileId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const unavailableIds = new Set(['00000000-0000-0000-0000-000000000000', 'ffffffff-ffff-ffff-ffff-ffffffffffff']);

export function normalizeAdvertisingId(value: unknown): string {
  const id = typeof value === 'string' ? value.replace(/^ +| +$/g, '').toLowerCase() : '';
  if (!mobileId.test(id) || unavailableIds.has(id) || id.length !== 36)
    throw Object.assign(new Error('Gib die vollständige Werbe-ID deines Geräts mit Bindestrichen ein.'), { status: 400 });
  return id;
}
