import { randomBytes } from 'node:crypto';

/**
 * Prints a fresh key set for a new deployment. Store the output in your secret manager or in Docker secrets,
 * never in the repository. Losing TB_MASTER_KEYS makes all stored personal data unreadable.
 *
 * `--mail` prints only the password of the optional mail server (Compose profile "mail"), for an existing deployment.
 * Append the output with `npm run --silent keys >> .env`: without --silent, npm adds its own lines to the file.
 */
const secret = () => randomBytes(32).toString('base64url');
const mailOnly = process.argv.slice(2).includes('--mail');

if (!mailOnly) {
  const keyId = `k${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`;
  const masterKeys = JSON.stringify({ [keyId]: secret() });

  process.stderr.write('Keep these values secret. Back up TB_MASTER_KEYS separately from database backups.\n');
  process.stdout.write(`TB_MASTER_KEYS='${masterKeys}'\n`);
  process.stdout.write(`TB_MASTER_KEY_ID=${keyId}\n`);
  process.stdout.write(`TB_INDEX_KEY=${secret()}\n`);
  // Shared secret of the services that may call the vault (services/vault); unused without TB_VAULT_URL.
  process.stdout.write(`TB_VAULT_TOKEN=${secret()}\n`);
}
// Login on the optional mail server, with which the inbound service reads replies over IMAP. URL-safe, so it fits into
// TB_IMAP_URL unencoded. Unused without the mail profile.
process.stdout.write(`TB_MAIL_IMAP_PASSWORD=${secret()}\n`);
