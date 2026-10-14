import { describe, expect, it } from 'vitest';

import { readingCounts, verifiableResultId, visitProgress } from './visit-progress';
import { VisitItem, VisitItemResult } from './visits.models';

function item(status: VisitItem['status'], result?: VisitItemResult | null): VisitItem {
  return {
    _id: `item-${status}`,
    visit: 'v1',
    test: {
      _id: 't1',
      name: 'Complete Blood Count',
      code: 'CBC',
      sampleType: 'blood',
      turnaroundTime: 4,
    },
    status,
    price: 65,
    result: result ?? null,
  };
}

describe('visit progress', () => {
  it('counts each test at the step it is waiting on', () => {
    expect(
      visitProgress([
        item('pending'),
        item('pending'),
        item('sample_collected'),
        item('in_progress'),
        item('resulted'),
        item('verified'),
      ]),
    ).toEqual({ awaitingSample: 2, awaitingResult: 2, awaitingVerification: 1, verified: 1 });
    expect(visitProgress([])).toEqual({
      awaitingSample: 0,
      awaitingResult: 0,
      awaitingVerification: 0,
      verified: 0,
    });
  });
});

describe('what can be signed off', () => {
  it('addresses an entered result by the RESULT id', () => {
    expect(verifiableResultId(item('resulted', { _id: 'r1', status: 'resulted' }))).toBe('r1');
    // An amended result is signed off again.
    expect(verifiableResultId(item('resulted', { _id: 'r2', status: 'amended' }))).toBe('r2');
  });

  it('refuses what the server would refuse', () => {
    expect(verifiableResultId(item('resulted', { _id: 'r1', status: 'pending' }))).toBeNull();
    expect(verifiableResultId(item('verified', { _id: 'r1', status: 'verified' }))).toBeNull();
    expect(verifiableResultId(item('sample_collected', { _id: 'r1', status: 'resulted' }))).toBeNull();
    // No id to address, so no button.
    expect(verifiableResultId(item('resulted', { status: 'resulted' }))).toBeNull();
    expect(verifiableResultId(item('resulted'))).toBeNull();
  });
});

describe('reading counts', () => {
  it('counts critical readings apart from the other out-of-range ones', () => {
    const counts = readingCounts(
      item('resulted', {
        _id: 'r1',
        status: 'resulted',
        items: [
          { parameter: 'p1', value: '5.2', flag: 'critical_low' },
          { parameter: 'p2', value: '11', flag: 'high' },
          { parameter: 'p3', value: '2.1', flag: 'low' },
          { parameter: 'p4', value: '7', flag: 'normal' },
          { parameter: 'p5', value: 'negative', flag: 'negative' },
        ],
      }),
    );
    expect(counts).toEqual({ abnormal: 2, critical: 1 });
  });

  it('is zero for a test with no result', () => {
    expect(readingCounts(item('pending'))).toEqual({ abnormal: 0, critical: 0 });
  });
});
