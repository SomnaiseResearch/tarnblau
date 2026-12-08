import type { FormRecipe } from '@tarnblau/catalog';
import { describe, expect, it } from 'vitest';
import { type FormDriver, type RunInput, runRecipe } from '../src/run.ts';

const recipe: FormRecipe = {
  url: 'https://broker.example/privacy',
  hosts: ['broker.example'],
  replies: 'us',
  steps: [
    {
      action: 'ask',
      selector: '#salutation',
      question: 'salutation',
      options: [
        { value: 'Frau', label: { de: 'Frau', en: 'Ms' } },
        { value: 'Herr', label: { de: 'Herr', en: 'Mr' } },
      ],
    },
    { action: 'fill', selector: '#name', value: 'name.full' },
    { action: 'fill', selector: '#email', value: 'agent.email' },
    { action: 'choose', selector: '#erasure' },
    { action: 'declare', selector: '#privacy', declaration: 'privacy-notice-read' },
    { action: 'submit', selector: 'button[type=submit]' },
  ],
  success: { response: '/api/submit', text: ['Vielen Dank'] },
  checkedAt: '2026-12-08',
};

function fakeDriver(options: { captcha?: boolean; status?: number | null; text?: string; failOn?: string } = {}) {
  const calls: string[] = [];
  const driver: FormDriver = {
    async open(url) {
      calls.push(`open ${url}`);
    },
    async hasCaptcha() {
      return options.captcha ?? false;
    },
    async fill(selector, value) {
      if (selector === options.failOn) throw new Error(`locator ${selector} not found\nstack`);
      calls.push(`fill ${selector}=${value}`);
    },
    async check(selector) {
      calls.push(`check ${selector}`);
    },
    async select(selector, option) {
      calls.push(`select ${selector}=${option}`);
    },
    async click(selector) {
      calls.push(`click ${selector}`);
    },
    async submit(selector) {
      calls.push(`submit ${selector}`);
      return { status: options.status === undefined ? 200 : options.status };
    },
    async visibleText() {
      return options.text ?? 'Menü\nVielen Dank, Ihre Anfrage ist eingegangen.\nImpressum';
    },
  };
  return { driver, calls };
}

const input = {
  recipe,
  values: { 'name.full': 'Sam Selbst', 'agent.email': 'r-abc@letters.tarnblau.example' },
  declarations: ['privacy-notice-read' as const],
  answers: { salutation: 'Frau' },
};

describe('running a recipe', () => {
  it('fills, ticks only confirmed statements, submits and keeps the confirmation', async () => {
    const { driver, calls } = fakeDriver();
    const result = await runRecipe(driver, input);
    expect(result).toMatchObject({ status: 'submitted', responseStatus: 200 });
    expect(result.status === 'submitted' && result.confirmation).toContain('Vielen Dank');
    expect(calls).toEqual([
      'open https://broker.example/privacy',
      'select #salutation=Frau',
      'fill #name=Sam Selbst',
      'fill #email=r-abc@letters.tarnblau.example',
      'check #erasure',
      'check #privacy',
      'submit button[type=submit]',
    ]);
  });

  it('touches nothing when a value, a statement or an answer is missing', async () => {
    const cases: Array<[Partial<RunInput>, string]> = [
      [{ values: { 'name.full': 'Sam Selbst' } }, 'missing-value'],
      [{ declarations: [] }, 'missing-declaration'],
      [{ answers: { salutation: 'Divers' } }, 'missing-answer'],
    ];
    for (const [change, reason] of cases) {
      const { driver, calls } = fakeDriver();
      expect(await runRecipe(driver, { ...input, ...change })).toMatchObject({ status: 'needs-person', reason });
      expect(calls).toEqual([]);
    }
  });

  it('leaves a captcha to the person and does not count an unconfirmed submission', async () => {
    expect(await runRecipe(fakeDriver({ captcha: true }).driver, input)).toEqual({
      status: 'needs-person',
      reason: 'captcha',
    });
    expect(await runRecipe(fakeDriver({ status: 500 }).driver, input)).toMatchObject({
      status: 'failed',
      reason: 'not-confirmed',
    });
    expect(await runRecipe(fakeDriver({ status: null }).driver, input)).toMatchObject({ reason: 'not-confirmed' });
    expect(await runRecipe(fakeDriver({ text: 'Fehler' }).driver, input)).toMatchObject({ reason: 'not-confirmed' });
  });

  it('reports the step that failed, and stops before submitting in a dry run', async () => {
    expect(await runRecipe(fakeDriver({ failOn: '#email' }).driver, input)).toEqual({
      status: 'failed',
      reason: 'step-failed',
      step: 2,
      detail: 'locator #email not found',
    });
    const { driver, calls } = fakeDriver();
    expect(await runRecipe(driver, { ...input, dryRun: true })).toMatchObject({ status: 'dry-run' });
    expect(calls.some((call) => call.startsWith('submit'))).toBe(false);
  });
});
