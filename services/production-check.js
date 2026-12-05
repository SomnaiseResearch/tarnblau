import { accessSync, constants, lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  brokerSender,
  dispatchClientConfig,
  dispatchGatewayConfig,
  fingerprintKey,
  remoteBrokerDelivery,
} from './dispatch-config.js';

const env = process.env;
const project = fileURLToPath(new URL('../', import.meta.url));
const apiKey = /^[\x21-\x7e]{8,512}$/;
const emailAddress = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const emailDomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function httpsOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.href === `${url.origin}/`;
  } catch {
    return false;
  }
}

function checkRuntime({ error, warning }) {
  const runtime = env.PRIVACY_DATA;
  if (!runtime || !isAbsolute(runtime)) {
    error('runtime-path', 'PRIVACY_DATA braucht einen absoluten, ausdrücklich konfigurierten Pfad.');
    return;
  }
  let directory, location;
  try {
    // Remove a trailing slash so lstat can detect a symlink at the final path component.
    directory = lstatSync(runtime.replace(/\/+$/, '') || '/');
    location = realpathSync(runtime);
  } catch {
    error('runtime-path', 'Das Laufzeitverzeichnis muss vor dem Start existieren und zugänglich sein.');
    return;
  }
  const inside = relative(project, location);
  if (inside === '' || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith(`..${sep}`)))
    error('runtime-path', 'Das Laufzeitverzeichnis gehört auf einen privaten Datenträger außerhalb des Quellverzeichnisses.');

  const uid = process.getuid?.();
  if (!directory.isDirectory() || (directory.mode & 0o777) !== 0o700 ||
      (uid !== undefined && directory.uid !== uid)) {
    error('runtime-permissions', 'Das Laufzeitverzeichnis muss dem Dienst gehören und Modus 0700 haben.');
    return;
  }
  try {
    accessSync(location, constants.R_OK | constants.W_OK | constants.X_OK);
    const key = lstatSync(join(location, 'workspace.key'), { throwIfNoEntry: false });
    const database = lstatSync(join(location, 'workspace.sqlite'), { throwIfNoEntry: false });
    if (Boolean(key) !== Boolean(database))
      error('runtime-pair', 'Schlüsseldatei und Datenbank müssen gemeinsam vorhanden sein.');
    if (key && (!key.isFile() || key.size !== 32 || (key.mode & 0o777) !== 0o600 ||
      (uid !== undefined && key.uid !== uid)))
      error('runtime-key', 'workspace.key muss eine eigene reguläre Datei mit 32 Byte und Modus 0600 sein.');
    const sidecars = ['-wal', '-shm', '-journal'].map((suffix) =>
      lstatSync(join(location, `workspace.sqlite${suffix}`), { throwIfNoEntry: false }),
    );
    const databaseFiles = [database, ...sidecars].filter(Boolean);
    if (databaseFiles.length && (!database || databaseFiles.some((file) =>
      !file.isFile() || (file.mode & 0o733) !== 0o600 || (uid !== undefined && file.uid !== uid),
    ))) error('runtime-database', 'SQLite-Dateien müssen dem Dienst gehören und private Schreibrechte haben.');
    else if (databaseFiles.some((file) => file.mode & 0o044))
      warning('runtime-database-mode', 'Für SQLite-Dateien wird im privaten Ordner zusätzlich Modus 0600 empfohlen.');
    if (!key && !database) warning('runtime-empty', 'Der Dienst initialisiert ein neues Laufzeitverzeichnis.');
  } catch {
    error('runtime-access', 'Der Dienst muss das Laufzeitverzeichnis und dessen Dateien erreichen können.');
  }
}

