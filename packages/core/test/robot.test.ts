import type { FormRecipe } from '@tarnblau/catalog';
import { describe, expect, it } from 'vitest';
import { recipeKinds, recipeStatements, robotBlocker, unattended } from '../src/index.ts';
import { broker, subject } from './fixtures.ts';

const workRecipe: FormRecipe = {
  url: 'https://b2b.example/opt-out',
  hosts: ['b2b.example'],
  replies: 'person',
  steps: [
    { action: 'fill', selector: '#email', value: 'workEmail' },
    { action: 'fill', selector: '#text', value: 'request.text' },
    { action: 'submit', selector: 'button' },
  ],
  success: { text: ['Thank you'] },
  checkedAt: '2026-12-09',
};

const b2b = broker({
  id: 'b2b',
  removal: { identifiers: ['workEmail'], formUrl: 'https://b2b.example/opt-out', formRecipe: workRecipe },
} as Parameters<typeof broker>[0]);

describe('form robot', () => {
  it('counts a work e-mail as the detail it reveals', () => {
    expect(recipeKinds(workRecipe)).toEqual(['workEmail']);
  });

  it('files with a verified work e-mail and only then', () => {
    expect(robotBlocker(b2b, subject)).toBe('detail-missing');
    const withWork = {
      ...subject,
      identifiers: [
        ...subject.identifiers,
        { id: 'w1', kind: 'workEmail' as const, value: 'mika@firma.example', verified: true },
      ],
    };
    expect(robotBlocker(b2b, withWork)).toBeNull();
    const unverified = {
      ...subject,
      identifiers: [
        ...subject.identifiers,
        { id: 'w1', kind: 'workEmail' as const, value: 'mika@firma.example', verified: false },
      ],
    };
    expect(robotBlocker(b2b, unverified)).toBe('detail-missing');
  });

  it('never types a work e-mail the broker does not ask for', () => {
    const privateOnly = broker({
      id: 'private-only',
      removal: { identifiers: ['name', 'email'], formUrl: 'https://b2b.example/opt-out', formRecipe: workRecipe },
    } as Parameters<typeof broker>[0]);
    const withWork = {
      ...subject,
      identifiers: [
        ...subject.identifiers,
        { id: 'w1', kind: 'workEmail' as const, value: 'mika@firma.example', verified: true },
      ],
    };
    expect(robotBlocker(privateOnly, withWork)).toBe('detail-not-shared');
  });

  it('runs a form with statements unattended and names exactly those, but never one with a question for the person', () => {
    const declaring: FormRecipe = {
      ...workRecipe,
      steps: [
        workRecipe.steps[0]!,
        { action: 'declare', selector: '#ds', declaration: 'privacy-notice-read' },
        { action: 'declare', selector: '#ok', declaration: 'data-accurate' },
        { action: 'declare', selector: '#ds2', declaration: 'privacy-notice-read' },
        workRecipe.steps.at(-1)!,
      ],
    };
    expect(unattended(declaring)).toBe(true);
    expect(recipeStatements(declaring)).toEqual(['privacy-notice-read', 'data-accurate']);
    expect(recipeStatements(workRecipe)).toEqual([]);
    const asking: FormRecipe = {
      ...workRecipe,
      steps: [
        {
          action: 'ask',
          selector: '#anrede',
          question: 'salutation',
          options: [
            { value: 'Frau', label: { de: 'Frau', en: 'Ms' } },
            { value: 'Herr', label: { de: 'Herr', en: 'Mr' } },
          ],
        },
        ...workRecipe.steps,
      ],
    };
    expect(unattended(asking)).toBe(false);
  });
});
