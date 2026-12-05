import { eventSyncVersion } from '../shared/event-sync.ts';
import type { DashboardEvent, EventSync } from '../shared/event-sync.ts';

export function stateEventCursor(state?: { eventSync?: EventSync }) {
  const sync = state?.eventSync;
  return sync?.version === eventSyncVersion && (sync.kind === 'full' || sync.kind === 'delta') &&
    typeof sync.cursor === 'string' && sync.cursor ? sync.cursor : undefined;
}

export function mergeEventHistory(earlier: DashboardEvent[], incoming: DashboardEvent[]) {
  if (!incoming.length) return earlier;
  const result: DashboardEvent[] = [];
  let priorIndex = 0;
  for (const added of incoming) {
    let prior = earlier[priorIndex];
    while (prior && (prior.at > added.at || (prior.at === added.at && prior.id > added.id))) {
      result.push(prior);
      prior = earlier[++priorIndex];
    }
    result.push(added);
  }
  return result.concat(earlier.slice(priorIndex));
}

export function completeWorkspaceDelta<Broker, State extends { events: DashboardEvent[] }>(
  fresh: State, previous: { brokers: Broker[]; events: DashboardEvent[] },
) {
  return { ...fresh, brokers: previous.brokers, events: mergeEventHistory(previous.events, fresh.events) };
}

export function sameWorkspaceCatalog<Broker>(first: Broker[], second: Broker[]) {
  return first === second || JSON.stringify(first) === JSON.stringify(second);
}

export function sameEventHistory(first: DashboardEvent[], second: DashboardEvent[]) {
  return first === second || (first.length === second.length && first.every((event, index) => {
    const other = second[index];
    return other?.id === event.id && other.at === event.at && other.caseId === event.caseId &&
      other.kind === event.kind && other.detail === event.detail;
  }));
}
