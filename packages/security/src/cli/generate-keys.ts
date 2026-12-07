import { randomBytes } from 'node:crypto';

/**
 * Prints a fresh key set for a new deployment. Store the output in your secret manager or in Docker secrets,
 * never in the repository. Losing FM_MASTER_KEYS makes all stored personal data unreadable.
 *
 * `--mail` prints only the passwords of the optional mail server (Compose profile "mail"), for an existing deployment.
 */
const secret = () => randomBytes(32).toString('base64url');
const mailOnly = process.argv.slice(2).includes('--mail');

if (!mailOnly) {
  const keyId = `k${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`;
  const masterKeys = JSON.stringify({ [keyId]: secret() });

  process.stderr.write('Keep these values secret. Back up FM_MASTER_KEYS separately from database backups.\n');
  process.stdout.write(`FM_MASTER_KEYS='${masterKeys}'\n`);
  process.stdout.write(`FM_MASTER_KEY_ID=${keyId}\n`);
  process.stdout.write(`FM_INDEX_KEY=${secret()}\n`);
  // Shared secret of the services that may call the vault (services/vault); unused without FM_VAULT_URL.
  process.stdout.write(`FM_VAULT_TOKEN=${secret()}\n`);
}
// Logins on the optional mail server: the inbound service reads replies over IMAP, the dispatcher submits over SMTP.
// URL-safe, so they fit into FM_IMAP_URL and FM_SMTP_URL unencoded. Unused without the mail profile.
process.stdout.write(`FM_MAIL_IMAP_PASSWORD=${secret()}\n`);
process.stdout.write(`FM_MAIL_SUBMISSION_PASSWORD=${secret()}\n`);
