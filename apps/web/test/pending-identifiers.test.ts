import { describe, expect, it } from 'vitest';
import { pendingIdentifiers, type TypedDetails } from '../src/lib/pending-identifiers.ts';

const empty: TypedDetails = { email: '', work: false, phone: '', address: { street: '', postalCode: '', city: '' } };

describe('details typed but not added', () => {
  it('saves nothing when the add forms are empty', () => {
    expect(pendingIdentifiers(empty, 'DE')).toEqual({ entries: [], incompleteAddress: false });
  });

  it('saves a complete address with the profile country, trimmed', () => {
    const typed = { ...empty, address: { street: ' Musterweg 1 ', postalCode: '72762', city: 'Reutlingen ' } };
    expect(pendingIdentifiers(typed, 'DE')).toEqual({
      entries: [
        { kind: 'address', value: { street: 'Musterweg 1', postalCode: '72762', city: 'Reutlingen', country: 'DE' } },
      ],
      incompleteAddress: false,
    });
  });

  it('accepts an address without a postal code', () => {
    const typed = { ...empty, address: { street: 'Musterweg 1', postalCode: '', city: 'Reutlingen' } };
    expect(pendingIdentifiers(typed, 'AT').entries).toHaveLength(1);
  });

  it('reports a half-filled address instead of dropping or saving it', () => {
    for (const address of [
      { street: 'Musterweg 1', postalCode: '', city: '' },
      { street: '', postalCode: '72762', city: '' },
      { street: '', postalCode: '', city: 'Reutlingen' },
    ]) {
      expect(pendingIdentifiers({ ...empty, address }, 'DE')).toEqual({ entries: [], incompleteAddress: true });
    }
  });

  it('saves a typed e-mail address, as work address when ticked, and a phone number', () => {
    const typed = { ...empty, email: ' erika@example.org ', work: true, phone: ' +49 151 12345678 ' };
    expect(pendingIdentifiers(typed, 'DE').entries).toEqual([
      { kind: 'workEmail', value: 'erika@example.org' },
      { kind: 'phone', value: '+49 151 12345678' },
    ]);
  });
});
