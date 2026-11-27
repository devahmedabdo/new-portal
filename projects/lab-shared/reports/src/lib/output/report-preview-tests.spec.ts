import { describe, expect, it } from 'vitest';

import { PreviewTestDefinition, previewTest, sampleReport } from '../sample/report-sample';

/**
 * A template is chosen for how it prints THIS laboratory's analyses, so the
 * designer's preview is drawn over the analyses the template is bound to —
 * their own columns, units, headings and intervals — with readings derived from
 * those intervals.
 */
const CBC: PreviewTestDefinition = {
  name: 'Complete Blood Count',
  category: { name: 'Haematology' },
  method: { en: 'Automated analyser', ar: 'جهاز آلي' },
  sampleType: 'blood',
  reportComment: 'Correlate with the clinical picture.  ',
  parameters: [
    {
      name: 'Haemoglobin',
      unit: 'g/dL',
      valueType: 'numeric',
      decimals: 1,
      references: [{ normalFrom: 12, normalTo: 15 }],
    },
    {
      name: 'White Blood Cells',
      reportKey: 'WBCs',
      unit: '10^3/µL',
      valueType: 'numeric',
      decimals: 2,
      references: [{ normalFrom: 4, normalTo: 11 }],
    },
  ],
};

describe('an analysis drawn for a preview', () => {
  it('prints what the analysis really is — name, category, method, note and columns', () => {
    const test = previewTest(CBC);

    expect(test.name).toBe('Complete Blood Count');
    expect(test.category).toBe('Haematology');
    expect(test.method).toBe('Automated analyser');
    expect(test.sampleType).toBe('blood');
    // The note result entry starts from, trimmed.
    expect(test.comment).toBe('Correlate with the clinical picture.');
    expect(test.parameters.map((parameter) => parameter.name)).toEqual([
      'Haemoglobin',
      'White Blood Cells',
    ]);
    expect(test.parameters[1].reportKey).toBe('WBCs');
    expect(test.parameters[0].unit).toBe('g/dL');
  });

  it('reads a value out of the column’s own interval, at its own decimals', () => {
    const [haemoglobin] = previewTest(CBC).parameters;

    // The middle of 12–15, to one decimal.
    expect(haemoglobin.value).toBe('13.5');
    expect(haemoglobin.flag).toBe('normal');
    expect(haemoglobin.normalFrom).toBe(12);
    expect(haemoglobin.normalTo).toBe(15);
  });

  it('puts one reading below the band, so the abnormal colours are on screen', () => {
    // A design is chosen for how an abnormal result looks; a preview where
    // every row is normal shows none of it.
    const [, wbc] = previewTest(CBC).parameters;

    expect(wbc.flag).toBe('low');
    expect(Number(wbc.value)).toBeLessThan(4);
  });

  it('takes a critical reading from the column’s own critical bound when it has one', () => {
    const test = previewTest({
      name: 'Panel',
      parameters: [
        { name: 'A', valueType: 'numeric', references: [{ normalFrom: 1, normalTo: 2 }] },
        { name: 'B', valueType: 'numeric', references: [{ normalFrom: 1, normalTo: 2 }] },
        { name: 'C', valueType: 'numeric', references: [{ normalFrom: 1, normalTo: 2 }] },
        {
          name: 'D',
          valueType: 'numeric',
          decimals: 0,
          references: [{ normalFrom: 10, normalTo: 20, criticalHigh: 40 }],
        },
      ],
    });

    expect(test.parameters[3].flag).toBe('critical_high');
    expect(test.parameters[3].value).toBe('40');
  });

  it('answers a qualitative column in its own words', () => {
    const test = previewTest({
      name: 'HBs Antigen',
      parameters: [
        {
          name: 'HBs Ag',
          valueType: 'text',
          options: ['negative', 'positive'],
          references: [{ textOptions: ['negative'], displayText: 'Negative' }],
        },
      ],
    });

    expect(test.parameters[0].value).toBe('Negative');
    // `negative` is a flag in its own right, and prints as a word.
    expect(test.parameters[0].flag).toBe('negative');
  });

  it('keeps each heading’s columns together, in the laboratory’s own order', () => {
    // The sheet starts a heading wherever `section` changes, so interleaved
    // rows would print one heading several times.
    const physical = '000000000000000000000001';
    const chemical = '000000000000000000000002';
    const test = previewTest({
      name: 'Urine Analysis',
      sections: [
        { _id: physical, name: 'Physical examination' },
        { _id: chemical, name: 'Chemical examination' },
      ],
      parameters: [
        { name: 'Colour', section: physical, valueType: 'text', options: ['Yellow'] },
        { name: 'pH', section: chemical, valueType: 'numeric', references: [{ normalFrom: 5, normalTo: 7 }] },
        { name: 'Appearance', section: physical, valueType: 'text', options: ['Clear'] },
      ],
    });

    expect(test.parameters.map((parameter) => parameter.section)).toEqual([
      'Physical examination',
      'Physical examination',
      'Chemical examination',
    ]);
    expect(test.parameters.map((parameter) => parameter.name)).toEqual(['Colour', 'Appearance', 'pH']);
  });

  it('leaves out a column the analysis does not print', () => {
    const test = previewTest({
      name: 'Panel',
      parameters: [
        { name: 'Shown', valueType: 'numeric', visible: true },
        { name: 'Hidden', valueType: 'numeric', visible: false },
      ],
    });

    expect(test.parameters).toHaveLength(1);
  });

  it('prints a dash rather than an invented number where nothing is configured', () => {
    const test = previewTest({ name: 'Panel', parameters: [{ name: 'Unset', valueType: 'numeric' }] });

    expect(test.parameters[0].value).toBe('—');
    expect(test.parameters[0].flag).toBe('normal');
  });

  it('claims no category when the analysis carries only its id', () => {
    // Unpopulated: an id is not a name, and printing one would be worse than
    // printing nothing.
    expect(previewTest({ name: 'Panel', category: '000000000000000000000009' }).category).toBeNull();
  });

  it('folds a paired absolute into the row it belongs to, as the real report does', () => {
    // Otherwise a design would be judged over twelve differential rows and then
    // print six, which is the one thing a preview must not do.
    const test = previewTest({
      name: 'Complete Blood Count',
      parameters: [
        {
          name: 'Neutrophils %',
          parameter: 'p1',
          unit: '%',
          valueType: 'numeric',
          decimals: 1,
          references: [{ normalFrom: 40, normalTo: 70 }],
        },
        {
          name: 'Neutrophils (absolute)',
          parameter: 'p2',
          absoluteOf: 'p1',
          unit: '10^3/µL',
          valueType: 'numeric',
          decimals: 2,
          references: [{ normalFrom: 1.55, normalTo: 7.24 }],
        },
      ],
    });

    expect(test.parameters).toHaveLength(1);
    expect(test.parameters[0].name).toBe('Neutrophils %');
    expect(test.parameters[0].absolute?.name).toBe('Neutrophils (absolute)');
    expect(test.parameters[0].absolute?.unit).toBe('10^3/µL');
    // Each half keeps its own interval — they are not the same numbers.
    expect(test.parameters[0].normalTo).toBe(70);
    expect(test.parameters[0].absolute?.normalTo).toBe(7.24);
  });

  it('leaves a pairing whose own row is not here as an ordinary row', () => {
    const test = previewTest({
      name: 'Panel',
      parameters: [
        { name: 'Orphan', parameter: 'p2', absoluteOf: 'gone', valueType: 'numeric' },
      ],
    });

    // Dropping it would lose a column the analysis measures.
    expect(test.parameters).toHaveLength(1);
    expect(test.parameters[0].absolute).toBeUndefined();
  });

  it('takes the place of the made-up analyses in the preview report', () => {
    const report = sampleReport(null, null, [previewTest(CBC)]);

    expect(report.tests).toHaveLength(1);
    expect(report.tests[0].name).toBe('Complete Blood Count');
    // Still a made-up patient and laboratory around them — never anyone's.
    expect(report.patient.name).toBe('Sample Patient');
  });

  it('keeps the made-up analyses when a template is bound to none', () => {
    expect(sampleReport(null, null, []).tests.length).toBeGreaterThan(1);
  });
});
