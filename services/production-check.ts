import { createPrivateKey } from 'node:crypto';
import { accessSync, constants, lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  brokerSender,
  dispatchClientConfig,
  dispatchGatewayConfig,
  fingerprintKey,
  remoteBrokerDelivery,
} from './dispatch-config.ts';
import { isRestoreQuarantined, restoreQuarantineMessage } from './restore-guard.ts';

type Issue = { code: string; message: string };
type ReportIssue = (code: string, message: string) => void;
type Checks = { error: ReportIssue; warning: ReportIssue };

const env = process.env;
const project = fileURLToPath(new URL('../', import.meta.url));
const apiKey = /^[\x21-\x7e]{8,512}$/;
const emailAddress = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const emailDomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const mailCopyRetentionSetting = 'PRIVACY_MAIL_COPY_RETENTION_DAYS';
export const containerRoles = ['api', 'scheduler', 'account-mail', 'dispatch-api', 'drp', 'broker-replies', 'broker-worker'];

export function mailCopyRetentionDays(raw = env[mailCopyRetentionSetting]) {
  if (raw === undefined) return null;
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,3}$/.test(raw) || Number(raw) > 3650)
    throw new RangeError(`${mailCopyRetentionSetting} muss eine ganze Zahl zwischen 1 und 3650 sein.`);
  return Number(raw);
}

function httpsOrigin(value: string | undefined) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.href === `${url.origin}/`;
  } catch {
    return false;
  }
}

function checkRuntime({ error, warning }: Checks) {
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
    const databaseFiles = [database, ...sidecars].filter(value => value !== undefined);
    if (databaseFiles.length && (!database || databaseFiles.some((file) =>
      !file.isFile() || (file.mode & 0o733) !== 0o600 || (uid !== undefined && file.uid !== uid),
    ))) error('runtime-database', 'SQLite-Dateien müssen dem Dienst gehören und private Schreibrechte haben.');
    else if (databaseFiles.some((file) => file.mode & 0o044))
      warning('runtime-database-mode', 'Für SQLite-Dateien wird im privaten Ordner zusätzlich Modus 0600 empfohlen.');
    if (database?.isFile() && key?.isFile()) {
      const state = new DatabaseSync(join(location, 'workspace.sqlite'), { readOnly: true });
      try {
        state.exec('PRAGMA busy_timeout=2000');
        if (isRestoreQuarantined(state)) error('restore-quarantine', restoreQuarantineMessage);
      } finally {
        state.close();
      }
    }
    if (!key && !database) warning('runtime-empty', 'Der Dienst initialisiert ein neues Laufzeitverzeichnis.');
  } catch {
    error('runtime-access', 'Der Dienst muss das Laufzeitverzeichnis und dessen Dateien erreichen können.');
  }
}

function checkPorts(error: ReportIssue) {
  const ports = new Set();
  const configured: [string, number][] = [['PORT', 4387], ['MAILBOX_PORT', 4388]];
  if (remoteBrokerDelivery()) configured.push(['PRIVACY_DISPATCH_PORT', 4389]);
  for (const [name, fallback] of configured) {
    const port = Number(env[name] || fallback);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      error('invalid-port', `${name} muss eine feste Portnummer zwischen 1 und 65535 sein.`);
    else if (ports.has(port)) error('port-collision', `${name} kollidiert mit einem anderen Loopback-Dienst.`);
    else ports.add(port);
  }
}

function checkInbound({ error, warning, requireWebhook = true }: Checks & { requireWebhook?: boolean }) {
  if (env.PRIVACY_INBOUND_DOMAIN && !emailDomain.test(env.PRIVACY_INBOUND_DOMAIN))
    error('inbound-domain', 'PRIVACY_INBOUND_DOMAIN muss ein Domainname für die Antwortadressen sein.');
  if ((requireWebhook && env.PRIVACY_INBOUND_DOMAIN) || env.RESEND_WEBHOOK_SECRET !== undefined) {
    const secret = env.RESEND_WEBHOOK_SECRET ?? '';
    if (!/^whsec_[A-Za-z0-9+/_-]+={0,2}$/.test(secret) || Buffer.from(secret.slice(6), 'base64').length < 16)
      error('webhook-key', 'RESEND_WEBHOOK_SECRET braucht einen gültigen Signaturschlüssel des Webhooks.');
  }
  if (env.PRIVACY_RESEND_INBOUND_KEY !== undefined || env.PRIVACY_INBOUND_RULES !== undefined) {
    if (!env.PRIVACY_INBOUND_DOMAIN || !apiKey.test(env.PRIVACY_RESEND_INBOUND_KEY ?? ''))
      error('inbound-key', 'Der Antwortworker braucht PRIVACY_RESEND_INBOUND_KEY und eine eingehende Antwortdomain.');
    try {
      const { validUntil, rules } = JSON.parse(env.PRIVACY_INBOUND_RULES ?? 'null');
      if (typeof validUntil !== 'string' || !(Date.parse(validUntil) > Date.now()) ||
          !Array.isArray(rules) || !rules.length) throw new Error();
    } catch {
      error('inbound-rules', 'PRIVACY_INBOUND_RULES braucht eine künftige Gültigkeit und mindestens eine Regel.');
    }
  } else if (env.PRIVACY_INBOUND_DOMAIN) {
    warning('inbound-manual', 'Antworten landen ohne konfigurierte Regeln zur Prüfung im Dienstposteingang.');
  }
}

