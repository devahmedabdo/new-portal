import { Letterhead, LetterheadBlock, LetterheadRow, defaultLetterheadBlock } from '../report-design.models';

export type LetterheadPresetId = 'classic' | 'band' | 'centered' | 'bilingual' | 'minimal';

export const LETTERHEAD_PRESETS: readonly LetterheadPresetId[] = [
  'classic',
  'band',
  'centered',
  'bilingual',
  'minimal',
];

const row = (parts: Partial<LetterheadRow>): LetterheadRow => ({
  start: [],
  center: [],
  end: [],
  startAlign: 'start',
  centerAlign: 'center',
  endAlign: 'end',
  divider: false,
  ...parts,
});

const header = (parts: Partial<LetterheadBlock>): LetterheadBlock => ({
  ...defaultLetterheadBlock('header'),
  ...parts,
});

const footer = (parts: Partial<LetterheadBlock>): LetterheadBlock => ({
  ...defaultLetterheadBlock('footer'),
  ...parts,
});

/**
 * Starting points for a letterhead — each a whole header and footer the lab
 * then edits. Every one prints only what the lab profile holds, so none of them
 * shows an empty label for a field a lab has not filled in.
 */
export function letterheadPreset(id: LetterheadPresetId): Letterhead {
  switch (id) {
    case 'band':
      return {
        header: header({
          bgColor: '#1e3a5f',
          textColor: '#ffffff',
          borderWidth: 0,
          minHeight: 120,
          rows: [
            row({
              start: [{ type: 'logo', height: 80 }],
              center: [
                { type: 'labField', field: 'name', fontSize: 18, bold: true },
                { type: 'labField', field: 'contactLine', fontSize: 11 },
                { type: 'labField', field: 'address', fontSize: 11 },
                { type: 'labField', field: 'registrationLine', fontSize: 11 },
              ],
              centerAlign: 'start',
            }),
          ],
        }),
        footer: footer({
          bgColor: '#f8fafc',
          borderWidth: 0,
          minHeight: 60,
          rows: [row({ center: [{ type: 'labField', field: 'footerNote', fontSize: 11 }], centerAlign: 'start' })],
        }),
      };

    case 'centered':
      return {
        header: header({
          rows: [
            row({
              center: [
                { type: 'logo', height: 64 },
                { type: 'labField', field: 'name', fontSize: 20, bold: true },
                { type: 'labField', field: 'contactLine', fontSize: 11 },
              ],
            }),
          ],
        }),
        footer: footer({
          rows: [
            row({
              center: [
                { type: 'labField', field: 'address', fontSize: 10 },
                { type: 'labField', field: 'footerNote', fontSize: 10, italic: true },
              ],
            }),
          ],
        }),
      };

    case 'bilingual':
      return {
        header: header({
          rows: [
            row({
              start: [
                { type: 'labField', field: 'name', fontSize: 16, bold: true },
                { type: 'labField', field: 'phone', label: 'Tel', fontSize: 10 },
                { type: 'labField', field: 'email', fontSize: 10 },
              ],
              center: [{ type: 'logo', height: 70 }],
              end: [
                { type: 'labField', field: 'nameAr', fontSize: 18, bold: true },
                { type: 'labField', field: 'address', fontSize: 10 },
              ],
            }),
          ],
        }),
        footer: footer({
          rows: [
            row({
              start: [{ type: 'labField', field: 'registrationLine', fontSize: 9 }],
              end: [{ type: 'labField', field: 'website', fontSize: 9 }],
            }),
            row({ center: [{ type: 'labField', field: 'footerNote', fontSize: 9 }] }),
          ],
        }),
      };

    case 'minimal':
      return {
        header: header({
          minHeight: 60,
          borderWidth: 1,
          borderColor: '#cbd5e1',
          rows: [
            row({
              start: [{ type: 'labField', field: 'name', fontSize: 16, bold: true }],
              end: [{ type: 'labField', field: 'contactLine', fontSize: 10 }],
            }),
          ],
        }),
        footer: footer({
          minHeight: 36,
          rows: [row({ center: [{ type: 'labField', field: 'footerNote', fontSize: 9 }] })],
        }),
      };

    case 'classic':
    default:
      return {
        header: header({
          rows: [
            row({
              start: [{ type: 'logo', height: 72 }],
              center: [
                { type: 'labField', field: 'name', fontSize: 18, bold: true },
                { type: 'labField', field: 'contactLine', fontSize: 11 },
                { type: 'labField', field: 'address', fontSize: 11 },
              ],
              end: [{ type: 'labField', field: 'registrationLine', fontSize: 10 }],
              centerAlign: 'start',
            }),
          ],
        }),
        footer: footer({
          rows: [
            row({
              center: [{ type: 'labField', field: 'footerNote', fontSize: 10 }],
              end: [{ type: 'labField', field: 'website', fontSize: 10 }],
              centerAlign: 'start',
            }),
          ],
        }),
      };
  }
}
