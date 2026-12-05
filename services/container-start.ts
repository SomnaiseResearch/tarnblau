import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { containerRoles, productionConfiguration } from './production-check.ts';
import { startHeartbeat } from './production-health.ts';

const secretNames = [
  'PRIVACY_ACCOUNT_RESEND_KEY', 'PRIVACY_DISPATCH_KEYS', 'PRIVACY_DISPATCH_WORKER_TOKEN',
  'RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET', 'PRIVACY_PARTNER_KEYS', 'PRIVACY_RESEND_INBOUND_KEY',
  'PRIVACY_DRP_PRIVATE_KEY',
];

function loadFileSecrets() {
  for (const name of secretNames) {
    const fileVariable = name + '_FILE';
    const path = process.env[fileVariable];
    if (path === undefined) continue;
    if (process.env[name] !== undefined || !isAbsolute(path))
      throw new Error('Ungültige oder mehrdeutige Konfiguration für ' + fileVariable + '.');
    let fd;
    try {
      fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
      const file = fstatSync(fd);
      if (!file.isFile() || file.size < 1 || file.size > 65536) throw new Error();
      const contents = readFileSync(fd, 'utf8').replace(/\r?\n$/, '');
      if (!contents || contents.includes('\0')) throw new Error();
      process.env[name] = contents;
      delete process.env[fileVariable];
    } catch {
      throw new Error('Die Secret-Datei für ' + fileVariable + ' ist nicht lesbar oder ungültig.');
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }
}

const [role, option, ...extra] = process.argv.slice(2);
if (!containerRoles.includes(role) || (option !== undefined && option !== '--check') || extra.length) {
  console.error('Aufruf: node services/container-start.ts <Dienstrolle> [--check]');
  process.exitCode = 2;
} else {
  try {
    loadFileSecrets();
    const config = productionConfiguration(role, true);
    for (const item of config.warnings) console.warn(item.message);
    for (const item of config.errors) console.error(item.message);
    if (!config.ok) process.exitCode = 1;
    else if (option === '--check') console.log('Produktionskonfiguration geprüft.');
    else {
      process.umask(0o077);
      const entry = new URL(role + '.ts', import.meta.url);
      process.argv = [process.execPath, fileURLToPath(entry)];
      startHeartbeat(role);
      try {
        await import(entry.href);
      } catch {
        console.error('Dienstrolle konnte nicht gestartet werden.');
        process.exitCode = 1;
      }
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Produktionskonfiguration ungültig.');
    process.exitCode = 1;
  }
}