function checkPorts(error) {
  const ports = new Set();
  const configured = [['PORT', 4387], ['MAILBOX_PORT', 4388]];
  if (remoteBrokerDelivery()) configured.push(['PRIVACY_DISPATCH_PORT', 4389]);
  for (const [name, fallback] of configured) {
    const port = Number(env[name] || fallback);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      error('invalid-port', `${name} muss eine feste Portnummer zwischen 1 und 65535 sein.`);
    else if (ports.has(port)) error('port-collision', `${name} kollidiert mit einem anderen Loopback-Dienst.`);
    else ports.add(port);
  }
}

function checkInbound({ error, warning }) {
  if (env.PRIVACY_INBOUND_DOMAIN && !emailDomain.test(env.PRIVACY_INBOUND_DOMAIN))
    error('inbound-domain', 'PRIVACY_INBOUND_DOMAIN muss ein Domainname für die Antwortadressen sein.');
  if (env.PRIVACY_INBOUND_DOMAIN || env.RESEND_WEBHOOK_SECRET !== undefined) {
    const secret = env.RESEND_WEBHOOK_SECRET ?? '';
    if (!/^whsec_[A-Za-z0-9+/_-]+={0,2}$/.test(secret) || Buffer.from(secret.slice(6), 'base64').length < 16)
      error('webhook-key', 'RESEND_WEBHOOK_SECRET braucht einen gültigen Signaturschlüssel des Webhooks.');
  }
  if (env.PRIVACY_RESEND_INBOUND_KEY !== undefined || env.PRIVACY_INBOUND_RULES !== undefined) {
    if (!env.PRIVACY_INBOUND_DOMAIN || !apiKey.test(env.PRIVACY_RESEND_INBOUND_KEY ?? ''))
      error('inbound-key', 'Der Antwortworker braucht PRIVACY_RESEND_INBOUND_KEY und eine eingehende Antwortdomain.');
    try {
      const { validUntil, rules } = JSON.parse(env.PRIVACY_INBOUND_RULES);
      if (typeof validUntil !== 'string' || !(Date.parse(validUntil) > Date.now()) ||
          !Array.isArray(rules) || !rules.length) throw new Error();
    } catch {
      error('inbound-rules', 'PRIVACY_INBOUND_RULES braucht eine künftige Gültigkeit und mindestens eine Regel.');
    }
  } else if (env.PRIVACY_INBOUND_DOMAIN) {
    warning('inbound-manual', 'Antworten landen ohne konfigurierte Regeln zur Prüfung im Dienstposteingang.');
  }
}

function checkCentral(issues) {
  const { error, warning } = issues;
  checkRuntime(issues);
  checkPorts(error);
  if (!httpsOrigin(env.PRIVACY_PUBLIC_ORIGIN))
    error('public-origin', 'PRIVACY_PUBLIC_ORIGIN muss eine HTTPS-Herkunft ohne Pfad sein.');
  if ((env.PRIVACY_ACCOUNT_FROM?.length ?? 0) > 200 || !emailAddress.test(env.PRIVACY_ACCOUNT_FROM ?? '') ||
      !apiKey.test(env.PRIVACY_ACCOUNT_RESEND_KEY ?? ''))
    error('account-mail', 'Die Konto-Verifizierung braucht PRIVACY_ACCOUNT_FROM und PRIVACY_ACCOUNT_RESEND_KEY.');

  const gateway = remoteBrokerDelivery();
  if (gateway) {
    if (!dispatchGatewayConfig())
      error('dispatch-gateway', 'Das Gateway braucht gültige, getrennte Worker-Token und einen SHA-256-Abdruck des Versandkeys.');
    if (env.RESEND_API_KEY !== undefined)
      error('dispatch-provider-key', 'RESEND_API_KEY gehört beim getrennten Versand ausschließlich in den Versandworker.');
  } else if (env.PRIVACY_DISPATCH_RESEND_SHA256 !== undefined) {
    error('dispatch-gateway', 'PRIVACY_DISPATCH_RESEND_SHA256 setzt PRIVACY_DISPATCH_KEYS für das Gateway voraus.');
  }
  if (gateway || ['RESEND_API_KEY', 'PRIVACY_FROM', 'PRIVACY_REPLY_TO', 'PRIVACY_INBOUND_DOMAIN']
    .some((name) => env[name] !== undefined)) {
    const sender = brokerSender();
    if (!sender || !sender.from.trim() || /[\r\n]/.test(sender.from) ||
        (sender.replyTo !== undefined && !emailAddress.test(sender.replyTo)))
      error('broker-sender', 'Broker-E-Mails brauchen PRIVACY_FROM und einen gültigen Rückkanal.');
    if (!gateway && !apiKey.test(env.RESEND_API_KEY ?? ''))
      error('broker-key', 'Der direkte Broker-Versand braucht RESEND_API_KEY.');
  } else {
    warning('broker-off', 'Broker-Versand per Resend ist für den zentralen Betrieb unkonfiguriert.');
  }

  const mailKeys = [env.PRIVACY_ACCOUNT_RESEND_KEY, env.PRIVACY_RESEND_INBOUND_KEY, env.RESEND_API_KEY].filter(Boolean);
  if (new Set(mailKeys).size !== mailKeys.length || mailKeys.some((key) =>
    key === env.RESEND_WEBHOOK_SECRET || (gateway && fingerprintKey(key) === env.PRIVACY_DISPATCH_RESEND_SHA256),
  )) error('mail-separation', 'Kontoverifizierung, Broker-Versand und Rückkanäle brauchen getrennte Schlüssel.');
  checkInbound(issues);
}

