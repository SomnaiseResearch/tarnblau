import type { FormRecipe, RecipeDeclaration, RecipeValue } from '@tarnblau/catalog';

/** What the robot does to a page. The browser implementation lives in browser.ts; tests use a fake. */
export interface FormDriver {
  open(url: string): Promise<void>;
  /** Whether the page shows a captcha or a similar challenge: those are for a person, never for the robot. */
  hasCaptcha(): Promise<boolean>;
  fill(selector: string, value: string): Promise<void>;
  check(selector: string): Promise<void>;
  select(selector: string, option: string): Promise<void>;
  click(selector: string): Promise<void>;
  /**
   * Clicks the submit control and waits for the form's answer: the first non-GET response whose URL contains
   * `responsePart`, or the page settling when there is none. Returns that response's status.
   */
  submit(selector: string, responsePart: string | undefined): Promise<{ status: number | null }>;
  visibleText(): Promise<string>;
}

export interface RunInput {
  recipe: FormRecipe;
  values: Partial<Record<RecipeValue, string>>;
  /** Statements the person confirmed for this request; the robot ticks no others. */
  declarations: RecipeDeclaration[];
  /** The person's answers to the recipe's questions, by question. */
  answers: Record<string, string>;
  /** Fill in everything but do not submit (recipe checks). */
  dryRun?: boolean;
}

export type RunResult =
  | { status: 'submitted'; confirmation: string; responseStatus: number | null; filled: string[] }
  | { status: 'dry-run'; filled: string[] }
  | {
      status: 'needs-person';
      reason: 'captcha' | 'robots' | 'missing-value' | 'missing-declaration' | 'missing-answer';
      detail?: string;
    }
  | { status: 'failed'; reason: 'step-failed' | 'not-confirmed'; detail?: string; step?: number };

/** At most this much of the page after submitting is kept as the broker's confirmation. */
const CONFIRMATION_CHARS = 1500;

/**
 * Runs a recipe. Nothing is typed before every value, statement and answer it needs is there, and nothing is submitted
 * while a captcha shows. A submission counts only if the form's answer or the confirmation text says it went through.
 */
export async function runRecipe(driver: FormDriver, input: RunInput): Promise<RunResult> {
  const { recipe } = input;
  for (const step of recipe.steps) {
    if (step.action === 'fill' && !input.values[step.value]?.trim()) {
      return { status: 'needs-person', reason: 'missing-value', detail: step.value };
    }
    if (step.action === 'declare' && !input.declarations.includes(step.declaration)) {
      return { status: 'needs-person', reason: 'missing-declaration', detail: step.declaration };
    }
    if (step.action === 'ask' && !step.options.some((option) => option.value === input.answers[step.question])) {
      return { status: 'needs-person', reason: 'missing-answer', detail: step.question };
    }
  }
  await driver.open(recipe.url);
  if (await driver.hasCaptcha()) return { status: 'needs-person', reason: 'captcha' };
  const filled: string[] = [];
  for (const [index, step] of recipe.steps.entries()) {
    try {
      switch (step.action) {
        case 'fill':
          await driver.fill(step.selector, input.values[step.value]!);
          filled.push(step.value);
          break;
        case 'choose':
          await driver.check(step.selector);
          break;
        case 'declare':
          await driver.check(step.selector);
          filled.push(`declaration:${step.declaration}`);
          break;
        case 'select':
          await driver.select(step.selector, step.option);
          break;
        case 'ask':
          await driver.select(step.selector, input.answers[step.question]!);
          filled.push(`answer:${step.question}`);
          break;
        case 'click':
          await driver.click(step.selector);
          break;
        case 'submit': {
          if (await driver.hasCaptcha()) return { status: 'needs-person', reason: 'captcha' };
          if (input.dryRun) return { status: 'dry-run', filled };
          const { status } = await driver.submit(step.selector, recipe.success.response);
          const text = await driver.visibleText();
          const responseOk = recipe.success.response ? status !== null && status >= 200 && status < 300 : true;
          const found = recipe.success.text.find((expected) => text.toLowerCase().includes(expected.toLowerCase()));
          const textOk = recipe.success.text.length ? Boolean(found) : true;
          if (!responseOk || !textOk) {
            return { status: 'failed', reason: 'not-confirmed', detail: `response ${status ?? 'none'}` };
          }
          return { status: 'submitted', confirmation: excerpt(text, found), responseStatus: status, filled };
        }
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message.split('\n')[0]!.slice(0, 200) : 'unknown';
      return { status: 'failed', reason: 'step-failed', step: index, detail };
    }
  }
  return { status: 'failed', reason: 'step-failed', detail: 'no submit step' };
}

/** The confirmation around the expected text, or the start of the page. */
function excerpt(text: string, found: string | undefined): string {
  const clean = text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!found) return clean.slice(0, CONFIRMATION_CHARS);
  const at = clean.toLowerCase().indexOf(found.toLowerCase());
  const start = Math.max(0, at - CONFIRMATION_CHARS / 3);
  return clean.slice(start, start + CONFIRMATION_CHARS);
}
