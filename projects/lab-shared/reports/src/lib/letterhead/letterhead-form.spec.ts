import { TestBed } from '@angular/core/testing';
import { NonNullableFormBuilder } from '@angular/forms';
import { describe, expect, it } from 'vitest';

import {
  letterheadElementGroup,
  letterheadGroup,
  letterheadPayload,
  letterheadRows,
  setLetterhead,
} from './letterhead-form';
import { LETTERHEAD_PRESETS, letterheadPreset } from './letterhead-presets';
import { completeLetterhead, defaultLetterhead } from '../report-design.models';

const fb = () => TestBed.inject(NonNullableFormBuilder);

describe('the letterhead form', () => {
  it('gives back every preset exactly as it was loaded', () => {
    for (const id of LETTERHEAD_PRESETS) {
      const preset = letterheadPreset(id);
      const group = letterheadGroup(fb(), preset);
      expect(letterheadPayload(group.getRawValue())).toEqual(completeLetterhead(preset));
    }
  });

  it('opens on the default letterhead when there is none', () => {
    const group = letterheadGroup(fb(), null);
    expect(letterheadPayload(group.getRawValue())).toEqual(defaultLetterhead());
  });

  it('grows its rows when a bigger letterhead is loaded into it', () => {
    const group = letterheadGroup(fb(), letterheadPreset('minimal'));
    expect(letterheadRows(group, 'footer').length).toBe(1);

    setLetterhead(group, fb(), letterheadPreset('bilingual'));
    expect(letterheadRows(group, 'footer').length).toBe(2);
    expect(letterheadPayload(group.getRawValue())).toEqual(completeLetterhead(letterheadPreset('bilingual')));
  });

  it('keeps only what each element type uses', () => {
    const payload = letterheadPayload({
      header: {
        rows: [
          {
            start: [
              { type: 'logo', height: '72', html: 'stray', fontSize: 14, color: '#ff0000' },
              { type: 'image', image: new File([], 'x.png'), height: 40 },
            ],
            center: [{ type: 'labField', field: 'phone', label: '  Tel ', fontSize: '', bold: true, height: 30 }],
            end: [{ type: 'divider', height: 2, color: '#123456' }],
            centerAlign: 'start',
            divider: false,
          },
        ],
      },
      footer: {},
    });

    const [row] = payload.header.rows;
    expect(row.start).toEqual([
      { type: 'logo', height: 72 },
      // A picture still being read counts as none.
      { type: 'image', image: '', height: 40 },
    ]);
    expect(row.center).toEqual([{ type: 'labField', field: 'phone', label: 'Tel', bold: true }]);
    expect(row.end).toEqual([{ type: 'divider', height: 2, color: '#123456' }]);
    expect(payload.footer.minHeight).toBe(50);
  });

  it('asks for the detail of a lab field and the picture of an image', () => {
    const field = letterheadElementGroup(fb(), { type: 'labField' });
    expect(field.hasError('fieldRequired')).toBe(true);
    field.get('field')?.setValue('name');
    expect(field.valid).toBe(true);

    const image = letterheadElementGroup(fb(), { type: 'image' });
    expect(image.hasError('imageRequired')).toBe(true);
  });

  it('asks which of the lab’s own fields an element prints, and keeps its key, label and look', () => {
    const element = letterheadElementGroup(fb(), { type: 'customField' });
    expect(element.hasError('customFieldRequired')).toBe(true);
    element.get('key')?.setValue('cr');
    expect(element.valid).toBe(true);

    const payload = letterheadPayload({
      header: {
        rows: [
          {
            start: [],
            center: [{ type: 'customField', key: 'cr', label: ' C.R. ', field: 'phone', html: 'stray', height: 40, fontSize: 14 }],
            end: [],
          },
        ],
      },
      footer: {},
    });
    expect(payload.header.rows[0].center).toEqual([
      { type: 'customField', key: 'cr', label: 'C.R.', height: 40, fontSize: 14 },
    ]);
  });
});
