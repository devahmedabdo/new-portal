import { describe, expect, it } from 'vitest';

import { sampleLabels } from '../labels/sample-labels';
import { sampleGroups } from './sample-groups';
import { VisitItem, VisitRow } from './visits.models';

const item = (id: string, code: string, sampleType: string, tubes: string[] = []): VisitItem =>
  ({
    _id: id,
    visit: 'v1',
    status: 'pending',
    price: 10,
    test: { _id: `t-${id}`, name: `${code} name`, code, sampleType, tubes, turnaroundTime: 4 },
  }) as VisitItem;

/**
 * A visit's tubes: one per distinct choice its tests make, a test that accepts
 * several sharing whichever the visit already draws, and a test that names none
 * falling back to its sample type.
 */
describe('sample groups', () => {
  it('draws one tube for the tests that name the same one', () => {
    const groups = sampleGroups([
      item('1', 'CBC', 'blood', ['whole_blood_edta']),
      item('2', 'ALT', 'blood', ['serum']),
      item('3', 'HBA1C', 'blood', ['whole_blood_edta']),
    ]);

    expect(groups.map((group) => group.tube)).toEqual(['whole_blood_edta', 'serum']);
    expect(groups[0].items.map((row) => row.test.code)).toEqual(['CBC', 'HBA1C']);
  });

  it('puts a test that can be run from either into the tube the visit is already drawing', () => {
    // Glucose accepts serum or fluoride plasma; the visit already needs serum.
    const groups = sampleGroups([
      item('1', 'ALT', 'blood', ['serum']),
      item('2', 'GLU', 'blood', ['plasma_fluoride', 'serum']),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].tube).toBe('serum');
    expect(groups[0].items.map((row) => row.test.code)).toEqual(['ALT', 'GLU']);
  });

  it('chooses the tube most of the visit needs, even when the sharing test comes first', () => {
    const groups = sampleGroups([
      item('1', 'GLU', 'blood', ['plasma_fluoride', 'serum']),
      item('2', 'ALT', 'blood', ['serum']),
      item('3', 'AST', 'blood', ['serum']),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].tube).toBe('serum');
  });

  it('keeps the laboratory’s own first choice when nothing else settles it', () => {
    const groups = sampleGroups([item('1', 'GLU', 'blood', ['plasma_fluoride', 'serum'])]);
    expect(groups[0].tube).toBe('plasma_fluoride');
  });

  it('falls back to the sample type for a test that names no tube, and ignores a code it does not know', () => {
    const groups = sampleGroups([
      item('1', 'URINE', 'urine', []),
      item('2', 'CBC', 'blood', ['whole_blood_edta']),
      item('3', 'CULT', 'urine', ['unicorn']),
    ]);

    expect(groups.map((group) => group.key)).toEqual(['type:urine', 'tube:whole_blood_edta']);
    expect(groups[0].items.map((row) => row.test.code)).toEqual(['URINE', 'CULT']);
  });

  it('labels each tube with the visit code as its barcode, the patient and its tests’ codes', () => {
    const visit = {
      _id: 'v1',
      code: 'V-00042',
      createdAt: '2026-09-15T08:00:00.000Z',
      patient: { _id: 'p1', name: 'Sara Ali', code: 'P-1' },
    } as unknown as VisitRow;

    const labels = sampleLabels(
      visit,
      sampleGroups([
        item('1', 'CBC', 'blood', ['whole_blood_edta']),
        item('2', 'ESR', 'blood', ['whole_blood_edta']),
      ]),
    );

    expect(labels).toEqual([
      {
        barcode: 'V-00042',
        patientName: 'Sara Ali',
        date: '2026-09-15T08:00:00.000Z',
        tube: 'whole_blood_edta',
        sampleType: 'blood',
        tests: ['CBC', 'ESR'],
      },
    ]);
  });
});
