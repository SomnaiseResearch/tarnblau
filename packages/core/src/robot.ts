import type { Broker, FormRecipe, RecipeDeclaration, RecipeValue } from '@tarnblau/catalog';
import { detailKindsFor, type Subject } from './planning.ts';

/** Which profile detail a robot value reveals; service values reveal none. */
export const VALUE_KINDS: Partial<Record<RecipeValue, string>> = {
  'name.given': 'name',
  'name.family': 'name',
  'name.full': 'name',
  email: 'email',
  workEmail: 'workEmail',
  phone: 'phone',
  birthDate: 'birthDate',
  'address.street': 'address',
  'address.postalCode': 'address',
  'address.city': 'address',
  'address.country': 'address',
  'address.full': 'address',
};

/** The profile details a recipe would reveal, as detail kinds. */
export function recipeKinds(recipe: FormRecipe): string[] {
  const kinds = recipe.steps.flatMap((step) => (step.action === 'fill' ? [VALUE_KINDS[step.value]] : []));
  return [...new Set(kinds.filter((kind): kind is string => Boolean(kind)))];
}

/**
 * Whether the robot files without anybody at hand: a question only the person can answer (a salutation, say) needs
 * the person, and the robot never asks. The statements a form makes the sender tick are covered by the authorisation
 * that allows unattended forms (`recipeStatements`), which the engine checks before every filing.
 */
export function unattended(recipe: FormRecipe): boolean {
  return !recipe.steps.some((step) => step.action === 'ask');
}

/**
 * The statements a recipe ticks. The authorisation that covers unattended forms (from version 2026-12-9) lets the
 * service confirm exactly these: that it acts with the person's authorisation, that the person's details are accurate
 * (the person confirms that in the authorisation) and that the privacy notice the form refers to was taken note of.
 */
export function recipeStatements(recipe: FormRecipe): RecipeDeclaration[] {
  return [...new Set(recipe.steps.flatMap((step) => (step.action === 'declare' ? [step.declaration] : [])))];
}

/**
 * Whether the robot may file with this broker for this person: a recipe that runs unattended, agents not refused, and
 * every detail the form asks for is one the broker documents as needed or the person switched on (as for e-mail
 * letters). Returns the reason it may not, or null.
 */
export function robotBlocker(broker: Broker | undefined, subject: Subject | null): string | null {
  const recipe = broker?.removal.formRecipe;
  if (!broker || !recipe) return 'no-recipe';
  if (broker.removal.agents === 'not-accepted' || broker.status !== 'active') return 'agents-refused';
  if (!unattended(recipe)) return 'needs-person';
  if (!subject) return 'no-profile';
  const shared = new Set<string>(['name', ...detailKindsFor(broker, subject.optionalKinds ?? []).sent]);
  for (const kind of recipeKinds(recipe)) {
    if (!shared.has(kind)) return 'detail-not-shared';
    if (kind === 'birthDate' && !subject.birthDate) return 'detail-missing';
    if (kind !== 'name' && kind !== 'birthDate' && !subject.identifiers.some((id) => id.kind === kind && id.verified)) {
      return 'detail-missing';
    }
  }
  return null;
}
