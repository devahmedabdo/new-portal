import { describe, expect, it } from 'vitest';

import { defaultToSend } from './lab-parameter-form-modal';

describe('the default a parameter form saves', () => {
  it('is the list’s spelling of a listed option — and none once it has left the list', () => {
    expect(defaultToSend(' yellow ', 'radio', ['Pale yellow', 'Yellow'], '')).toBe('Yellow');
    expect(defaultToSend('Yellow', 'select', ['Amber'], '')).toBe('');
  });

  it('a suggestion list and plain text keep what was typed; a number goes as text', () => {
    expect(defaultToSend('Uric acid +', 'combo', ['Nil'], '')).toBe('Uric acid +');
    expect(defaultToSend(6, 'number', [], '')).toBe('6');
    expect(defaultToSend(null, 'text', [], '')).toBe('');
  });

  it('a calculated parameter has none', () => {
    expect(defaultToSend('90', 'number', [], 'HCT / RBC * 10')).toBe('');
  });
});