function accountMailSenderConfigured() {
  return (env.PRIVACY_ACCOUNT_FROM?.length ?? 0) <= 200 && emailAddress.test(env.PRIVACY_ACCOUNT_FROM ?? '');
}

function checkBrokerSender(error: ReportIssue) {
  const sender = brokerSender();
  if (!sender || !sender.from.trim() || /[\r\n]/.test(sender.from) ||
      (sender.replyTo !== undefined && !emailAddress.test(sender.replyTo)) ||
      (sender.inboundDomain !== undefined && !emailDomain.test(sender.inboundDomain)))
    error('broker-sender', 'Broker-E-Mails brauchen PRIVACY_FROM und einen gültigen Rückkanal.');
}

function checkCentral(issues: Checks) {
  const { error, warning } = issues;
  checkRuntime(issues);
  checkPorts(error);
  if (!httpsOrigin(env.PRIVACY_PUBLIC_ORIGIN))
    error('public-origin', 'PRIVACY_PUBLIC_ORIGIN muss eine HTTPS-Herkunft ohne Pfad sein.');
  if (!accountMailSenderConfigured() || !apiKey.test(env.PRIVACY_ACCOUNT_RESEND_KEY ?? ''))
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
    checkBrokerSender(error);
    if (!gateway && !apiKey.test(env.RESEND_API_KEY ?? ''))
      error('broker-key', 'Der direkte Broker-Versand braucht RESEND_API_KEY.');
  } else {
    warning('broker-off', 'Broker-Versand per Resend ist für den zentralen Betrieb unkonfiguriert.');
  }

  const mailKeys = [env.PRIVACY_ACCOUNT_RESEND_KEY, env.PRIVACY_RESEND_INBOUND_KEY, env.RESEND_API_KEY].filter(value => value !== undefined);
  if (new Set(mailKeys).size !== mailKeys.length || mailKeys.some((key) =>
    key === env.RESEND_WEBHOOK_SECRET || (gateway && fingerprintKey(key) === env.PRIVACY_DISPATCH_RESEND_SHA256),
  )) error('mail-separation', 'Kontoverifizierung, Broker-Versand und Rückkanäle brauchen getrennte Schlüssel.');
  checkInbound(issues);
}

