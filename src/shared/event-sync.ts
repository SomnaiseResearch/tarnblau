export const eventSyncHeader = 'X-Privacy-Event-Cursor';
export const eventSyncVersion = 1;

export interface EventSync {
  version: typeof eventSyncVersion;
  kind: 'full' | 'delta';
  cursor: string;
}

export type DashboardEvent = {
  id: number;
  caseId: string | null;
  kind: string;
  at: string;
  detail: string;
};
