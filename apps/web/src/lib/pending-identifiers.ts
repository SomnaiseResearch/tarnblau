/** What a person typed into the add forms of the details step without pressing their add buttons. */
export interface TypedDetails {
  email: string;
  work: boolean;
  phone: string;
  address: { street: string; postalCode: string; city: string };
}

export type PendingIdentifier =
  | { kind: 'email' | 'workEmail' | 'phone'; value: string }
  | { kind: 'address'; value: { street: string; postalCode: string; city: string; country: string } };

/**
 * The entries "Next" saves before it moves on, so typed details are not lost. An address needs a street and a
 * town; one with only some of its fields filled is reported instead of being saved or dropped.
 */
export function pendingIdentifiers(
  typed: TypedDetails,
  country: string,
): { entries: PendingIdentifier[]; incompleteAddress: boolean } {
  const entries: PendingIdentifier[] = [];
  const email = typed.email.trim();
  if (email) entries.push({ kind: typed.work ? 'workEmail' : 'email', value: email });
  const street = typed.address.street.trim();
  const postalCode = typed.address.postalCode.trim();
  const city = typed.address.city.trim();
  if (street && city) entries.push({ kind: 'address', value: { street, postalCode, city, country } });
  const phone = typed.phone.trim();
  if (phone) entries.push({ kind: 'phone', value: phone });
  const incompleteAddress = Boolean(street || postalCode || city) && !(street && city);
  return { entries, incompleteAddress };
}
