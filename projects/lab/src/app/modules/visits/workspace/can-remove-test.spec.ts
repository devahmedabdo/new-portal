import { describe, expect, it } from 'vitest';

import { VisitItem, canRemoveTest } from '../data-access/visits.models';

/**
 * A test comes off a visit while nothing has been READ from it.
 *
 * A collected sample used to bar it, which was wrong: one tube serves several
 * analyses, so drawing it says nothing about whether this particular test was
 * wanted — and a test added by mistake became unremovable the moment the
 * phlebotomist pressed Collect.
 */
const item = (over: Partial<VisitItem> = {}): VisitItem =>
  ({ _id: 'i1', status: 'pending', ...over }) as VisitItem;

const others = [item(), item({ _id: 'i2' })];

describe('taking a test off a visit', () => {
  it('is allowed while nothing has been read from it', () => {
    expect(canRemoveTest(item(), others)).toBe(true);
  });

  it('is allowed once the sample has been drawn', () => {
    const drawn = item({ status: 'sample_collected', sample: { collectedAt: '2026-09-19T08:00:00Z' } } as Partial<VisitItem>);
    expect(canRemoveTest(drawn, others)).toBe(true);
  });

  it('is refused once a result has been entered', () => {
    // From here the laboratory has read the analysis, and the reading stays.
    expect(canRemoveTest(item({ result: { status: 'resulted' } } as Partial<VisitItem>), others)).toBe(false);
  });

  it('is refused once it has been verified', () => {
    expect(canRemoveTest(item({ status: 'verified' }), others)).toBe(false);
  });

  it('is refused for the last test on the visit', () => {
    // A visit with no tests is a cancelled one, and cancelling has its own door.
    expect(canRemoveTest(item(), [item()])).toBe(false);
  });
});
