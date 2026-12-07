/**
 * Fails when the built website or app uses browser storage (localStorage, sessionStorage, IndexedDB). The privacy
 * notice promises that the browser keeps nothing but the session cookie; dependencies could break that promise
 * unnoticed, so CI checks the built client after `npm run build --workspace @forget-me/web`.
 *
 * Usage: node scripts/check-client-bundle.ts [apps/web/.next/static]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'apps/web/.next/static';
const pattern = /\b(localStorage|sessionStorage|indexedDB)\b/;

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walk(path) : entry.name.endsWith('.js') ? [path] : [];
  });
}

const scripts = walk(root);
if (scripts.length === 0) {
  console.error(`No client scripts under ${root}. Build the web app first.`);
  process.exit(1);
}
const offenders = scripts.filter((path) => pattern.test(readFileSync(path, 'utf8')));
if (offenders.length) {
  console.error(`Browser storage in the client bundle:\n${offenders.join('\n')}`);
  process.exit(1);
}
console.log(`${scripts.length} client scripts use no browser storage.`);
