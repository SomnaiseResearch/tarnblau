import type { Broker, FormRecipe, RecipeValue } from '@tarnblau/catalog';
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
 * Whether the robot files without anybody at hand: a form that makes the sender tick a statement (such as having read
 * the privacy notice) or answer a question only the person can answer needs the person, and the robot never asks.
 */
export function unattended(recipe: FormRecipe): boolean {
  return !recipe.steps.some((step) => step.action === 'declare' || step.action === 'ask');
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
