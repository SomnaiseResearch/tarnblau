import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { link, lstat, mkdir, mkdtemp, open, realpath, rename, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const magic = Buffer.from('VERGISSMICH-BACKUP\x01');
const saltLength = 32;
const keyLength = 32;
const tagLength = 16;
const chunkSize = 64 * 1024;
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const invalidArchive = 'Archiv beschädigt oder Sicherungsschlüssel falsch.';

function dataDirectory() {
  return resolve(process.env.PRIVACY_DATA || fileURLToPath(new URL('../.runtime', import.meta.url)));
}

function inside(directory, path) {
  const suffix = relative(directory, path);
  return !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith('..' + sep);
}

async function destinationPath(path) {
  const absolute = resolve(path);
  return join(await realpath(dirname(absolute)), basename(absolute));
}

async function requireNewPath(path) {
  try {
    await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error('Das Ziel existiert bereits.');
}

async function runtimePath(runtime) {
  try {
    return await realpath(runtime);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return join(await runtimePath(dirname(runtime)), basename(runtime));
  }
}

async function readKey(path, maxSize) {
  const handle = await open(path, readFlags);
  const bytes = Buffer.alloc(maxSize + 1);
  try {
    const info = await handle.stat();
    if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > maxSize) {
      throw new Error('Die Schlüsseldatei muss eine reguläre, nur für den Besitzer zugängliche Datei sein.');
    }
    return Buffer.from(await readUpTo(handle, bytes));
  } finally {
    bytes.fill(0);
    await handle.close();
  }
}

async function masterKey(keyFile, runtime) {
  if (!keyFile) throw new Error('PRIVACY_BACKUP_KEY_FILE muss auf eine Sicherungsschlüsseldatei zeigen.');
  const path = await realpath(keyFile);
  if (inside(runtime, path)) throw new Error('Die Sicherungsschlüsseldatei muss außerhalb des Laufzeitordners liegen.');
  const bytes = await readKey(path, 128);
  try {
    const text = bytes.toString('utf8').trim();
    const key = Buffer.from(text, 'base64');
    if (key.length !== keyLength || key.toString('base64') !== text) {
      key.fill(0);
      throw new Error('Der Sicherungsschlüssel muss 32 zufällige Bytes im Base64-Format enthalten.');
    }
    return key;
  } finally {
    bytes.fill(0);
  }
}

function archiveKey(master, header) {
  return Buffer.from(hkdfSync('sha256', master, header.subarray(magic.length), 'Vergissmich backup v1', keyLength));
}

function nonce(index) {
  const result = Buffer.alloc(12);
  result.writeBigUInt64BE(index, 4);
  return result;
}

async function readUpTo(handle, buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, null);
    if (!bytesRead) break;
    offset += bytesRead;
  }
  return buffer.subarray(0, offset);
}

async function readExact(handle, size) {
  const bytes = await readUpTo(handle, Buffer.alloc(size));
  if (bytes.length !== size) throw new Error(invalidArchive);
  return bytes;
}

// Each record authenticates its length and the archive header. The sequence nonce binds the order.
async function writeFrame(handle, header, key, index, plain) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(plain.length);
  const cipher = createCipheriv('aes-256-gcm', key, nonce(index));
  cipher.setAAD(Buffer.concat([header, length]));
  await handle.writeFile(Buffer.concat([length, cipher.update(plain), cipher.final(), cipher.getAuthTag()]));
}

async function readFrame(handle, header, key, index, limit) {
  const length = await readExact(handle, 4);
  const size = length.readUInt32BE();
  if (size > limit) throw new Error(invalidArchive);
  const encrypted = await readExact(handle, size + tagLength);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, nonce(index));
    decipher.setAAD(Buffer.concat([header, length]));
    decipher.setAuthTag(encrypted.subarray(size));
    return Buffer.concat([decipher.update(encrypted.subarray(0, size)), decipher.final()]);
  } catch {
    throw new Error(invalidArchive);
  }
}

async function writeArchive(path, databasePath, master, workspaceKey) {
  const handle = await open(path, 'wx', 0o600);
  const header = Buffer.concat([magic, randomBytes(saltLength)]);
  const key = archiveKey(master, header);
  try {
    await handle.writeFile(header);
    await writeFrame(handle, header, key, 0n, workspaceKey);
    let index = 1n;
    for await (const chunk of createReadStream(databasePath, { highWaterMark: chunkSize })) {
      await writeFrame(handle, header, key, index++, chunk);
    }
    await writeFrame(handle, header, key, index, Buffer.alloc(0));
    await handle.sync();
  } finally {
    key.fill(0);
    await handle.close();
  }
}

async function writeRestoredDatabase(archive, directory, master) {
  const input = await open(archive, readFlags);
  try {
    if (!(await input.stat()).isFile()) throw new Error(invalidArchive);
    const header = await readExact(input, magic.length + saltLength);
    if (!header.subarray(0, magic.length).equals(magic)) throw new Error(invalidArchive);
    const key = archiveKey(master, header);
    let workspaceKey;
    try {
      workspaceKey = await readFrame(input, header, key, 0n, keyLength);
      if (workspaceKey.length !== keyLength || timingSafeEqual(workspaceKey, master)) {
        throw new Error(invalidArchive);
      }
      const database = await open(join(directory, 'workspace.sqlite'), 'wx', 0o600);
      try {
        for (let index = 1n; ; index++) {
          const chunk = await readFrame(input, header, key, index, chunkSize);
          if (!chunk.length) break;
          await database.writeFile(chunk);
        }
        if ((await readUpTo(input, Buffer.alloc(1))).length) throw new Error(invalidArchive);
        await database.sync();
      } finally {
        await database.close();
      }
      validateDatabase(join(directory, 'workspace.sqlite'), workspaceKey);
      const secret = await open(join(directory, 'workspace.key'), 'wx', 0o600);
      try {
        await secret.writeFile(workspaceKey);
        await secret.sync();
      } finally {
        await secret.close();
      }
    } finally {
      key.fill(0);
      workspaceKey?.fill(0);
    }
  } finally {
    await input.close();
  }
}

