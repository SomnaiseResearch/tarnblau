import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { entries } from 'tar';
import { z } from 'zod';
import { brokerCatalog } from '../src/shared/broker-catalog.ts';

const project = fileURLToPath(new URL('../', import.meta.url));
const repository = 'https://github.com/datenanfragen/data';
const pinnedRevision = '19bf3b550709a05e4199e3ab8b6cac59449dd7e8';
const pinnedDate = '2026-11-29T17:20:41Z';
const pinnedSha256 = '638fc51b0a06456b24b3dbcfdb506dc5877b78fa74dc6b3e7e577748df658eaf';
const revisionPattern = /^[0-9a-f]{40}$/;
const archiveLimit = 50_000_000;
const entryLimit = 2_000_000;
const eu = new Set('AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' '));
const unpackGzip = promisify(gunzip);
const utf8 = new TextDecoder('utf-8', { fatal: true });

// Different branches can be separate controllers, such as az-direct and az-direct-at.
const aliases = new Map([
  ['acxiom', 'acxiom-de'],
  ['apollo-io', 'apollo'],
  ['az-direct', 'az-direct'],
  ['deutsche-post-direkt', 'post-direkt'],
  ['eyeota', 'eyeota'],
  ['herold', 'herold-at'],
  ['kaspr', 'kaspr-fr'],
  ['lusha', 'lusha'],
]);

const revisionSchema = z.object({
  sha: z.string().regex(revisionPattern),
  commit: z.object({ committer: z.object({ date: z.string() }) }),
});
const sourceSchema = z.object({
  properties: z.object({ categories: z.object({ items: z.object({ enum: z.array(z.string()) }) }) }),
});
const companySchema = z.object({
  slug: z.string(),
  name: z.string().optional(),
  categories: z.array(z.string()).optional(),
  'relevant-countries': z.array(z.string()),
  sources: z.array(z.string()).optional(),
  quality: z.string().optional(),
});
const reviewSchema = z.array(z.object({
  sourceId: z.string(),
  id: z.string().nullable(),
  decision: z.string(),
  sourceBlob: z.string(),
  reason: z.string(),
  source: z.string(),
}));

type SourceCompany = z.infer<typeof companySchema> & { blob: string };
type Reviews = z.infer<typeof reviewSchema>;

function readJson<T>(schema: z.ZodType<T>, bytes: Uint8Array, description: string): T {
  let value: unknown;
  try {
    value = JSON.parse(utf8.decode(bytes));
  } catch {
    throw new Error(`Ungültiges JSON: ${description}`);
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`Unerwartetes Datenformat: ${description}`);
  return parsed.data;
}

async function collectBytes(stream: AsyncIterable<Uint8Array>, limit: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) throw new Error(`Quelldatei überschreitet das Limit von ${limit} Bytes.`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function fetchSource(url: string, limit: number): Promise<Buffer> {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Privacy-Studio-Catalog/1.0' },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`GitHub-Quelle konnte nicht geladen werden (HTTP ${response.status}).`);
  }
  return collectBytes(response.body, limit);
}

async function resolveRevision(ref: string) {
  const bytes = await fetchSource(`https://api.github.com/repos/datenanfragen/data/commits/${ref}`, 3_000_000);
  const result = readJson(revisionSchema, bytes, 'GitHub-Revision');
  if (ref !== 'master' && ref !== result.sha) throw new Error('GitHub hat eine unerwartete Revision geliefert.');
  return { revision: result.sha, revisionDate: result.commit.committer.date };
}

async function sourceRows(archive: Buffer, revision: string): Promise<SourceCompany[]> {
  const root = `data-${revision}/`;
  const schemaPath = root + 'schema.json';
  const licensePath = root + 'LICENSE';
  const companies = root + 'companies/';
  const rows: SourceCompany[] = [];
  const seen = new Set<string>();
  const unpacked = await unpackGzip(archive, { maxOutputLength: 4 * archiveLimit });
  let schema: Uint8Array | undefined;
  let license: Uint8Array | undefined;

  for await (const entry of entries(unpacked, { strict: true })) {
    const slug = entry.path.startsWith(companies) && /^([a-z0-9-]+)\.json$/.exec(entry.path.slice(companies.length))?.[1];
    if (entry.path !== schemaPath && entry.path !== licensePath && !slug) continue;
    if (!['File', 'OldFile', 'ContiguousFile', 'SparseFile'].includes(entry.type) || entry.size > entryLimit) {
      throw new Error(`Unerwarteter Datensatz: ${entry.path}`);
    }

    const bytes = await entry.bytes();
    if (entry.path === schemaPath) schema = bytes;
    else if (entry.path === licensePath) license = bytes;
    else {
      const company = readJson(companySchema, bytes, entry.path);
      if (company.slug !== slug) throw new Error(`Slug und Dateiname widersprechen sich: ${entry.path}`);
      if (seen.has(company.slug)) throw new Error('Unternehmensverzeichnis enthält doppelte Slugs.');
      seen.add(company.slug);
      // The unmodified file bytes and the Git object header identify reviewed source versions.
      const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
      rows.push({ ...company, blob });
    }
  }

  if (!schema || !readJson(sourceSchema, schema, schemaPath).properties.categories.items.enum.includes('addresses'))
    throw new Error("Das Quellschema verwendet die Kategorie 'addresses' nicht mehr.");
  if (!license || !Buffer.from(license.subarray(0, 500)).includes('CC0 1.0 Universal'))
    throw new Error('Die erwartete CC0-1.0-Lizenz wurde nicht gefunden.');
  if (!rows.length) throw new Error('Unternehmensverzeichnis ist leer.');
  return rows;
}

function increment(counter: Map<string, number>, key: string): void {
  counter.set(key, (counter.get(key) ?? 0) + 1);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function orderedRecord<T>(values: ReadonlyMap<string, T>): Record<string, T> {
  return Object.fromEntries([...values].sort(([left], [right]) => compareText(left, right)));
}

async function build(archive: Buffer, revision: string, revisionDate: string, curatedIds: Set<string>, reviews: Reviews) {
  const archiveSha256 = createHash('sha256').update(archive).digest('hex');
  if (revision === pinnedRevision && archiveSha256 !== pinnedSha256)
    throw new Error('Der heruntergeladene Start-Snapshot hat eine unerwartete Prüfsumme.');
  const rows = await sourceRows(archive, revision);
  const decisions = new Map(reviews.map((review) => [review.sourceId, review]));
  const candidates = [];
  const reviewedOutside = new Map<string, string>();
  const counts = new Map<string, number>();
  const countries = new Map<string, number>();
  const quality = new Map<string, number>();
  for (const row of rows) {
    const categories = [...(row.categories ?? [])].sort();
    const sourceRegions = row['relevant-countries'].map((country) => country.toUpperCase()).sort();
    const regions = [...eu].filter((country) => sourceRegions.includes(country)).sort();
    const inScope = regions.length > 0 || sourceRegions.includes('ALL');
    const id = 'dade-' + row.slug;
    const review = decisions.get(id);
    const validReview = review?.sourceBlob === row.blob ? review : undefined;
    const suggestedId = validReview?.decision === 'verified' ? validReview.id : aliases.get(row.slug);
    const curatedId = suggestedId && curatedIds.has(suggestedId) ? suggestedId : null;

    if (inScope) increment(counts, 'euOrInternationalCompanyRecords');
    if (!categories.includes('addresses')) {
      if (inScope && categories.includes('ads')) increment(counts, 'advertisingRecordsWithoutAddressesInScope');
      if (inScope && categories.includes('credit agency')) increment(counts, 'creditRecordsWithoutAddressesInScope');
      if (curatedId) reviewedOutside.set(row.slug, curatedId);
      continue;
    }
    increment(counts, 'allAddressesRecords');
    if (!inScope) {
      increment(counts, 'addressesWithoutEuOrInternationalScope');
      continue;
    }
    if (row.name === undefined || row.sources === undefined) throw new Error(`Unvollständiger Datensatz: ${row.slug}`);

    const sourceUrl = `${repository}/blob/${revision}/companies/${row.slug}.json`;
    const sourceQuality = row.quality ?? 'verified';
    increment(counts, regions.length ? 'explicitEuRecords' : 'internationalOnlyRecords');
    for (const country of regions) increment(countries, country);
    increment(quality, sourceQuality);
    candidates.push({
      id,
      name: row.name,
      category: 'Adressdaten',
      regions,
      sourceRegions,
      sourceCategories: categories,
      scope: regions.length ? 'eu-countries' : 'international',
      url: sourceUrl,
      sources: [sourceUrl, ...row.sources.filter((url) => url.startsWith('https://') || url.startsWith('http://'))],
      curatedId,
      reviewStatus: curatedId ? 'verified' : (validReview?.decision ?? 'pending'),
      reviewNote: validReview?.reason ?? null,
      reviewSource: validReview?.source ?? null,
      sourceQuality,
      sourceBlob: row.blob,
      dispatch: 'disabled',
    });
  }
  candidates.sort((left, right) => compareText(left.id, right.id));
  const overlaps = [...new Set(candidates.map((item) => item.curatedId).filter((id) => id !== null))].sort();
  const matched = new Set([...overlaps, ...reviewedOutside.values()]);
  return {
    snapshot: {
      repository,
      revision,
      revisionDate,
      archiveSha256,
      license: 'CC0-1.0',
      licenseUrl: `${repository}/blob/${revision}/LICENSE`,
      schemaUrl: `${repository}/blob/${revision}/schema.json`,
      filter: 'categories includes addresses; relevant-countries intersects EU-27 or includes all',
    },
    summary: {
      sourceCompanyRecords: rows.length,
      ...orderedRecord(counts),
      candidateRecords: candidates.length,
      curatedOverlap: overlaps,
      additionalCandidates: candidates.filter((item) => item.curatedId === null && item.reviewStatus !== 'excluded').length,
      excludedAfterReview: candidates.filter((item) => item.reviewStatus === 'excluded').length,
      curatedOutsideCategory: orderedRecord(reviewedOutside),
      curatedNotMatchedInSource: [...curatedIds].filter((id) => !matched.has(id)).sort(),
      explicitEuCountries: countries.size,
      euCountryDenominator: eu.size,
      explicitCountryCounts: Object.fromEntries([...eu].sort().map((country) => [country, countries.get(country) ?? 0])),
      sourceQualityCounts: orderedRecord(quality),
    },
    candidates,
  };
}

async function writeCatalog(output: string, payload: string): Promise<void> {
  const directory = dirname(output);
  await mkdir(directory, { recursive: true });
  const temporary = await mkdtemp(join(directory, '.catalog-import-'));
  try {
    const file = join(temporary, 'candidates.json');
    await writeFile(file, payload, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    await rename(file, output);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

const usage = `Aufruf: npm run import-catalog -- [--latest | --revision <sha>] [--archive <.tar.gz>] [--output <datei>]
  --latest           Aktuellen master-Stand einmalig auf eine feste Revision auflösen.
  --revision <sha>   Feste Git-Revision mit 40 kleinen Hex-Zeichen verwenden.
  --archive <datei>  Lokales GitHub-Archiv für die gewählte Revision lesen.
  --output <datei>   Ausgabeziel, standardmäßig data/candidates.json.
  -h, --help         Diese Hilfe anzeigen.`;

async function main(): Promise<void> {
  let options;
  try {
    options = parseArgs({
      options: {
        latest: { type: 'boolean' },
        revision: { type: 'string' },
        archive: { type: 'string' },
        output: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }).values;
    if (options.latest && options.revision !== undefined) throw new Error('Wähle --latest oder --revision.');
    if (options.revision !== undefined && !revisionPattern.test(options.revision))
      throw new Error('--revision erwartet eine kleingeschriebene Git-Revision mit 40 Hex-Zeichen.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Ungültige Optionen.');
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  if (options.help) {
    console.log(usage);
    return;
  }

  const selected = options.revision ?? pinnedRevision;
  const { revision, revisionDate } = options.latest || selected !== pinnedRevision
    ? await resolveRevision(options.latest ? 'master' : selected)
    : { revision: selected, revisionDate: pinnedDate };
  const archive = options.archive !== undefined
    ? await collectBytes(createReadStream(options.archive), archiveLimit)
    : await fetchSource(`https://codeload.github.com/datenanfragen/data/tar.gz/${revision}`, archiveLimit);
  const curated = readJson(brokerCatalog, await readFile(join(project, 'data/brokers.json')), 'Betriebskatalog');
  const reviewsBytes = await readFile(join(project, 'data/source-reviews.json')).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  });
  const reviews = reviewsBytes ? readJson(reviewSchema, reviewsBytes, 'Quellenprüfungen') : [];
  const result = await build(archive, revision, revisionDate, new Set(curated.map((broker) => broker.id)), reviews);
  const output = options.output === undefined ? join(project, 'data/candidates.json') : resolve(options.output);
  await writeCatalog(output, JSON.stringify(result, null, 2) + '\n');
  console.log(`${revision}: ${result.candidates.length} Kandidaten, ${result.summary.additionalCandidates} zusätzlich zum Betriebskatalog.`);
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Katalog konnte nicht importiert werden.');
  process.exitCode = 1;
});