function checkWorker(error: ReportIssue) {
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

function checkContainerRole(role: string, issues: Checks) {
  const { error } = issues;
  if (env.PRIVACY_DEPLOYMENT !== 'production')
    error('deployment-mode', 'Container-Dienstrollen brauchen PRIVACY_DEPLOYMENT=production.');
  if (env.PRIVACY_CONTAINER_BIND !== undefined &&
      (!['api', 'dispatch-api'].includes(role) || env.PRIVACY_CONTAINER_BIND !== '0.0.0.0'))
    error('container-bind', 'Die Container-Bind-Adresse ist nur für die HTTP-Dienste vorgesehen.');
  if (role === 'broker-worker') return checkWorker(error);
  checkRuntime(issues);
  const secretOwners = {
    PRIVACY_ACCOUNT_RESEND_KEY: 'account-mail',
    PRIVACY_DISPATCH_KEYS: 'dispatch-api',
    PRIVACY_DISPATCH_WORKER_TOKEN: 'broker-worker',
    RESEND_API_KEY: 'broker-worker',
    RESEND_WEBHOOK_SECRET: 'api',
    PRIVACY_PARTNER_KEYS: 'api',
    PRIVACY_RESEND_INBOUND_KEY: 'broker-replies',
  };
  for (const [name, owner] of Object.entries(secretOwners)) {
    if (role !== owner && env[name] !== undefined)
      error('role-secret-boundary', `${name} gehört ausschließlich in die Dienstrolle ${owner}.`);
  }
  if (role === 'api' || role === 'dispatch-api') {
    const port = Number(role === 'api' ? env.PORT || 4387 : env.PRIVACY_DISPATCH_PORT || 4389);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      error('invalid-port', 'Der HTTP-Dienst braucht eine feste Portnummer zwischen 1 und 65535.');
  }
  if (role === 'api') {
    if (!httpsOrigin(env.PRIVACY_PUBLIC_ORIGIN))
      error('public-origin', 'PRIVACY_PUBLIC_ORIGIN muss eine HTTPS-Herkunft ohne Pfad sein.');
    if (env.PRIVACY_ACCOUNT_MAIL_WORKER !== '1' || !accountMailSenderConfigured())
      error('account-mail-queue', 'Die API braucht den Absender und eine separat betriebene Konto-Mail-Warteschlange.');
    checkInbound(issues);
  }
  if (role === 'account-mail' && (!accountMailSenderConfigured() || !apiKey.test(env.PRIVACY_ACCOUNT_RESEND_KEY ?? '')))
    error('account-mail', 'Kontomails brauchen einen gültigen Absender und ihren eigenen Resend-Schlüssel.');
  if (role === 'dispatch-api') {
    if (!dispatchGatewayConfig()) error('dispatch-gateway', 'Dispatch braucht eigene Worker-Token und den Versand-Schlüsselfingerabdruck.');
    checkBrokerSender(error);
  }
  if (['api', 'scheduler'].includes(role) && env.PRIVACY_DISPATCH_ENABLED === '1') checkBrokerSender(error);
  if (role === 'broker-replies') {
    if (!env.PRIVACY_RESEND_INBOUND_KEY || !env.PRIVACY_INBOUND_RULES)
      error('inbound-worker', 'Der Antwortworker braucht eigene Zugangsdaten und gültige Antwortregeln.');
    checkInbound({ ...issues, requireWebhook: false });
  }
  if (role === 'drp') {
    try {
      if (!env.PRIVACY_DRP_PRIVATE_KEY) throw new Error();
      const { type, asymmetricKeyType } = createPrivateKey(env.PRIVACY_DRP_PRIVATE_KEY);
      if (type !== 'private' || asymmetricKeyType !== 'ed25519' || !env.PRIVACY_DRP_AGENT_ID || !env.PRIVACY_DRP_PARTNERS) throw new Error();
    } catch {
      error('partner-credentials', 'Der DRP-Dienst braucht eigene Partnerdaten und einen privaten Signaturschlüssel.');
    }
  }
}

export function productionConfiguration(role: string, container = false) {
  const errors: Issue[] = [], warnings: Issue[] = [];
  const error: ReportIssue = (code, message) => errors.push({ code, message });
  const warning: ReportIssue = (code, message) => warnings.push({ code, message });
  if (env[mailCopyRetentionSetting] !== undefined && role !== (container ? 'scheduler' : 'central')) {
    error('mail-copy-retention-role', `${mailCopyRetentionSetting} gehört ausschließlich in die Konfiguration des Kalenderdienstes.`);
  } else {
    try { mailCopyRetentionDays(); }
    catch (issue) {
      if (!(issue instanceof RangeError)) throw issue;
      error('mail-copy-retention-days', issue.message);
    }
  }
  if (errors.length) return { role, ok: false, errors, warnings };
  if (Number(process.versions.node.split('.')[0]) < 24)
    error('node-version', 'Für den Betrieb ist Node.js ab Version 24 erforderlich.');
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    error('tls-disabled', 'Die TLS-Zertifikatsprüfung muss aktiv sein.');
  if (container && containerRoles.includes(role)) checkContainerRole(role, { error, warning });
  else if (!container && role === 'central') checkCentral({ error, warning });
  else if (!container && role === 'broker-worker') checkWorker(error);
  else error('role', 'Unbekannte Dienstrolle.');
  return { role, ok: errors.length === 0, errors, warnings };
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
    console.error('Aufruf: node services/production-check.ts [--role central|broker-worker] [--json]');
    return 2;
  }

  const summary = productionConfiguration(role);
  const { ok, errors, warnings } = summary;
  if (json) console.log(JSON.stringify(summary, null, 2));
  else {
    for (const { message } of warnings) console.warn(`Hinweis · ${message}`);
    for (const { message } of errors) console.error(`Fehler · ${message}`);
    if (ok) console.log('Lokale Produktionskonfiguration geprüft.');
  }
  return ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
