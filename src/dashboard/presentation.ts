const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeMarkup = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => entities[c],
  );

export const formatDay = (d: Date | string | number, full = false) =>
  new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: full ? 'long' : 'short',
    ...(full ? { year: 'numeric' } : {}),
  }).format(new Date(d));
