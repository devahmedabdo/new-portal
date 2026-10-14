import { describe, expect, it } from 'vitest';

import { copyCode, copyName } from './copy-of';

/**
 * Naming a copy. Pure rules, so they are pinned here rather than through a
 * rendered page — the page test proves they are applied, these prove they are
 * right.
 */
describe('naming a copy', () => {
  it('suffixes each half of the name in its OWN language', () => {
    // Never the active UI language: the Arabic half of a name is Arabic
    // whoever is looking at the screen.
    expect(copyName({ ar: 'كلاسيك', en: 'Classic' })).toEqual({
      ar: 'كلاسيك (نسخة)',
      en: 'Classic (copy)',
    });
  });

  it('leaves an empty half empty rather than making it a bare "(copy)"', () => {
    expect(copyName({ ar: 'كلاسيك', en: '  ' })).toEqual({ ar: 'كلاسيك (نسخة)', en: '' });
    expect(copyName(null)).toEqual({ ar: '', en: '' });
  });

  it('marks the code as a copy, and counts up for a copy of a copy', () => {
    expect(copyCode('classic')).toBe('CLASSIC-COPY');
    expect(copyCode('CLASSIC-COPY')).toBe('CLASSIC-COPY-2');
    expect(copyCode('CLASSIC-COPY-2')).toBe('CLASSIC-COPY-3');
    // Nothing to build on.
    expect(copyCode('')).toBe('');
  });
});
