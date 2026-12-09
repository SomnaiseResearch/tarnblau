import { describe, expect, it } from 'vitest';
import {
  brokerById,
  brokerSchema,
  brokers,
  brokersFor,
  coversResident,
  formRecipeSchema,
  jurisdictionsFor,
} from '../src/index.ts';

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

  it('tells brokers about private persons from those about people at work', () => {
    const audience = (id: string) => brokers.find((broker) => broker.id === id)?.audience;
    // A phone book and an address trader hold data about private persons ...
    expect(audience('dastelefonbuch')).toBe('consumers');
    expect(audience('schober')).toBe('consumers');
    expect(audience('schufa-de')).toBe('consumers');
    // ... a business directory, a sales contact database and a directory of doctors only about people at work.
    expect(audience('gelbeseiten-de')).toBe('professionals');
    expect(audience('cognism')).toBe('professionals');
    expect(audience('arzt-auskunft-de')).toBe('professionals');
    expect(audience('creditreform-de')).toBe('professionals');
  });

  it('lets a recipe answer to the person at their work address when its page confirms the removal', () => {
    const recipe = {
      url: 'https://b2b.example/opt-out',
      hosts: ['b2b.example'],
      replies: 'person',
      outcome: 'deleted',
      steps: [
        { action: 'fill', selector: '#email', value: 'workEmail' },
        { action: 'submit', selector: 'button' },
      ],
      success: { text: ['You are removed'] },
      checkedAt: '2026-12-09',
    };
    expect(formRecipeSchema.safeParse(recipe).success).toBe(true);
    const noAddress = {
      ...recipe,
      steps: [{ action: 'fill', selector: '#name', value: 'name.full' }, recipe.steps[1]],
    };
    expect(formRecipeSchema.safeParse(noAddress).success).toBe(false);
    // Replies to the person are never seen by us: the page itself has to confirm the removal.
    const { outcome: _outcome, ...unconfirmed } = recipe;
    expect(formRecipeSchema.safeParse(unconfirmed).success).toBe(false);
    expect(formRecipeSchema.safeParse({ ...recipe, success: { response: '/opt-out' } }).success).toBe(false);
  });
});
