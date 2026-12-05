import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Baseline = Record<string, Record<string, number>>;

const root = new URL('../', import.meta.url);
const compiler = fileURLToPath(new URL('node_modules/typescript/bin/tsc', root));
const baseline: Baseline = JSON.parse(readFileSync(new URL('./service-type-baseline.json', import.meta.url), 'utf8'));
const result = spawnSync(process.execPath, [compiler, '-p', 'tsconfig.services.json', '--pretty', 'false'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
});
if (result.error) throw result.error;
if (result.stderr) process.stderr.write(result.stderr);
if (result.status === null) throw new Error('Der TypeScript-Compiler wurde unerwartet beendet.');

const counts = new Map<string, number>();
const unexpected: string[] = [];
let known = 0;
const output = result.stdout.trim();
const blocks = output ? output.split(/(?=^(?:[^\n]+?\(\d+,\d+\): )?error TS\d+:)/m) : [];
for (const block of blocks) {
  const parsed = /^([^\n]+?)\(\d+,\d+\): error (TS\d+):/.exec(block);
  if (!parsed) {
    unexpected.push(block);
    continue;
  }
  const path = parsed[1].replaceAll('\\', '/');
  const code = parsed[2];
  const key = path + ':' + code;
  const count = (counts.get(key) ?? 0) + 1;
  counts.set(key, count);
  if (count > (baseline[path]?.[code] ?? 0)) unexpected.push(block);
  else known += 1;
}

if (unexpected.length) process.stderr.write(unexpected.join('').trimEnd() + '\n');
console.log(`Backend-Typprüfung: ${known} bekannte Diagnosen, ${unexpected.length} zusätzliche.`);
if (unexpected.length || result.stderr || (result.status !== 0 && !known)) process.exitCode = 1;
