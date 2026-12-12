import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PartialTemplate, completeTemplate } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

/**
 * The block with nothing chosen: the results' size, plain values, no frame, the
 * barcode beside it. A new template starts from a styled block instead (see
 * "the patient block a new template starts from"), so each test below sets on
 * top of this plain one only the setting it is about.
 */
const PLAIN = {
  patientLabelFontSize: 0,
  patientValueFontSize: 0,
  patientValueBold: false,
  patientBorder: false,
  patientBarcodePlacement: 'side',
} as const;

function render(template: PartialTemplate = {}, base: object = PLAIN): HTMLElement {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', sampleReport());
  fixture.componentRef.setInput('chrome', completeTemplate({ ...template, body: { ...base, ...template.body } }));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const block = (host: HTMLElement) => host.querySelector('[data-report-patient]') as HTMLElement;
const lines = (host: HTMLElement) => Array.from(block(host).querySelectorAll('p'));
const labels = (host: HTMLElement) => Array.from(block(host).querySelectorAll('p > span'));

/**
 * The patient and visit block above the results — who the report is about.
 *
 * Every line is a label and a value, and a laboratory sets the two apart: the
 * patient's name carrying over quieter labels, with a line between the rows
 * where the block would otherwise read as one paragraph.
 */
describe('the patient block', () => {
  it('prints the patient and the visit', () => {
    const host = render();

    expect(block(host).textContent).toContain('Sample Patient');
    expect(block(host).textContent).toContain('V-0001');
    expect(block(host).textContent).toContain('Patient ID');
  });

  it('is left entirely unstyled by a template that chooses the plain block', () => {
    // No size, no weight, no frame: the block that printed before any of this
    // existed, and still the one a template gets by switching each one off.
    const host = render();

    expect(block(host).getAttribute('style')).toBeFalsy();
    expect(lines(host).every((line) => !line.getAttribute('style'))).toBe(true);
    expect(labels(host).every((label) => !label.getAttribute('style'))).toBe(true);
  });

  it('a new template starts from 12px, bold values, framed, the barcode in the visit number line', () => {
    const host = render({}, {});

    const style = block(host).getAttribute('style') ?? '';
    expect(style).toContain('font-size: 12px');
    expect(style).toContain('font-weight: 700');
    const table = block(host).querySelector('[data-report-patient-table]');
    expect(table).not.toBeNull();
    expect(table!.querySelector('[data-report-visit-code] [data-report-barcode]')).not.toBeNull();
    expect(block(host).querySelectorAll('[data-report-barcode]')).toHaveLength(1);
  });

  it('sizes and weights the values', () => {
    const host = render({ body: { patientValueFontSize: 14, patientValueBold: true } });

    // On the block, so every line inherits it — labels overriding their own.
    const style = block(host).getAttribute('style') ?? '';
    expect(style).toContain('font-size: 14px');
    expect(style).toContain('font-weight: 700');
  });

  it('sizes and weights the labels apart from the values', () => {
    const host = render({
      body: { patientLabelFontSize: 9, patientLabelBold: true, patientValueFontSize: 14 },
    });

    for (const label of labels(host)) {
      const style = label.getAttribute('style') ?? '';
      expect(style).toContain('font-size: 9px');
      expect(style).toContain('font-weight: 700');
    }
    expect(block(host).getAttribute('style')).toContain('font-size: 14px');
  });

  it('draws a line under every row, in the style and colour chosen', () => {
    const host = render({
      body: { patientRowBorder: true, patientRowBorderStyle: 'dashed', patientRowBorderColor: '#ff0000' },
    });

    const drawn = lines(host);
    expect(drawn.length).toBeGreaterThan(1);
    for (const line of drawn) {
      const style = line.getAttribute('style') ?? '';
      expect(style).toContain('dashed');
      expect(style).toContain('rgb(255, 0, 0)');
    }
  });

  it('draws no line when the template asks for none', () => {
    const host = render({ body: { patientRowBorder: false, patientRowBorderColor: '#ff0000' } });

    expect(lines(host).every((line) => !(line.getAttribute('style') ?? '').includes('border'))).toBe(true);
  });

  it('writes no size at 0, so the block keeps following the results’ own', () => {
    const host = render({ body: { patientLabelFontSize: 0, patientValueFontSize: 0, patientLabelBold: true } });

    expect(block(host).getAttribute('style') ?? '').not.toContain('font-size');
    // The weight still applies on its own.
    expect(labels(host)[0].getAttribute('style')).toContain('font-weight: 700');
  });
});

/**
 * Where the block SITS, which decides whether the second page of a report says
 * whose report it is.
 *
 * It used to be the first thing in the body, so it printed once: a four-page
 * blood count carried the patient's name on page one and three anonymous pages
 * after it. It now prints with the letterhead, in the `thead` a browser repeats
 * on every sheet and inside the `page-head` the PDF export redraws on each.
 */
describe('the patient block on every page', () => {
  const head = (host: HTMLElement) => host.querySelector('thead') as HTMLElement;

  it('prints in the repeating head and not in the body', () => {
    const host = render();

    expect(head(host).contains(block(host))).toBe(true);
    expect(host.querySelector('[data-report-part="body"]')!.contains(block(host))).toBe(false);
  });

  it('sits inside what the PDF export repeats', () => {
    // `report-output` captures `page-head` and draws it at the top of every page.
    const host = render();
    const pageHead = host.querySelector('[data-report-part="page-head"]') as HTMLElement;

    expect(pageHead).not.toBeNull();
    expect(pageHead.contains(block(host))).toBe(true);
    expect(pageHead.contains(host.querySelector('[data-report-part="header"]'))).toBe(true);
  });

  it('still prints where the template switches the letterhead off', () => {
    // The letterhead is the lab's; the patient block is the report's.
    const host = render({ header: { show: false } });

    expect(host.querySelector('[data-report-part="header"]')).toBeNull();
    expect(block(host).textContent).toContain('Sample Patient');
    expect(head(host).contains(block(host))).toBe(true);
  });

  it('prints once with a template that asks for the head once', () => {
    // `repeatHeader: false` makes the head an ordinary row group, and the block
    // goes with it — the two are one decision, not two that can disagree.
    const host = render({ print: { repeatHeader: false } });

    expect(head(host).style.display).toBe('table-row-group');
    expect(head(host).contains(block(host))).toBe(true);
  });
});

describe('the patient block as a grid, with the visit barcode', () => {
  it('lays every line out as a label column and a value column', () => {
    const host = render();
    for (const line of lines(host)) {
      expect(line.classList.contains('grid')).toBe(true);
    }
  });

  it('prints the visit number as a barcode by default, with the number under it', () => {
    const host = render();
    const barcode = block(host).querySelector('[data-report-barcode]')!;
    expect(barcode).not.toBeNull();
    expect(barcode.querySelectorAll('rect').length).toBeGreaterThan(10);
    expect(barcode.textContent).toContain('V-0001');
  });

  it('leaves the barcode off when the template says so', () => {
    const host = render({ body: { patientBarcode: false } });
    expect(block(host).querySelector('[data-report-barcode]')).toBeNull();
    // The details themselves are untouched.
    expect(block(host).textContent).toContain('V-0001');
  });
});

describe('sex and age', () => {
  it('print together on one line, sex first', () => {
    const host = render();
    const line = block(host).querySelector('[data-report-sex-age]')!;
    expect(line.textContent).toMatch(/Sex \/ Age:\s*Female \/ \d+ years?/);
    // …and neither keeps a line of its own.
    const labelTexts = labels(host).map((label) => label.textContent?.trim());
    expect(labelTexts).not.toContain('Sex:');
    expect(labelTexts).not.toContain('Age:');
  });
});

/**
 * The block's own language, frame and barcode placement. Each is off by
 * default — the block above is what an untouched template prints — and each is
 * a setting a laboratory turns on from the design's patient section.
 */
describe('the patient block, as the laboratory sets it', () => {
  it('follows the report’s language by default, and writes no direction of its own', () => {
    const host = render();
    expect(block(host).textContent).toContain('Patient ID');
    expect(block(host).hasAttribute('dir')).toBe(false);
    expect(block(host).querySelector('[data-report-label-second]')).toBeNull();
  });

  it('prints in the language chosen, and reads in its direction', () => {
    const host = render({ body: { patientLanguage: 'ar' } });
    expect(block(host).textContent).toContain('رقم المريض');
    expect(block(host).textContent).not.toContain('Patient ID');
    expect(block(host).getAttribute('dir')).toBe('rtl');
    // The values follow it too — the sex word is the block's, not the report's.
    expect(block(host).querySelector('[data-report-sex-age]')!.textContent).toContain('أنثى');
  });

  it('prints every label in both languages under `both`, the report’s own first', () => {
    const host = render({ body: { patientLanguage: 'both' } });
    const first = labels(host).map((label) => label.firstChild?.textContent?.trim() ?? '');
    expect(first).toContain('Patient ID:');
    const second = Array.from(block(host).querySelectorAll('[data-report-label-second]')).map((s) => s.textContent?.trim());
    expect(second).toContain('رقم المريض');
    expect(second).toContain('النوع / العمر');
    // Under `both` the block keeps the page's direction.
    expect(block(host).hasAttribute('dir')).toBe(false);
  });

  it('draws a border round every label and every value — not round the whole block', () => {
    const plain = render();
    expect(block(plain).classList.contains('border-b')).toBe(true);
    expect(block(plain).querySelector('[data-report-patient-table]')).toBeNull();

    const host = render({ body: { patientBorder: true, patientBorderStyle: 'dashed', patientBorderColor: '#ff0000' } });
    const table = block(host).querySelector('[data-report-patient-table]')!;
    expect(table).not.toBeNull();
    // The block itself carries no frame and no line under it: the cells do.
    expect(block(host).classList.contains('border-b')).toBe(false);
    expect(block(host).getAttribute('style') ?? '').not.toContain('border');

    const labelCells = Array.from(table.querySelectorAll('th'));
    const valueCells = Array.from(table.querySelectorAll('td'));
    expect(labelCells.map((cell) => cell.textContent?.trim())).toContain('Patient ID');
    expect(valueCells.some((cell) => cell.textContent?.includes('Sample Patient'))).toBe(true);
    for (const cell of [...labelCells, ...valueCells]) {
      const style = cell.getAttribute('style') ?? '';
      expect(style).toContain('dashed');
      expect(style).toMatch(/#ff0000|rgb\(255, 0, 0\)/);
    }
    // Two label–value pairs to a row, in the grid's order: the patient beside the visit number.
    const firstRow = table.querySelector('tr')!;
    expect(firstRow.querySelectorAll('th')).toHaveLength(2);
    expect(firstRow.textContent).toContain('Sample Patient');
    expect(firstRow.textContent).toContain('V-0001');
  });

  it('keeps the in-line barcode and both label languages inside the bordered table', () => {
    const host = render({ body: { patientBorder: true, patientBarcodePlacement: 'value', patientLanguage: 'both' } });
    const table = block(host).querySelector('[data-report-patient-table]')!;
    expect(table.querySelector('[data-report-visit-code] [data-report-barcode]')).not.toBeNull();
    expect(block(host).querySelectorAll('[data-report-barcode]')).toHaveLength(1);
    const second = Array.from(table.querySelectorAll('[data-report-label-second]')).map((s) => s.textContent?.trim());
    expect(second).toContain('رقم المريض');
    expect(table.querySelector('[data-report-sex-age]')!.textContent).toMatch(/Female \/ \d+ years?/);
  });

  it('prints the barcode in the visit number’s own line, as tall as its text', () => {
    const host = render({ body: { patientBarcodePlacement: 'value' } });
    const inline = block(host).querySelector('[data-report-visit-code] [data-report-barcode]') as SVGElement | null;
    expect(inline).not.toBeNull();
    expect(inline!.getAttribute('data-placement')).toBe('value');
    expect(inline!.querySelectorAll('rect').length).toBeGreaterThan(10);
    // Sized by the line, not a fixed block: em for its height, mm by its bars for its width.
    const style = inline!.getAttribute('style') ?? '';
    expect(style).toContain('height: 1.7em');
    expect(style).toMatch(/width: \d+(\.\d)?mm/);
    // …and nothing beside the block any more; the number is still printed once.
    expect(block(host).querySelectorAll('[data-report-barcode]')).toHaveLength(1);
    expect(block(host).querySelector('[data-report-visit-code]')!.textContent).toContain('V-0001');
  });

  it('prints no barcode anywhere when the barcode is off, wherever it would go', () => {
    const host = render({ body: { patientBarcode: false, patientBarcodePlacement: 'value' } });
    expect(block(host).querySelector('[data-report-barcode]')).toBeNull();
  });
});

/** "Referred by" always prints: a visit no doctor referred says OP. */
describe('who referred the patient', () => {
  function renderWithout(template: PartialTemplate = {}, doctor: string | null = null): HTMLElement {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ReportSheet);
    const report = sampleReport();
    fixture.componentRef.setInput('report', { ...report, visit: { ...report.visit, referringDoctor: doctor } });
    fixture.componentRef.setInput('chrome', completeTemplate({ ...template, body: { ...PLAIN, ...template.body } }));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('prints the doctor when there is one', () => {
    const host = render();
    expect(block(host).querySelector('[data-report-referred-by]')?.textContent).toContain('Dr. Sample Doctor');
  });

  it('prints «ا.د» before a name typed without a title, and a titled name as typed', () => {
    const line = (doctor: string) =>
      block(renderWithout(undefined, doctor)).querySelector('[data-report-referred-by]')?.textContent ?? '';
    expect(line('محمد عبدالله بدير')).toContain('ا.د محمد عبدالله بدير');
    expect(line('د/ محمد السيد')).toContain('د/ محمد السيد');
    expect(line('د/ محمد السيد')).not.toContain('ا.د');
    expect(line('مستشفى النخيل')).not.toContain('ا.د');
  });

  it('prints OP instead of leaving the line out', () => {
    for (const doctor of [null, '   ']) {
      const line = block(renderWithout(undefined, doctor)).querySelector('[data-report-referred-by]');
      expect(line).not.toBeNull();
      expect(line!.textContent).toContain('Referred by');
      expect(line!.textContent?.trim().endsWith('OP')).toBe(true);
    }
  });

  it('prints OP in the bordered table, and in an Arabic block', () => {
    const table = block(renderWithout({ body: { patientBorder: true } })).querySelector('td[data-report-referred-by]');
    expect(table?.textContent?.trim()).toBe('OP');
    const arabic = block(renderWithout({ body: { patientLanguage: 'ar' } })).querySelector('[data-report-referred-by]');
    expect(arabic?.textContent).toContain('الطبيب المحوِّل');
    expect(arabic?.textContent).toContain('OP');
  });
});

describe('the visit number in the patient block', () => {
  it('never breaks at its hyphen — in the grid and in the bordered table', () => {
    const grid = block(render()).querySelector('[data-report-visit-code-value]')!;
    expect(grid.classList.contains('whitespace-nowrap')).toBe(true);
    expect(grid.textContent).toBe('V-0001');
    const cell = block(render({ body: { patientBorder: true } })).querySelector('td[data-report-visit-code]')!;
    expect(cell.classList.contains('whitespace-nowrap')).toBe(true);
  });
});

describe('the patient’s name in the patient block', () => {
  it('prints on one line — in the grid and in the bordered table', () => {
    const grid = block(render()).querySelector('[data-report-patient-name]')!;
    expect(grid.classList.contains('whitespace-nowrap')).toBe(true);
    expect(grid.textContent).toBe('Sample Patient');
    const cell = block(render({ body: { patientBorder: true } })).querySelector('td[data-report-patient-name]')!;
    expect(cell.classList.contains('whitespace-nowrap')).toBe(true);
    expect(cell.textContent!.trim()).toBe('Sample Patient');
  });

  it('widens its column for a long name rather than running into the visit number', () => {
    // A name that does not wrap must have room: the first column never gets
    // narrower than its widest line, and the second takes what is left.
    const columns = block(render()).querySelector('[data-report-patient] > div.grid')!;
    expect(columns.className).toContain('grid-cols-[minmax(max-content,1fr)_minmax(0,1fr)]');
  });
});

describe('the patient block’s alignment', () => {
  it('writes nothing by default, so the block prints as it always did', () => {
    const host = render();
    expect(lines(host).every((line) => !line.getAttribute('style'))).toBe(true);
  });

  it('aligns every line of the grid as chosen', () => {
    const host = render({ body: { patientAlign: 'center' } });
    expect(lines(host).length).toBeGreaterThan(1);
    for (const line of lines(host)) expect(line.getAttribute('style')).toContain('text-align: center');
  });

  it('aligns every label and value of the bordered table, and centres them down the cell', () => {
    const host = render({ body: { patientBorder: true, patientAlign: 'end' } });
    const cells = Array.from(block(host).querySelectorAll('[data-report-patient-table] th, [data-report-patient-table] td'));
    for (const cell of cells) {
      expect(cell.getAttribute('style')).toContain('text-align: end');
      expect(cell.classList.contains('align-middle')).toBe(true);
    }
  });
});

/**
 * The patient's own way back to the results: the QR the lab API sends with the
 * report (`access.qr`), drawn as the one path it is, beside the block.
 */
describe('the results-online QR', () => {
  function renderWith(access: unknown): HTMLElement {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ReportSheet);
    fixture.componentRef.setInput('report', { ...sampleReport(), access });
    fixture.componentRef.setInput('chrome', completeTemplate({ body: PLAIN }));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('prints the code the report carries, with what it opens under it', () => {
    const host = renderWith({ url: 'https://lab.example/r/x', qr: { size: 25, path: 'M2 2h7v1h-7z' } });
    const figure = block(host).querySelector('[data-report-qr]') as HTMLElement;

    expect(figure).toBeTruthy();
    expect(figure.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 25 25');
    expect(figure.querySelector('path')?.getAttribute('d')).toBe('M2 2h7v1h-7z');
    expect(figure.textContent).toContain('Your results online');
  });

  it('prints nothing where the laboratory offers no link, or prints no QR', () => {
    expect(block(renderWith(null)).querySelector('[data-report-qr]')).toBeNull();
    expect(block(renderWith({ url: 'https://lab.example/r/x', qr: null })).querySelector('[data-report-qr]')).toBeNull();
    expect(block(renderWith(undefined)).querySelector('[data-report-qr]')).toBeNull();
  });
});
