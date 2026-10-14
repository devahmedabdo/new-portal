import { describe, expect, it } from 'vitest';

import {
  PRICE_TEMPLATE_HEADERS,
  PriceTemplateRow,
  priceTemplateBody,
  priceTemplateHeaderRow,
  readPriceTemplate,
} from './price-template';

/**
 * The price spreadsheet, read back.
 *
 * It leaves as a tidy file and returns having been through Excel and a person:
 * columns moved, rows sorted or deleted, prices retyped in another language's
 * digits, a note added at the top. Every one of those is a file a laboratory
 * would expect to import, so the reader trusts nothing about position — it
 * finds the test by the id in the row and the price by the column.
 */

const CBC = '65b0f4a9c1e2d3b4a5f60718';
const GLU = '65b0f4a9c1e2d3b4a5f60719';

// A test's name is a single string in this catalogue — one name, as the
// laboratory typed it — not a bilingual pair like a category or a profile.
const rows: PriceTemplateRow[] = [
  { testId: CBC, code: 'CBC', name: 'صورة دم كاملة', price: 250, onList: true },
  { testId: GLU, code: 'GLU', name: 'Random Glucose', price: 60, onList: false },
];

describe('writing the price template', () => {
  it('writes a row per test, ending in the id the import matches on', () => {
    const body = priceTemplateBody(rows, 'ar');

    expect(body).toHaveLength(2);
    expect(body[0]).toEqual(['CBC', 'صورة دم كاملة', 250, 'نعم', CBC]);
    // A test this list does not price still travels, at the catalogue's price:
    // the point of the file is to set prices that are not there yet.
    expect(body[1]).toEqual(['GLU', 'Random Glucose', 60, 'لا', GLU]);
  });

  it('names each test as the catalogue holds it, and heads the file in the screen language', () => {
    const english = priceTemplateBody(rows, 'en');
    // The name is not translated — there is only one — but the columns the
    // laboratory reads are, and so is the on-the-list note.
    expect(english[0][1]).toBe('صورة دم كاملة');
    expect(english[0][3]).toBe('Yes');
    expect(priceTemplateHeaderRow('en')).toHaveLength(PRICE_TEMPLATE_HEADERS.length);
  });
});

describe('reading an edited price template', () => {
  /** The file as it was written, with the prices retyped. */
  const edited = [
    priceTemplateHeaderRow('ar'),
    ['CBC', 'صورة دم كاملة', 300, 'نعم', CBC],
    ['GLU', 'Random Glucose', 75, 'لا', GLU],
  ];

  it('reads each row as a test and a price', () => {
    expect(readPriceTemplate(edited).items).toEqual([
      { testId: CBC, price: 300 },
      { testId: GLU, price: 75 },
    ]);
  });

  it('ignores the header and anything else that names no test', () => {
    const withNotes = [['أسعار ٢٠٢٦'], [], ...edited, ['إجمالي', '', 375]];
    const read = readPriceTemplate(withNotes);

    expect(read.items).toHaveLength(2);
    // The heading, the blank line, the title row and a totals line somebody
    // added — none of them a price, none of them fatal.
    expect(read.ignored).toBe(4);
  });

  it('follows the price column when it has been moved', () => {
    const moved = [
      ['Price', 'Code', 'Test', 'Test id — do not edit'],
      [310, 'CBC', 'Complete Blood Count', CBC],
    ];
    expect(readPriceTemplate(moved).items).toEqual([{ testId: CBC, price: 310 }]);
  });

  it('finds the prices in a file whose header was renamed', () => {
    // No header this reader knows: the price is the one column that is numbers
    // all the way down.
    const renamed = [
      ['الرمز', 'التحليل', 'التعريفة', 'المعرف'],
      ['CBC', 'صورة دم كاملة', 320, CBC],
      ['GLU', 'سكر عشوائي', 80, GLU],
    ];
    expect(readPriceTemplate(renamed).items).toEqual([
      { testId: CBC, price: 320 },
      { testId: GLU, price: 80 },
    ]);
  });

  it('reads a price typed as text, with Arabic digits or a thousands comma', () => {
    const typed = [
      priceTemplateHeaderRow('ar'),
      ['CBC', 'صورة دم كاملة', ' 1,250.50 ', 'نعم', CBC],
      ['GLU', 'سكر عشوائي', '٧٥', 'لا', GLU],
    ];
    expect(readPriceTemplate(typed).items).toEqual([
      { testId: CBC, price: 1250.5 },
      { testId: GLU, price: 75 },
    ]);
  });

  it('leaves out a row whose price was cleared, rather than pricing it at zero', () => {
    const blanked = [
      priceTemplateHeaderRow('ar'),
      ['CBC', 'صورة دم كاملة', '', 'نعم', CBC],
      ['GLU', 'سكر عشوائي', 75, 'لا', GLU],
    ];
    const read = readPriceTemplate(blanked);

    // A blank cell is somebody not having decided. Imported as zero it would
    // charge a patient nothing, and nobody would see it happen.
    expect(read.items).toEqual([{ testId: GLU, price: 75 }]);
    expect(read.blank).toBe(1);
  });

  it('leaves out a negative price', () => {
    const wrong = [priceTemplateHeaderRow('ar'), ['CBC', 'صورة دم كاملة', -50, 'نعم', CBC]];
    expect(readPriceTemplate(wrong).items).toEqual([]);
    expect(readPriceTemplate(wrong).blank).toBe(1);
  });

  it('reads nothing out of a file that is not the template', () => {
    const other = [
      ['Name', 'Phone'],
      ['Mona Adel', '01000000000'],
    ];
    expect(readPriceTemplate(other).items).toEqual([]);
  });
});
