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

  it('calls each test by its abbreviation — never by an old system’s number (2026-12-03)', () => {
    const visit = { _id: 'v1', code: 'V-00042', patient: { _id: 'p1', name: 'Sara Ali' } } as unknown as VisitRow;
    const named = (id: string, code: string, name: string, shortName?: string): VisitItem => {
      const row = item(id, code, 'blood', ['serum_gel']);
      return { ...row, test: { ...row.test, name, ...(shortName !== undefined ? { shortName } : {}) } } as VisitItem;
    };

    const [label] = sampleLabels(
      visit,
      sampleGroups([
        named('1', '12', 'Creatinine', 'CR'), // the abbreviation, whatever the code
        named('2', 'ALT', 'ALT (SGPT)'), // none: a code of letters reads
        named('3', '230', 'Uric acid'), // none, and a number: the name
        named('4', 'TD-00007', 'Urea', ' '), // a blank one, and a generated code: the name
      ]),
    );
    expect(label.tests).toEqual(['CR', 'ALT', 'Uric acid', 'Urea']);
  });

  describe('one tube per main section, where the laboratory says so (2026-12-03)', () => {
    const HEM = { _id: 'hem', name: 'Haematology' };
    const DIABETES = { _id: 'diab', name: 'Diabetes', parent: 'chem' };
    const CHEM = { _id: 'chem', name: 'Chemistry' };
    const inSection = (id: string, code: string, tubes: string[], category: object) => {
      const row = item(id, code, 'blood', tubes);
      return { ...row, test: { ...row.test, category } } as VisitItem;
    };
    const visit = [
      inSection('1', 'CBC', ['whole_blood_edta'], HEM),
      inSection('2', 'HBA1C', ['whole_blood_edta'], DIABETES),
      inSection('3', 'ESR', ['whole_blood_edta'], HEM),
      inSection('4', 'UREA', ['serum'], CHEM),
      inSection('5', 'FBS', ['serum'], DIABETES),
    ];

    it('shares tubes by kind alone when it does not', () => {
      expect(sampleGroups(visit).map((group) => group.items.map((row) => row.test.code))).toEqual([
        ['CBC', 'HBA1C', 'ESR'],
        ['UREA', 'FBS'],
      ]);
    });

    it('never puts two sections in one tube — a section is the main category', () => {
      const groups = sampleGroups(visit, 'V-1', { bySection: true });
      expect(groups.map((group) => [group.tube, group.section, group.items.map((row) => row.test.code)])).toEqual([
        ['whole_blood_edta', 'hem', ['CBC', 'ESR']],
        ['whole_blood_edta', 'chem', ['HBA1C']],
        // Diabetes is under chemistry: its FBS shares the urea's serum.
        ['serum', 'chem', ['UREA', 'FBS']],
      ]);
    });
  });

  describe('once drawn, by the tube each was given (2026-12-02)', () => {
    const drawn = (row: VisitItem, barcode: string, tube?: string | null): VisitItem =>
      ({ ...row, status: 'sample_collected', sample: { barcode, ...(tube !== undefined ? { tube } : {}) } }) as VisitItem;

    it('keeps the fasting and the after-meal glucose apart — two fluoride tubes, two IDs', () => {
      const groups = sampleGroups(
        [
          drawn(item('1', 'FBS', 'blood', ['plasma_fluoride']), 'V-00042-1', 'plasma_fluoride'),
          drawn(item('2', 'CBC', 'blood', ['whole_blood_edta']), 'V-00042-2', 'whole_blood_edta'),
          drawn(item('3', 'PPBS', 'blood', ['plasma_fluoride']), 'V-00042-3', 'plasma_fluoride'),
          item('4', 'URINE', 'urine'),
        ],
        'V-00042',
      );

      expect(groups.map((group) => [group.sampleId ?? null, group.tube, group.items.map((row) => row.test.code)])).toEqual([
        ['V-00042-1', 'plasma_fluoride', ['FBS']],
        ['V-00042-2', 'whole_blood_edta', ['CBC']],
        ['V-00042-3', 'plasma_fluoride', ['PPBS']],
        [null, null, ['URINE']],
      ]);
    });

    it('groups a visit collected before tube IDs by the rule, as it always was', () => {
      const groups = sampleGroups(
        [
          drawn(item('1', 'CBC', 'blood', ['whole_blood_edta']), 'V-00042'),
          drawn(item('2', 'ESR', 'blood', ['whole_blood_edta']), 'V-00042'),
        ],
        'V-00042',
      );
      expect(groups.map((group) => [group.key, group.sampleId])).toEqual([['tube:whole_blood_edta', undefined]]);
    });

    it('labels a drawn tube with its own ID', () => {
      const visit = { _id: 'v1', code: 'V-00042', createdAt: '2026-12-02T08:00:00.000Z', patient: { _id: 'p1', name: 'Sara Ali', code: 'P-1' } } as unknown as VisitRow;
      const labels = sampleLabels(
        visit,
        sampleGroups([drawn(item('1', 'PPBS', 'blood', ['plasma_fluoride']), 'V-00042-3', 'plasma_fluoride'), item('2', 'CBC', 'blood', ['whole_blood_edta'])], 'V-00042'),
      );
      expect(labels.map((label) => [label.barcode, label.tests])).toEqual([
        ['V-00042-3', ['PPBS']],
        ['V-00042', ['CBC']],
      ]);
    });
  });
});
