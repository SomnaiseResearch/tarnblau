export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function problem(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}
export function clean(s: unknown, limit: number) {
  return typeof s === 'string' && s.length <= limit && !/[\x00-\x1f\x7f]/.test(s) ? s.trim() : '';
}
