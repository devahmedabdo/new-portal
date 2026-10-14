import { describe, expect, it } from 'vitest';

import { TestParameter } from '../../../test-catalog/data-access/test-catalog.models';
import {
  entryProblem,
  evaluateCalculated,
  evaluateFormula,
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

  it('never blocks a calculated row — the server fills it', () => {
    expect(entryProblem(column({ isCalculated: true }), '')).toBeNull();
  });
});
