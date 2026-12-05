import type { DatabaseSync } from 'node:sqlite';

export const restoreQuarantineTable = 'restored_workspace_quarantine';
export const restoreQuarantineMessage = 'Dieser wiederhergestellte Bestand ist zur Offline-Prüfung gesperrt.';

export function isRestoreQuarantined(db: Pick<DatabaseSync, 'prepare'>) {
  return !!db.prepare('SELECT 1 FROM sqlite_schema WHERE name=? COLLATE NOCASE').get(restoreQuarantineTable);
}

export function requireRunnableWorkspace(db: Pick<DatabaseSync, 'prepare'>) {
  if (isRestoreQuarantined(db))
    throw Object.assign(new Error(restoreQuarantineMessage), { code: 'RESTORE_QUARANTINE' });
}
