import { describe, expect, it } from 'vitest';

import { guessHistogramKind, histogramKindOf } from './histogram-kinds';

/**
 * The server reads a histogram's kind with the same rule
 * (`libs/shared/src/labs/instruments/instrument-histograms.spec.ts` holds the
 * same cases): the form shows what the server will do.
 */
describe('which histogram a code is, as the server reads it', () => {
  it.each([
    ['15008', 'WBC Histogram. BMP', 'wbc'],
    ['15051', 'RBC Histogram. Left Line', 'rbc'],
    ['15116', 'PLT Histogram. BMP', 'plt'],
    ['WBC_Histogram', undefined, 'wbc'],
    ['NRBC#', undefined, 'other'],
    ['PDW', 'Platelet distribution', 'plt'],
  ])('%s «%s» is %s', (code, name, kind) => {
    expect(guessHistogramKind(code, name)).toBe(kind);
  });

  it('takes the analyser’s own settings over the guess', () => {
    const settings = [{ code: '15008', kind: 'plt' as const }, { code: 'X1', kind: 'none' as const }];
    expect(histogramKindOf('15008', 'WBC Histogram. BMP', settings)).toBe('plt');
    expect(histogramKindOf('x1', 'WBC curve', settings)).toBe('none');
  });
});
