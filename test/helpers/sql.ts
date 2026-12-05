import assert from 'node:assert/strict';
import type { SQLOutputValue } from 'node:sqlite';

export function required<T>(value: T | null | undefined, description = 'Expected a fixture value'): T {
  assert.ok(value !== undefined && value !== null, description);
  return value;
}

type Row = Record<string, SQLOutputValue> | undefined;
export function sqlText(row: Row, column: string): string {
  const value = required(row, 'Expected SQL row for ' + column)[column];
  if (typeof value !== 'string') assert.fail('Expected SQL text column ' + column);
  return value;
}

export function sqlNumber(row: Row, column: string): number {
  const value = required(row, 'Expected SQL row for ' + column)[column];
  if (typeof value !== 'number') assert.fail('Expected SQL number column ' + column);
  return value;
}
