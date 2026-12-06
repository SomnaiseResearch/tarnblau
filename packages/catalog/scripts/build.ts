import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { type Broker, brokerSchema, catalogSchema } from '../src/schema.ts';

/**
 * Validates every file in brokers/ and writes generated/catalog.json, the bundle that the services and the website
 * import. With --check it fails instead of writing when the bundle is out of date (used in CI).
 */
const root = fileURLToPath(new URL('..', import.meta.url));
const dir = join(root, 'brokers');
const out = join(root, 'generated', 'catalog.json');
const schemaOut = join(root, 'schema', 'broker.schema.json');
const check = process.argv.includes('--check');

const files = readdirSync(dir)
  .filter((name) => name.endsWith('.json'))
  .sort();
const problems: string[] = [];
const raw: unknown[] = [];
for (const file of files) {
  try {
    const data = JSON.parse(readFileSync(join(dir, file), 'utf8')) as { id?: unknown };
    if (data.id !== file.slice(0, -5)) problems.push(`${file}: id "${String(data.id)}" does not match the file name`);
    raw.push(data);
  } catch (error) {
    problems.push(`${file}: ${(error as Error).message}`);
  }
}

const parsed = catalogSchema.safeParse(raw);
if (!parsed.success) {
  for (const issue of parsed.error.issues) {
    const [index, ...path] = issue.path;
    const file = typeof index === 'number' ? files[index] : '(catalog)';
    problems.push(`${file}: ${path.join('.') || '(root)'}: ${issue.message}`);
  }
}

if (problems.length) {
  console.error(`Catalog has ${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}

const brokers: Broker[] = parsed.data!.map(({ $schema: _schema, ...broker }) => broker as Broker);
const bundle = `${JSON.stringify({ version: 1, brokers }, null, 1)}\n`;
const jsonSchema = `${JSON.stringify(z.toJSONSchema(brokerSchema, { io: 'input', unrepresentable: 'any' }), null, 2)}\n`;
let current = '';
try {
  current = readFileSync(out, 'utf8');
} catch {}

let currentSchema = '';
try {
  currentSchema = readFileSync(schemaOut, 'utf8');
} catch {}

if (check) {
  if (current !== bundle || currentSchema !== jsonSchema) {
    console.error('generated/catalog.json is out of date. Run `npm run build --workspace @forget-me/catalog`.');
    process.exit(1);
  }
  console.log(`Catalog OK: ${brokers.length} brokers.`);
} else {
  writeFileSync(out, bundle);
  writeFileSync(schemaOut, jsonSchema);
  console.log(`Wrote ${brokers.length} brokers to generated/catalog.json.`);
}