function checkWorker(error) {
  if (!dispatchClientConfig() || !httpsOrigin(env.PRIVACY_DISPATCH_ORIGIN) ||
      !apiKey.test(env.RESEND_API_KEY ?? ''))
    error('dispatch-worker', 'Der Versandworker braucht eine HTTPS-Herkunft, eigene Zugangsdaten und RESEND_API_KEY.');
  for (const name of [
    'PRIVACY_DATA', 'PRIVACY_DISPATCH_KEYS', 'PRIVACY_DISPATCH_RESEND_SHA256',
    'PRIVACY_ACCOUNT_RESEND_KEY', 'RESEND_WEBHOOK_SECRET', 'PRIVACY_RESEND_INBOUND_KEY',
    'PRIVACY_PARTNER_KEYS', 'PRIVACY_DRP_PRIVATE_KEY',
  ]) {
    if (env[name] !== undefined)
      error('worker-trust-boundary', `${name} gehört in die zentrale Vertrauenszone.`);
  }
}

function main() {
  let role, json;
  try {
    ({ values: { role, json } } = parseArgs({ options: {
      role: { type: 'string', default: 'central' },
      json: { type: 'boolean', default: false },
    } }));
    if (!['central', 'broker-worker'].includes(role)) throw new Error();
  } catch {
    console.error('Aufruf: node services/production-check.js [--role central|broker-worker] [--json]');
    return 2;
  }

  const errors = [], warnings = [];
  const error = (code, message) => errors.push({ code, message });
  const warning = (code, message) => warnings.push({ code, message });
  if (Number(process.versions.node.split('.')[0]) < 24)
    error('node-version', 'Für den Betrieb ist Node.js ab Version 24 erforderlich.');
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    error('tls-disabled', 'Die TLS-Zertifikatsprüfung muss aktiv sein.');
  if (role === 'central') checkCentral({ error, warning });
  else checkWorker(error);

  const ok = errors.length === 0;
  if (json) console.log(JSON.stringify({ role, ok, errors, warnings }, null, 2));
  else {
    for (const { message } of warnings) console.warn(`Hinweis · ${message}`);
    for (const { message } of errors) console.error(`Fehler · ${message}`);
    if (ok) console.log('Lokale Produktionskonfiguration geprüft.');
  }
  return ok ? 0 : 1;
}

process.exitCode = main();