function validateDatabase(path, key) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema = OFF');
    if (db.prepare('PRAGMA journal_mode').get().journal_mode !== 'delete' ||
        db.prepare('PRAGMA integrity_check(1)').get().integrity_check !== 'ok' ||
        db.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('Integritätsprüfung der gesicherten Datenbank fehlgeschlagen.');
    }
    const record = db.prepare(`
      SELECT (SELECT email FROM accounts LIMIT 1) AS email,
             (SELECT profile FROM spaces WHERE profile IS NOT NULL LIMIT 1) AS profile,
             (SELECT detail FROM events LIMIT 1) AS detail
    `).get();
    for (const sealed of Object.values(record).filter(value => value !== null)) {
      try {
        const bytes = Buffer.from(sealed, 'base64');
        const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
        cipher.setAuthTag(bytes.subarray(12, 28));
        const plain = cipher.update(bytes.subarray(28));
        plain.fill(0);
        cipher.final().fill(0);
      } catch {
        throw new Error('Laufzeitschlüssel und Datenbank passen nicht zusammen.');
      }
    }
  } finally {
    db.close();
  }
}

async function onlineSnapshot(runtime, snapshot) {
  const source = new DatabaseSync(join(runtime, 'workspace.sqlite'), { readOnly: true });
  try {
    source.exec('PRAGMA busy_timeout = 10000');
    await backup(source, snapshot);
  } finally {
    source.close();
  }
  // The backup contains a single standalone database file. The live journal mode stays untouched.
  const copy = new DatabaseSync(snapshot);
  try {
    copy.exec('PRAGMA trusted_schema = OFF');
    copy.exec('PRAGMA journal_mode = DELETE');
  } finally {
    copy.close();
  }
}

async function syncDirectory(directory) {
  const handle = await open(directory, constants.O_RDONLY);
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function publishRestore(staged, output) {
  await syncDirectory(staged);
  // Reserve the name exclusively. Rename then replaces only our own empty reservation.
  await mkdir(output, { mode: 0o700 });
  try {
    await rename(staged, output);
  } catch (error) {
    await rmdir(output).catch(() => {});
    throw error;
  }
  await syncDirectory(dirname(output));
}

export async function createBackup({ output, runtime = dataDirectory(), keyFile = process.env.PRIVACY_BACKUP_KEY_FILE }) {
  runtime = await realpath(runtime);
  output = await destinationPath(output);
  if (inside(runtime, output)) throw new Error('Das Archivziel muss außerhalb des Laufzeitordners liegen.');
  await requireNewPath(output);
  const master = await masterKey(keyFile, runtime);
  let work;
  let staging;
  let workspaceKey;
  try {
    const keyPath = join(runtime, 'workspace.key');
    workspaceKey = await readKey(keyPath, keyLength);
    if (workspaceKey.length !== keyLength) throw new Error('Der Laufzeitschlüssel ist ungültig.');
    if (timingSafeEqual(master, workspaceKey)) throw new Error('Laufzeit und Sicherung benötigen verschiedene Schlüssel.');
    work = await mkdtemp(join(runtime, '.backup-'));
    const snapshot = join(work, 'workspace.sqlite');
    await (await open(snapshot, 'wx', 0o600)).close();
    await onlineSnapshot(runtime, snapshot);
    const currentKey = await readKey(keyPath, keyLength);
    try {
      if (currentKey.length !== keyLength || !timingSafeEqual(workspaceKey, currentKey)) {
        throw new Error('Der Laufzeitschlüssel hat sich während der Sicherung geändert.');
      }
    } finally {
      currentKey.fill(0);
    }
    validateDatabase(snapshot, workspaceKey);
    staging = await mkdtemp(join(dirname(output), '.backup-'));
    const archive = join(staging, 'protected.vmb');
    await writeArchive(archive, snapshot, master, workspaceKey);
    await link(archive, output);
    await syncDirectory(dirname(output));
  } finally {
    master.fill(0);
    workspaceKey?.fill(0);
    await Promise.all([staging, work].filter(Boolean).map(path => rm(path, { recursive: true, force: true })));
  }
}

export async function restoreBackup({
  archive, destination, runtime = dataDirectory(), keyFile = process.env.PRIVACY_BACKUP_KEY_FILE,
}) {
  runtime = await runtimePath(resolve(runtime));
  destination = await destinationPath(destination);
  if (inside(runtime, destination)) throw new Error('Das Wiederherstellungsziel muss außerhalb des Laufzeitordners liegen.');
  await requireNewPath(destination);
  const master = await masterKey(keyFile, runtime);
  let staged;
  try {
    staged = await mkdtemp(join(dirname(destination), '.restore-'));
    await writeRestoredDatabase(await realpath(archive), staged, master);
    await publishRestore(staged, destination);
  } finally {
    master.fill(0);
    if (staged) await rm(staged, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [command, archive, destination, ...extra] = process.argv.slice(2);
    if (command === 'create' && archive && !destination) {
      await createBackup({ output: archive });
      console.log('Verschlüsselte Sicherung erstellt.');
    } else if (command === 'restore' && archive && destination && !extra.length) {
      await restoreBackup({ archive, destination });
      console.log('Sicherung in einem neuen Verzeichnis wiederhergestellt.');
    } else {
      throw new Error('Aufruf\n  node services/backup.js create <backup.vmb>\n  node services/backup.js restore <backup.vmb> <neues-Verzeichnis>');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
