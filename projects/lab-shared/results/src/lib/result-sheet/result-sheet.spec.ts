import { describe, expect, it } from 'vitest';

import { TestParameter } from '@lab-shared/models';
import {
  CustomEntry,
  customPayload,
  customProblem,
  entryProblem,
  evaluateCalculated,
  evaluateFormula,
  formulaPatientValues,
  previewFlag,
  previewNumeric,
  previewQualitative,
} from './index';

/**
 * The form's preview rules — mirrors of the tenant API's.
 *
 * These pin the SAME cases `libs/shared/src/labs/parameters/*.spec.ts` pins on
 * the server. That is the point of the file: if either side's rule changes and
 * the other does not, one of the two suites fails, instead of the form quietly
 * previewing a flag the server then contradicts.
 */

function column(overrides: Partial<TestParameter> = {}): TestParameter {
  return {
    _id: 'c1',
    code: 'HGB',
    name: 'Haemoglobin',
    unit: 'g/dL',
    valueType: 'numeric',
    inputType: 'number',
    options: [],
    references: [],
    interpretation: [],
    order: 0,
    required: false,
    visible: true,
    isCalculated: false,
    ...overrides,
  } as TestParameter;
}

describe('formulas that read the patient, as the server computes them', () => {
  const woman50 = formulaPatientValues({ gender: 'female', ageDays: 50 * 365.2425 + 40 });
  const man50 = formulaPatientValues({ gender: 'male', ageDays: 50 * 365.2425 + 40 });

  it('reads the age in whole years and the sex as 1 or 0', () => {
    expect(woman50).toEqual({ AGE: 50, FEMALE: 1, MALE: 0 });
    expect(formulaPatientValues({ gender: null, ageDays: null })).toEqual({});
  });

  it('raises to a power, right to left, below a unary minus', () => {
    expect(evaluateFormula('2 ^ 3 ^ 2', {}).value).toBe(512);
    expect(evaluateFormula('-2 ^ 2', {}).value).toBe(-4);
    expect(evaluateFormula('2 ^ -1', {}).value).toBe(0.5);
  });

  it('calls MIN, MAX and EGFR, and nothing else', () => {
    expect(evaluateFormula('MIN(A, 1)', { A: 0.8 }).value).toBe(0.8);
    expect(evaluateFormula('max(A, 1, 3)', { A: 2 }).value).toBe(3);
    expect(evaluateFormula('FOO(1)', {}).error).toBe('invalid');
  });

  it('computes HOMA-IR and the CKD-EPI 2021 eGFR the server stores', () => {
    const homa = column({ _id: 'h', code: 'HOMA-IR', isCalculated: true, calculation: { formula: 'GLU * INS / 405', dependsOn: [], precision: 2 } });
    expect(evaluateCalculated([homa], { GLU: 100, INS: 12 }).get('HOMA-IR')?.value).toBe(2.96);

    const egfr = column({ _id: 'e', code: 'EGFR', isCalculated: true, calculation: { formula: 'EGFR(CREA)', dependsOn: [], precision: 0 } });
    expect(evaluateCalculated([egfr], { CREA: 0.8 }, woman50).get('EGFR')?.value).toBe(90);
    expect(evaluateCalculated([egfr], { CREA: 1.0 }, man50).get('EGFR')?.value).toBe(92);
    expect(evaluateCalculated([egfr], { CREA: 2.4 }, formulaPatientValues({ gender: 'male', ageDays: 65 * 365.2425 + 40 })).get('EGFR')?.value).toBe(29);
  });

  it('waits for an unknown patient and refuses a child', () => {
    const unknown = evaluateFormula('EGFR(CREA)', { CREA: 1 });
    expect(unknown.error).toBe('missing');
    expect(unknown.missing?.sort()).toEqual(['AGE', 'FEMALE']);
    const child = evaluateFormula('EGFR(CREA)', { CREA: 0.5, ...formulaPatientValues({ gender: 'male', ageDays: 12 * 365 }) });
    expect(child.error).toBe('adults-only');
  });

  it('lets the patient win over a column of the same name', () => {
    const age = column({ _id: 'a', code: 'X', isCalculated: true, calculation: { formula: 'AGE', dependsOn: [], precision: 0 } });
    expect(evaluateCalculated([age], { AGE: 3 }, { AGE: 40 }).get('X')?.value).toBe(40);
  });
});

