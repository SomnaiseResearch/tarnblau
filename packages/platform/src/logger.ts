/**
 * Structured JSON logs. Field names that typically carry personal data are redacted before anything is written,
 * so a careless log call cannot leak an e-mail address or a letter into log storage.
 */
const SENSITIVE =
  /^(e-?mail|emails?|name|names|address|phone|text|body|subject|password|token|code|secret|value|values|content|identifiers?|authorization|cookie)$/i;

export type LogFields = Record<string, unknown>;

export interface Logger {
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redact(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, SENSITIVE.test(key) ? '[redacted]' : redact(item, depth + 1)]),
  );
}

const RESERVED = new Set(['time', 'level', 'service', 'message']);

/** Keeps the line's own keys intact: a field called "message" is written as "field_message". */
function entryFields(fields: LogFields): LogFields {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [RESERVED.has(key) ? `field_${key}` : key, value]),
  );
}

export function createLogger(service: string, base: LogFields = {}): Logger {
  const write = (level: string, message: string, fields: LogFields = {}) => {
    const line = JSON.stringify({
      time: new Date().toISOString(),
      level,
      service,
      message,
      ...entryFields(redact({ ...base, ...fields }) as LogFields),
    });
    if (level === 'error') process.stderr.write(`${line}\n`);
    else process.stdout.write(`${line}\n`);
  };
  return {
    info: (message, fields) => write('info', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    error: (message, fields) => write('error', message, fields),
    child: (fields) => createLogger(service, { ...base, ...fields }),
  };
}

/** A logger that records lines in memory, for tests. */
export function memoryLogger(): Logger & { lines: Array<{ level: string; message: string; fields: LogFields }> } {
  const lines: Array<{ level: string; message: string; fields: LogFields }> = [];
  const make = (base: LogFields): Logger => ({
    info: (message, fields) =>
      lines.push({ level: 'info', message, fields: redact({ ...base, ...fields }) as LogFields }),
    warn: (message, fields) =>
      lines.push({ level: 'warn', message, fields: redact({ ...base, ...fields }) as LogFields }),
    error: (message, fields) =>
      lines.push({ level: 'error', message, fields: redact({ ...base, ...fields }) as LogFields }),
    child: (fields) => make({ ...base, ...fields }),
  });
  return Object.assign(make({}), { lines });
}
