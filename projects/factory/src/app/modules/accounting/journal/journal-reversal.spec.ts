import { describe, expect, it } from 'vitest';

import { canReverseByHand } from '../data-access/accounting.models';

/**
 * Which journal entries offer *Reverse*.
 *
 * The server refuses to reverse an entry a document wrote
 * (`entryOwnedByDocument`): undoing a transfer's or an invoice's entry from the
 * journal left that document saying `posted` while its books said otherwise,
 * and the document's own reversal then failed half-way. A button the server
 * refuses teaches the user the app is broken, so the screen hides it.
 *
 * The case a flag alone would miss is pinned here too: rows written before
 * `ownedByDocument` existed carry no flag, and are recognised by their module
 * source.
 */
describe('canReverseByHand', () => {
  const typed = { entryStatus: 'posted', source: 'manual' } as const;

  it('offers Reverse on a posted entry a person typed', () => {
    expect(canReverseByHand(typed)).toBe(true);
  });

  it('never on a draft, nor on an entry already reversed', () => {
    expect(canReverseByHand({ ...typed, entryStatus: 'draft' })).toBe(false);
    expect(canReverseByHand({ ...typed, entryStatus: 'reversed' })).toBe(false);
  });

  it('never on an entry a document wrote', () => {
    expect(canReverseByHand({ ...typed, ownedByDocument: true })).toBe(false);
  });

  it('never on a payroll or inventory entry written before the flag existed', () => {
    expect(canReverseByHand({ entryStatus: 'posted', source: 'payroll' })).toBe(false);
    expect(canReverseByHand({ entryStatus: 'posted', source: 'inventory' })).toBe(false);
  });

  it('and a reversal a person made stays reversible like any typed entry', () => {
    expect(canReverseByHand({ entryStatus: 'posted', source: 'reversal' })).toBe(true);
  });

  it('offers nothing for no entry', () => {
    expect(canReverseByHand(null)).toBe(false);
    expect(canReverseByHand(undefined)).toBe(false);
  });
});
