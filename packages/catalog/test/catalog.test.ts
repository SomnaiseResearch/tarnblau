import { describe, expect, it } from 'vitest';
import { brokerById, brokerSchema, brokers, brokersFor, coversResident, jurisdictionsFor } from '../src/index.ts';

describe('catalog', () => {
  it('loads valid brokers with unique ids', () => {
    expect(brokers.length).toBeGreaterThan(100);
    expect(new Set(brokers.map((b) => b.id)).size).toBe(brokers.length);
    expect(brokerById.get(brokers[0]!.id)).toBe(brokers[0]);
  });

  it('maps residence countries to jurisdiction tags', () => {
    expect(jurisdictionsFor('DE')).toEqual(['DE', 'EU']);
    expect(jurisdictionsFor('NO')).toEqual(['NO', 'EU']);
    expect(jurisdictionsFor('GB')).toEqual(['GB']);
    expect(jurisdictionsFor('US', { california: true })).toEqual(['US', 'US-CA']);
  });

  it('selects brokers that concern a resident', () => {
    const german = brokersFor('DE');
    expect(german.length).toBeGreaterThan(10);
    expect(german.every((b) => coversResident(b, 'DE') && b.status === 'active')).toBe(true);
  });

  it('rejects inconsistent records', () => {
    const base = structuredClone(brokers.find((b) => b.automation === 'email')!);
    expect(brokerSchema.safeParse(base).success).toBe(true);
    const noEmail = { ...base, removal: { ...base.removal, email: null } };
    expect(brokerSchema.safeParse(noEmail).success).toBe(false);
    const dash = { ...base, summary: { ...base.summary, en: 'A broker — with a dash.' } };
    expect(brokerSchema.safeParse(dash).success).toBe(false);
    const unsourced = { ...base, sources: base.sources.map((s) => ({ ...s, supports: ['exists' as const] })) };
    expect(brokerSchema.safeParse(unsourced).success).toBe(false);
  });
});
