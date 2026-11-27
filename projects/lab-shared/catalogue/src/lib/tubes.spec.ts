import { describe, expect, it } from 'vitest';

import { MAX_TEST_TUBES, TUBES, TUBE_CODES, tube, tubesOf } from './tubes';

/**
 * The tube table: one entry per code the API accepts, each named in both
 * languages and given a cap colour.
 *
 * The list is written out here rather than derived from the table, so adding a
 * code to the API without naming it here — which would print a blank tube —
 * fails as a test rather than as an empty chip on a screen. It mirrors
 * `TUBE_CODES` in `libs/shared/src/labs/tubes.ts` on the API.
 */
const EXPECTED = [
  'serum',
  'plasma_edta',
  'plasma_citrate',
  'plasma_heparin',
  'plasma_fluoride',
  'whole_blood_edta',
  'esr',
  'urine',
  'stool',
  'csf',
  'swab',
  'semen',
  'sputum',
  'body_fluid',
  'tissue',
  'bone_marrow',
  'other',
];

describe('the tube table', () => {
  it('holds exactly the codes the API accepts', () => {
    expect([...TUBE_CODES]).toEqual(EXPECTED);
    expect(MAX_TEST_TUBES).toBe(6);
  });

  it('names every tube in both languages and gives it a cap colour', () => {
    for (const entry of TUBES) {
      expect(entry.name.ar.trim()).not.toBe('');
      expect(entry.name.en.trim()).not.toBe('');
      expect(entry.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('finds a tube by its code, and nothing by one it does not know', () => {
    expect(tube('serum')?.name.en).toBe('Serum (gel)');
    expect(tube('edta')).toBeNull();
    expect(tube(null)).toBeNull();
  });

  it('keeps a test’s tubes in its own order, and drops a code this version has never heard of', () => {
    expect(tubesOf(['plasma_heparin', 'serum']).map((entry) => entry.code)).toEqual([
      'plasma_heparin',
      'serum',
    ]);
    // A tube retired from the vocabulary prints nothing rather than a blank chip.
    expect(tubesOf(['serum', 'unicorn']).map((entry) => entry.code)).toEqual(['serum']);
    expect(tubesOf(null)).toEqual([]);
  });
});