describe('formulas, as the server computes them', () => {
  it('computes MCV the way the analyser reports it', () => {
    expect(evaluateFormula('(HCT / RBC) * 10', { HCT: 42, RBC: 4.5 }, 1).value).toBe(93.3);
  });

  it('refuses to divide by zero', () => {
    expect(evaluateFormula('(HCT / RBC) * 10', { HCT: 42, RBC: 0 }).error).toBe('divide-by-zero');
  });

  it('reports what is still missing', () => {
    const result = evaluateFormula('(HCT / RBC) * 10', { HCT: 42 });
    expect(result.error).toBe('missing');
    expect(result.missing).toEqual(['RBC']);
  });

  it('does not run what it is given', () => {
    expect(evaluateFormula('alert(1)', {}).error).toBe('invalid');
  });

  it('recalculates a chain as its sources change', () => {
    const columns = [
      column({ _id: 'mcv', code: 'MCV', isCalculated: true, calculation: { formula: '(HCT / RBC) * 10', dependsOn: [], precision: 1 } }),
      column({ _id: 'r', code: 'R', isCalculated: true, calculation: { formula: 'MCV / 10', dependsOn: [], precision: 2 } }),
    ];
    expect(evaluateCalculated(columns, { HCT: 42, RBC: 4.5 }).get('R')?.value).toBe(9.33);
    expect(evaluateCalculated(columns, { HCT: 42, RBC: 5 }).get('MCV')?.value).toBe(84);
  });
});

describe('the reading, as the server flags it', () => {
  const interval = { normalFrom: 12, normalTo: 16, criticalLow: 7, criticalHigh: 20 };

  it('previews critical before low', () => {
    expect(previewNumeric(6, interval)).toBe('critical_low');
    expect(previewNumeric(11, interval)).toBe('low');
    expect(previewNumeric(14, interval)).toBe('normal');
  });

  it('says nothing about a blank row', () => {
    // A green "normal" on an empty row reads as a result somebody entered.
    expect(previewFlag(column(), '', interval)).toBeNull();
  });

  it('does not read non-reactive as reactive', () => {
    expect(previewQualitative('Non-reactive', [])).toBe('negative');
    expect(previewQualitative('Reactive', [])).toBe('positive');
  });

  it('lets the parameter own rules win', () => {
    expect(previewQualitative('Positive', [{ when: 'positive', flag: 'normal' }])).toBe('normal');
  });
});

describe('what can be saved, as the server validates it', () => {
  it('accepts an abnormal value', () => {
    expect(entryProblem(column({ entryMin: 0, entryMax: 30 }), '3.2')).toBeNull();
  });

  it('catches a typing slip', () => {
    expect(entryProblem(column({ entryMin: 0, entryMax: 30 }), '1750')).toBe('above-entry-maximum');
    expect(entryProblem(column(), 'abc')).toBe('not-a-number');
  });

  it('holds a pick-list to its options, case-insensitively', () => {
    const picked = column({ valueType: 'text', inputType: 'select', options: ['Nil', 'Trace'] });
    expect(entryProblem(picked, 'trace')).toBeNull();
    expect(entryProblem(picked, 'maybe')).toBe('not-an-option');
  });

  it('a list changed to text takes free text, whatever options it still carries — as the server does', () => {
    const changed = column({ valueType: 'text', inputType: 'text', options: ['Nil', 'Trace'] });
    expect(entryProblem(changed, 'Pale straw')).toBeNull();
  });

  it('text with suggestions takes an option or anything typed — as the server does', () => {
    const crystals = column({ valueType: 'text', inputType: 'combo', options: ['Not seen', 'Calcium oxalate'] });
    expect(entryProblem(crystals, 'calcium oxalate')).toBeNull();
    expect(entryProblem(crystals, 'Calcium oxalate ++')).toBeNull();
    // A numeric one still wants a number when typed.
    const titre = column({ valueType: 'numeric', inputType: 'combo', options: ['80', '160'] });
    expect(entryProblem(titre, '320')).toBeNull();
    expect(entryProblem(titre, 'lots')).toBe('not-a-number');
  });

  it('never blocks a calculated row — the server fills it', () => {
    expect(entryProblem(column({ isCalculated: true }), '')).toBeNull();
  });
});

describe('a custom unit and range, as the server takes them', () => {
  const entry = (patch: Partial<CustomEntry> = {}): CustomEntry => ({
    unitOn: false, unit: 'mg/dL', rangeOn: false, from: '70', to: '110', text: '', ...patch,
  });

  it('sends nothing for a switch that is off', () => {
    expect(customPayload(entry())).toEqual({});
    expect(customProblem(entry())).toBeNull();
  });

  it('sends the unit and the range, numbers as numbers', () => {
    expect(customPayload(entry({ unitOn: true, unit: ' mmol/L ', rangeOn: true, from: '3.9', to: '6.1', text: '' }))).toEqual({
      unit: 'mmol/L',
      referenceRange: { normalFrom: 3.9, normalTo: 6.1 },
    });
    expect(customPayload(entry({ rangeOn: true, from: '', to: '', text: 'Up to 200' }))).toEqual({ referenceRange: { displayText: 'Up to 200' } });
  });

  it('refuses what the server refuses: an empty range, a reversed one, a blank unit', () => {
    expect(customProblem(entry({ rangeOn: true, from: '', to: '', text: '' }))).toBe('range-empty');
    expect(customProblem(entry({ rangeOn: true, from: '9', to: '3' }))).toBe('range-reversed');
    expect(customProblem(entry({ unitOn: true, unit: '  ' }))).toBe('unit-required');
    expect(customProblem(entry({ unitOn: true, unit: 'x'.repeat(31) }))).toBe('unit-too-long');
  });
});
