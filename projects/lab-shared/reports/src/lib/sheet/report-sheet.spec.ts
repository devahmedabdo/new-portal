import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { letterheadPreset } from '../letterhead/letterhead-presets';
import { Letterhead, completeTemplate } from '../report-design.models';
import { SAMPLE_LAB, sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

/**
 * The line under a reading row. The row's CELLS draw it, from the row's
 * `--row-line` (2026-12-09: on the row, the PDF drew it across the pictures
 * column) — read here as the border it makes.
 */
function rowLine(row: HTMLElement): CSSStyleDeclaration {
  const probe = document.createElement('div');
  const line = row.style.getPropertyValue('--row-line');
  if (line && line !== 'none') probe.style.borderBottom = line;
  return probe.style;
}


function render(inputs: Record<string, unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  fixture.detectChanges();
  return fixture;
}

const partText = (host: HTMLElement, part: string) =>
  host.querySelector(`[data-report-part="${part}"]`)?.textContent ?? '';

/**
 * The report page, drawn with the letterhead the lab designed — and, for a lab
 * that has not designed one, with the default a template used to print.
 */
describe('the report sheet', () => {
  it('prints in English, with the default letterhead when the report carries none', () => {
    const host = render({ report: sampleReport() }).nativeElement as HTMLElement;

    const page = host.firstElementChild as HTMLElement;
    expect(page.getAttribute('lang')).toBe('en');
    expect(page.getAttribute('dir')).toBe('ltr');
    expect(host.textContent).toContain('Ref. range');
    expect(partText(host, 'header')).toContain('Sample Medical Laboratory');
    expect(partText(host, 'header')).toContain('License No. 0000');
    expect(partText(host, 'footer')).toContain('Results relate only to the sample received.');
    expect(host.textContent).toContain('Laboratory Director');
  });

  it('prints its own words in Arabic, right to left, when the lab chose Arabic — and what was typed as typed', () => {
    const host = render({ report: { ...sampleReport(), language: 'ar' } }).nativeElement as HTMLElement;

    const page = host.firstElementChild as HTMLElement;
    expect(page.getAttribute('lang')).toBe('ar');
    expect(page.getAttribute('dir')).toBe('rtl');
    expect(host.textContent).toContain('المدى المرجعي');
    expect(host.textContent).toContain('أنثى');
    expect(host.textContent).not.toContain('Ref. range');
    expect(host.textContent).toContain('Sample Patient');
  });

  it('prints in the language it is given over the report’s own, for a preview', () => {
    const host = render({ report: sampleReport(), language: 'ar' }).nativeElement as HTMLElement;
    expect((host.firstElementChild as HTMLElement).getAttribute('dir')).toBe('rtl');
  });

  it('draws the letterhead it is given, column by column, and skips details the lab has not filled in', () => {
    const letterhead = letterheadPreset('bilingual');
    const host = render({
      report: sampleReport({ ...SAMPLE_LAB, email: null }),
      letterhead,
    }).nativeElement as HTMLElement;

    const header = partText(host, 'header');
    expect(header).toContain('Sample Medical Laboratory');
    expect(header).toContain('معمل تجريبي للتحاليل الطبية');
    expect(header).toContain('Tel +20 2 0000 0000');
    expect(header).not.toContain('lab@example.com');
    expect(partText(host, 'footer')).toContain('www.example.com');
  });

  it('prints letterhead text through the sanitizer', () => {
    const letterhead: Letterhead = {
      ...letterheadPreset('minimal'),
      header: {
        ...letterheadPreset('minimal').header,
        rows: [
          {
            start: [{ type: 'text', html: '<p><b>Al Mehwar Lab</b></p><img src="x" onerror="alert(1)">' }],
            center: [],
            end: [],
            startAlign: 'start',
            centerAlign: 'center',
            endAlign: 'end',
            divider: false,
          },
        ],
      },
    };
    const host = render({ report: sampleReport(), letterhead }).nativeElement as HTMLElement;
    const header = host.querySelector('[data-report-part="header"]') as HTMLElement;
    expect(header.textContent).toContain('Al Mehwar Lab');
    expect(header.innerHTML).not.toContain('onerror');
  });

  it('hides the letterhead when printing on lab paper, keeps its space, and keeps it in a PDF', () => {
    const fixture = render({
      report: sampleReport(),
      chrome: completeTemplate({ print: { hideHeader: true, hideFooter: true, reserveFooterSpace: false } }),
      mode: 'print',
    });
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('[data-report-part="header"]')).toBeNull();
    expect(host.querySelector('[data-report-part="footer"]')).toBeNull();
    // The default letterhead's header is 120px tall.
    expect((host.querySelector('[data-report-part="header-space"]') as HTMLElement).style.height).toBe('120px');
    expect(host.querySelector('[data-report-part="footer-space"]')).toBeNull();

    fixture.componentRef.setInput('mode', 'pdf');
    fixture.detectChanges();
    expect(host.querySelector('[data-report-part="header"]')).not.toBeNull();
    expect(host.querySelector('[data-report-part="footer"]')).not.toBeNull();
    expect(host.querySelector('[data-report-part="body"]')).not.toBeNull();
  });

  it('leaves the letterhead out entirely where the template switches it off', () => {
    const host = render({
      report: sampleReport(),
      chrome: completeTemplate({ header: { show: false }, body: { showSignatures: false } }),
    }).nativeElement as HTMLElement;

    expect(host.querySelector('[data-report-part="header"]')).toBeNull();
    expect(host.querySelector('[data-report-part="footer"]')).not.toBeNull();
    expect(host.textContent).not.toContain('Laboratory Director');
  });

  it('prints one heading per section where a test groups its parameters, and none for a test that does not', () => {
    const host = render({ report: sampleReport() }).nativeElement as HTMLElement;
    const headings = [...host.querySelectorAll('[data-report-section]')].map((row) => row.textContent?.trim());
    expect(headings).toEqual(['Physical examination', 'Chemical examination', 'Microscopic examination']);
    // A heading spans the whole table, whatever columns the template shows.
    expect(host.querySelector('[data-report-section] td')?.getAttribute('colspan')).toBe('5');
  });

  it('prints a category as ONE table: one column header over every test it holds', () => {
    const host = render({ report: sampleReport() }).nativeElement as HTMLElement;
    const tables = [...host.querySelectorAll('[data-report-group]')];

    expect(tables).toHaveLength(3);
    expect(host.querySelectorAll('[data-report-columns]')).toHaveLength(3);
    // Virology's two tests are two row groups under the same head.
    const virology = tables[1];
    expect(virology.querySelectorAll('[data-report-columns]')).toHaveLength(1);
    expect(virology.querySelectorAll('[data-report-test]')).toHaveLength(2);
  });

  it('prints each category’s heading once, in the table head so it repeats with the columns', () => {
    const host = render({ report: sampleReport() }).nativeElement as HTMLElement;
    const headings = [...host.querySelectorAll('[data-report-category]')];

    expect(headings.map((heading) => heading.textContent?.trim())).toEqual(['Haematology', 'Virology', 'Urinalysis']);
    // A printout repeats a thead on every sheet — and never ends a page on it.
    expect(headings.every((heading) => heading.parentElement?.tagName === 'THEAD')).toBe(true);
    expect(headings[0].querySelector('th')?.getAttribute('colspan')).toBe('5');
  });

  it('prints the category name in the template’s own colour, apart from the column header’s', () => {
    // Unset, the name keeps the header colour it always printed in.
    const plain = render({ report: sampleReport() }).nativeElement as HTMLElement;
    const plainName = plain.querySelector<HTMLElement>('[data-report-category] th')!;
    expect(plainName.style.color).toBe('rgb(30, 58, 95)');
    expect(plain.querySelector<HTMLElement>('[data-report-columns]')!.style.backgroundColor).toBe('rgb(30, 58, 95)');

    const designed = render({
      report: sampleReport(),
      chrome: completeTemplate({ body: { categoryNameColor: '#b91c1c', headerBgColor: '#0f766e' } }),
    }).nativeElement as HTMLElement;
    const names = [...designed.querySelectorAll<HTMLElement>('[data-report-category] th')];
    expect(names.every((name) => name.style.color === 'rgb(185, 28, 28)')).toBe(true);
    expect(names[0].style.borderColor).toBe('rgb(185, 28, 28)');
    const columns = [...designed.querySelectorAll<HTMLElement>('[data-report-columns]')];
    expect(columns.every((row) => row.style.backgroundColor === 'rgb(15, 118, 110)')).toBe(true);
    expect(columns[0].style.color).toBe('rgb(255, 255, 255)');
  });

  it('splits a category only where a test prints other columns — without repeating its heading', () => {
    const report = sampleReport();
    const tests = report.tests.map((test) =>
      test.name === 'HCV Antibody' ? { ...test, template: { body: { showFlag: false } } } : test,
    );
    const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;

    expect(host.querySelectorAll('[data-report-group]')).toHaveLength(4);
    expect([...host.querySelectorAll('[data-report-category]')].map((h) => h.textContent?.trim())).toEqual([
      'Haematology',
      'Virology',
      'Urinalysis',
    ]);
  });

  describe('row lines and the space under the header', () => {
    const values = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[data-report-value]')];

    it('draws no line by default, and keeps 8px under every column header', () => {
      const host = render({ report: sampleReport() }).nativeElement as HTMLElement;

      expect(values(host).every((row) => rowLine(row).borderBottomStyle === '')).toBe(true);
      const gaps = [...host.querySelectorAll<HTMLElement>('[data-report-header-gap] td')];
      expect(gaps).toHaveLength(host.querySelectorAll('[data-report-columns]').length);
      expect(gaps[0].style.height).toBe('8px');
      // In the head, so it repeats with the columns on every printed sheet.
      expect(gaps[0].closest('thead')).not.toBeNull();
    });

    it('draws the line the template asks for under every value row', () => {
      const host = render({
        report: sampleReport(),
        chrome: completeTemplate({ body: { rowBorder: true, rowBorderStyle: 'dashed', rowBorderColor: '#ff0000' } }),
      }).nativeElement as HTMLElement;

      const rows = values(host);
      expect(rows.length).toBe(sampleReport().tests.reduce((n, test) => n + test.parameters.length, 0));
      for (const row of rows) {
        // Except the last row of an analysis whose comment or earlier results
        // follow: those print straight under it, with no line between.
        const next = row.nextElementSibling;
        // …nor the last row of a table: the table ends there.
        const tableRows = row.closest('table')!.querySelectorAll('[data-report-value]');
        const endsTable = tableRows[tableRows.length - 1] === row;
        if (endsTable || next?.matches('[data-report-comment], [data-report-previous]')) {
          expect(rowLine(row).borderBottomStyle).toBe('');
          continue;
        }
        expect(rowLine(row).borderBottomWidth).toBe('1px');
        expect(rowLine(row).borderBottomStyle).toBe('dashed');
        expect(rowLine(row).borderBottomColor).toBe('rgb(255, 0, 0)');
        // Drawn by the cells, never the row: a row's line would cross the pictures column.
        expect(row.style.borderBottomStyle).toBe('');
      }
      // The name and section rows are not values: no line of this kind on them.
      expect(host.querySelector<HTMLElement>('[data-report-test-name]')!.style.borderBottomStyle).toBe('');
    });

    it('takes the space the template sets, and none at 0', () => {
      const wide = render({ report: sampleReport(), chrome: completeTemplate({ body: { headerGap: 20 } }) })
        .nativeElement as HTMLElement;
      expect(wide.querySelector<HTMLElement>('[data-report-header-gap] td')!.style.height).toBe('20px');

      const none = render({ report: sampleReport(), chrome: completeTemplate({ body: { headerGap: 0 } }) })
        .nativeElement as HTMLElement;
      expect(none.querySelector('[data-report-header-gap]')).toBeNull();
    });

    it('lines only the tests whose own template asks for it', () => {
      // Not the first test: a test with no template of its own takes the first test's.
      const report = sampleReport();
      const tests = report.tests.map((test) =>
        // HBs Antigen, not HCV: HCV ends the virology table, and the last analysis
        // of a table draws no line whatever its template says.
        test.name === 'HBs Antigen' ? { ...test, template: { body: { rowBorder: true } } } : test,
      );
      const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;
      const lined = [...host.querySelectorAll('[data-report-test]')].map((test) =>
        [...test.querySelectorAll<HTMLElement>('[data-report-value]')].every((row) => rowLine(row).borderBottomStyle === 'solid'),
      );

      // CBC, HBs Antigen, HCV Antibody, urine — and the two virology tests still share one table.
      expect(lined).toEqual([false, true, false, false]);
      expect(host.querySelectorAll('[data-report-group]')).toHaveLength(3);
    });
  });

  describe('the note saved with a result', () => {
    const comments = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[data-report-comment]')];

    it('prints under its own analysis, across every column, and only where there is one', () => {
      const host = render({ report: sampleReport() }).nativeElement as HTMLElement;
      const rows = comments(host);

      // The sample carries one: on the CBC.
      expect(rows).toHaveLength(1);
      expect(rows[0].textContent).toContain('reticulocyte count is recommended');
      expect(rows[0].closest('[data-report-test]')?.textContent).toContain('Haemoglobin');
      // It answers to no column, so it spans them all.
      expect(rows[0].querySelector('td')?.getAttribute('colspan')).toBe('5');
    });

    it('is left out by the template that does not print notes', () => {
      const host = render({
        report: sampleReport(),
        chrome: completeTemplate({ body: { showComment: false } }),
      }).nativeElement as HTMLElement;
      expect(comments(host)).toHaveLength(0);
    });

    it('prints for the test whose own template asks for it, and not for the others', () => {
      const report = sampleReport();
      const tests = report.tests.map((test) => ({
        ...test,
        comment: `note for ${test.name}`,
        // Only the virology tests print theirs.
        template: test.category === 'Virology' ? {} : { body: { showComment: false } },
      }));
      const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;

      expect(comments(host).map((row) => row.textContent?.trim())).toEqual([
        expect.stringContaining('note for HBs Antigen'),
        expect.stringContaining('note for HCV Antibody'),
      ]);
    });

    it('keeps the lines the technician typed', () => {
      const report = sampleReport();
      const tests = report.tests.map((test, index) =>
        index === 0 ? { ...test, comment: 'First line\nSecond line' } : { ...test, comment: null },
      );
      const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;
      const cell = comments(host)[0].querySelector('td') as HTMLElement;
      expect(cell.className).toContain('whitespace-pre-line');
      expect(cell.textContent).toContain('First line\nSecond line');
    });
  });

  describe('section headings', () => {
    const headings = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[data-report-section] td')];

    it('keep the look they always had by default: the results’ size, black, over a thin grey line', () => {
      const host = render({ report: sampleReport() }).nativeElement as HTMLElement;
      for (const cell of headings(host)) {
        // No size of its own: it inherits the page's.
        expect(cell.style.fontSize).toBe('');
        expect(cell.style.color).toBe('rgb(0, 0, 0)');
        expect(cell.style.borderBottomWidth).toBe('1px');
        expect(cell.style.borderBottomStyle).toBe('solid');
        expect(cell.style.borderBottomColor).toBe('rgb(204, 204, 204)');
      }
    });

    it('take the size, colour and line the template sets', () => {
      const host = render({
        report: sampleReport(),
        chrome: completeTemplate({
          body: {
            sectionFontSize: 15,
            sectionColor: '#1e3a5f',
            sectionBorderWidth: 3,
            sectionBorderStyle: 'dotted',
            sectionBorderColor: '#ff0000',
          },
        }),
      }).nativeElement as HTMLElement;

      const cells = headings(host);
      expect(cells).toHaveLength(3);
      for (const cell of cells) {
        expect(cell.style.fontSize).toBe('15px');
        expect(cell.style.color).toBe('rgb(30, 58, 95)');
        expect(cell.style.borderBottomWidth).toBe('3px');
        expect(cell.style.borderBottomStyle).toBe('dotted');
        expect(cell.style.borderBottomColor).toBe('rgb(255, 0, 0)');
      }
    });

    it('draw no line at width 0', () => {
      const host = render({
        report: sampleReport(),
        chrome: completeTemplate({ body: { sectionBorderWidth: 0 } }),
      }).nativeElement as HTMLElement;
      expect(headings(host).every((cell) => cell.style.borderBottomStyle === '')).toBe(true);
    });

    it('follow the template of the test they belong to', () => {
      // The urine test is the one with sections; the first test's template is not its own.
      const report = sampleReport();
      const tests = report.tests.map((test) =>
        test.parameters.some((parameter) => parameter.section)
          ? { ...test, template: { body: { sectionFontSize: 18 } } }
          : test,
      );
      const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;
      expect(headings(host).map((cell) => cell.style.fontSize)).toEqual(['18px', '18px', '18px']);
    });
  });

  describe('a test with one value', () => {
    const labels = (host: HTMLElement) =>
      [...host.querySelectorAll('[data-report-one-row] [data-report-label]')].map((cell) =>
        cell.textContent?.replace(/\s+/g, ' ').trim(),
      );

    it('prints as ONE row under the test’s name, even where its value is called something else', () => {
      const host = render({ report: sampleReport() }).nativeElement as HTMLElement;

      // "HBs Antigen" over "HBs Ag" said one thing twice; the names do not have to match.
      expect(labels(host)).toEqual(['HBs Antigen', 'HCV Antibody']);
      expect(host.querySelectorAll('[data-report-one-row] [data-report-test-name]')).toHaveLength(0);
      expect(host.querySelector('[data-report-one-row]')?.textContent).toContain('Negative');
      // A test with several values keeps its name row.
      expect([...host.querySelectorAll('[data-report-test-name]')].map((row) => row.textContent?.trim())).toEqual([
        'Complete Blood Count',
        'Urine Analysis',
      ]);
    });

    it('takes the report key the lab set for printing over the test’s name', () => {
      const report = sampleReport();
      const tests = report.tests.map((test) =>
        test.name === 'HBs Antigen'
          ? { ...test, parameters: [{ ...test.parameters[0], reportKey: 'HBsAg' }] }
          : test,
      );
      const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;
      expect(labels(host)).toEqual(['HBsAg', 'HCV Antibody']);
    });

    it('carries what a name row would have — the specimen — under its name, and never «Amended»', () => {
      const report = sampleReport();
      const tests = report.tests.map((test) => (test.name === 'HBs Antigen' ? { ...test, isAmended: true } : test));
      const host = render({
        report: { ...report, tests },
        chrome: completeTemplate({ body: { showSampleType: true } }),
      }).nativeElement as HTMLElement;

      const [hbs] = labels(host);
      expect(hbs).toContain('HBs Antigen');
      expect(hbs).toContain('Specimen: Blood');
      // The owner, 2026-12-06: the word never prints, whatever the result says.
      expect(host.textContent).not.toContain('Amended');
    });

    it('prints under its name like any other when the template turns the setting off', () => {
      const host = render({
        report: sampleReport(),
        chrome: completeTemplate({ body: { singleValueOneRow: false } }),
      }).nativeElement as HTMLElement;

      expect(host.querySelector('[data-report-one-row]')).toBeNull();
      expect([...host.querySelectorAll('[data-report-test-name]')].map((row) => row.textContent?.trim())).toEqual([
        'Complete Blood Count',
        'HBs Antigen',
        'HCV Antibody',
        'Urine Analysis',
      ]);
      // And the value keeps its own name.
      expect(host.textContent).toContain('HBs Ag');
    });

    it('follows each test’s own template, so a lab can keep a name row for some tests', () => {
      const report = sampleReport();
      const tests = report.tests.map((test) =>
        test.name === 'HCV Antibody' ? { ...test, template: { body: { singleValueOneRow: false } } } : test,
      );
      const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;

      expect(labels(host)).toEqual(['HBs Antigen']);
      expect([...host.querySelectorAll('[data-report-test-name]')].map((row) => row.textContent?.trim())).toContain(
        'HCV Antibody',
      );
    });
  });

  it('prints what the analysis said of its own numbers, under its values', () => {
    const host = render({ report: sampleReport() }).nativeElement as HTMLElement;
    const lines = [...host.querySelectorAll('[data-report-interpretation]')];

    expect(lines).toHaveLength(1);
    expect(lines[0].textContent).toContain('Thrombocytopenia');
    expect(lines[0].textContent).toContain('Correlation with previous platelet counts');
    // Inside the blood count's own row group, across every column.
    expect(lines[0].closest('[data-report-test]')?.textContent).toContain('Complete Blood Count');
    expect(lines[0].querySelector('td')?.getAttribute('colspan')).toBe('5');
  });

  it('prints an auto comment on ONE line: the title in bold, then its text after a colon', () => {
    const host = render({ report: sampleReport() }).nativeElement as HTMLElement;
    const line = host.querySelector('[data-report-interpretation]')!;
    const title = line.querySelector<HTMLElement>('[data-interpretation-title]')!;
    const text = line.querySelector<HTMLElement>('[data-interpretation-text]')!;

    expect(title.classList).toContain('font-bold');
    expect(title.textContent?.trim()).toBe('Thrombocytopenia:');
    // Inline, not a block each: the text runs on after the title.
    expect(title.classList).not.toContain('block');
    expect(text.classList).not.toContain('block');
    expect(line.textContent?.replace(/\s+/g, ' ').trim()).toMatch(/^Thrombocytopenia: Thrombocytopenia is present\./);
  });

  it('does not double a colon the title already ends with, nor add one with no text after it', () => {
    const report = sampleReport();
    const tests = report.tests.map((test) => ({
      ...test,
      interpretations: test.interpretations?.length
        ? [{ ...test.interpretations[0], title: 'Note:' }, { ...test.interpretations[0], title: 'Alone', text: '' }]
        : test.interpretations,
    }));
    const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;
    const titles = [...host.querySelectorAll('[data-interpretation-title]')].map((el) => el.textContent?.trim());
    expect(titles).toEqual(['Note:', 'Alone']);
  });

  it('prints nothing of the kind for an analysis whose lab configured no rules', () => {
    const report = sampleReport();
    const tests = report.tests.map((test) => ({ ...test, interpretations: [] }));
    const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;
    expect(host.querySelector('[data-report-interpretation]')).toBeNull();
  });

  it('never prints when a result was verified — only who verified it', () => {
    const english = render({ report: sampleReport() }).nativeElement as HTMLElement;
    const meta = english.querySelector('[data-report-test-meta]')?.textContent ?? '';
    expect(meta).toContain('Verified by: supervisor');
    expect(english.textContent).not.toMatch(/Verified(?! by)/);

    const arabic = render({ report: { ...sampleReport(), language: 'ar' } }).nativeElement as HTMLElement;
    expect(arabic.textContent).not.toContain('تاريخ الاعتماد');
    expect(arabic.textContent).toContain('اعتمده');
  });

  it('keeps a test’s name and a section heading off the foot of a PDF page', () => {
    const host = render({ report: sampleReport() }).nativeElement as HTMLElement;
    const kept = [...host.querySelectorAll('[data-keep-with-next]')];
    expect(kept.length).toBeGreaterThan(0);
    expect(
      kept.every((row) => row.hasAttribute('data-report-test-name') || row.hasAttribute('data-report-section')),
    ).toBe(true);
  });

  it('prints no category heading for a test whose category the API could not read', () => {
    const report = sampleReport();
    const host = render({
      report: { ...report, tests: report.tests.map((test) => ({ ...test, category: null })) },
    }).nativeElement as HTMLElement;
    expect(host.querySelector('[data-report-category]')).toBeNull();
  });

  it('prints a parameter’s report key in place of its name, and the name where it has none', () => {
    const text = (render({ report: sampleReport() }).nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('WBCs');
    expect(text).not.toContain('White Blood Cells');
    expect(text).toContain('Haemoglobin');
  });

  it('prints the age the patient was on the visit, in place of the date of birth', () => {
    const report = sampleReport();
    const host = render({
      report: {
        ...report,
        patient: { ...report.patient, dateOfBirth: '1990-05-14' },
        visit: { ...report.visit, createdAt: '2026-09-15T10:00:00' },
      },
      // The unframed block, where the age prints in its own labelled line.
      chrome: completeTemplate({ body: { patientBorder: false } }),
    }).nativeElement as HTMLElement;

    const age = host.querySelector('[data-report-age]')?.textContent ?? '';
    expect(age).toContain('Age:');
    // The age on the visit day — a reprint next year prints the same line.
    expect(age).toContain('36 years');
    // Past the first birthday, years only: no months, no days.
    expect(age).not.toContain('month');
    expect(host.textContent).not.toContain('Date of birth');
    expect(host.textContent).not.toContain('1990');
  });

  it('prints the age in Arabic where the lab prints in Arabic', () => {
    const report = sampleReport();
    const host = render({
      report: {
        ...report,
        language: 'ar',
        patient: { ...report.patient, dateOfBirth: '1990-05-14' },
        visit: { ...report.visit, createdAt: '2026-09-15T10:00:00' },
      },
      chrome: completeTemplate({ body: { patientBorder: false } }),
    }).nativeElement as HTMLElement;

    expect(host.querySelector('[data-report-age]')?.textContent).toContain('36 سنة');
  });

  it('prints the lab’s own fields where the letterhead places them, and nothing for one the profile no longer has', () => {
    const PNG = 'data:image/png;base64,iVBORw0KGgo=';
    const minimal = letterheadPreset('minimal');
    const letterhead: Letterhead = {
      ...minimal,
      header: {
        ...minimal.header,
        rows: [
          {
            start: [{ type: 'customField', key: 'qr', height: 40 }],
            center: [
              { type: 'customField', key: 'cr', label: 'C.R.' },
              { type: 'customField', key: 'gone', label: 'Gone' },
            ],
            end: [],
            startAlign: 'start',
            centerAlign: 'center',
            endAlign: 'end',
            divider: false,
          },
        ],
      },
    };
    const host = render({
      report: sampleReport({
        ...SAMPLE_LAB,
        customFields: [
          { key: 'cr', label: 'Commercial register', kind: 'text', text: '123456' },
          { key: 'qr', label: 'QR code', kind: 'image', image: PNG },
        ],
      }),
      letterhead,
    }).nativeElement as HTMLElement;

    const header = host.querySelector('[data-report-part="header"]') as HTMLElement;
    expect(header.textContent).toContain('C.R. 123456');
    expect(header.querySelector('img')?.getAttribute('src')).toBe(PNG);
    // A field the profile dropped prints nothing at all — not even its label.
    expect(header.textContent).not.toContain('Gone');
  });

  it('starts a page at a full-page test and at the test after it, and draws the break on screen only', () => {
    const report = sampleReport();
    const tests = report.tests.slice(0, 3).map((test, index) => ({ ...test, fullPage: index === 1 }));
    const fixture = render({ report: { ...report, tests } });
    const host = fixture.nativeElement as HTMLElement;
    const testBlocks = () => [...host.querySelectorAll<HTMLElement>('[data-report-group]')];

    // The two virology tests cannot share a table across a forced page.
    expect(testBlocks().map((block) => block.hasAttribute('data-page-break'))).toEqual([false, true, true]);
    // The category heading comes back on the new page.
    expect(testBlocks()[2].querySelector('[data-report-category]')?.textContent?.trim()).toBe('Virology');
    expect(testBlocks()[1].classList).toContain('break-before-page');
    expect(testBlocks()[1].style.borderTop).toContain('dashed');

    fixture.componentRef.setInput('mode', 'print');
    fixture.detectChanges();
    expect(testBlocks().map((block) => block.hasAttribute('data-page-break'))).toEqual([false, true, true]);
    expect(testBlocks()[1].style.borderTop).toBe('');
  });

  it('prints a count’s histograms at the top of the column beside it, each in the same frame — drawn, or the analyser’s picture', () => {
    const report = sampleReport();
    const curve = Array.from({ length: 64 }, (_, i) => Math.round(100 * Math.exp(-((i - 30) ** 2) / 80)));
    const tests = report.tests.map((test, index) =>
      index === 0
        ? {
            ...test,
            histograms: [
              { kind: 'wbc' as const, points: curve, lines: [10, 40] },
              { kind: 'rbc' as const, src: 'data:image/png;base64,iVBORw0KGgo=' },
              { kind: 'other' as const, name: 'Retic scatter', points: curve },
            ],
          }
        : test,
    );
    const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;

    const figures = [...host.querySelectorAll<HTMLElement>('[data-report-histogram]')];
    expect(figures.map((figure) => figure.getAttribute('data-kind'))).toEqual(['wbc', 'rbc', 'other']);
    expect(figures.map((figure) => figure.querySelector('[data-histogram-title]')?.textContent?.trim())).toEqual(['WBC', 'RBC', 'Retic scatter']);
    // Drawn from its numbers, its dividing lines dashed…
    expect(figures[0].querySelector('[data-histogram-curve]')).not.toBeNull();
    expect(figures[0].querySelectorAll('[data-histogram-divider]').length).toBe(2);
    // …or the analyser's own picture, in the same box.
    expect(figures[1].querySelector<HTMLImageElement>('[data-histogram-image]')?.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
    // Above anything else in the column, and the column is headed by them.
    const cell = figures[0].closest('[data-report-images]')!;
    expect(cell.firstElementChild?.hasAttribute('data-report-histogram')).toBe(true);
    expect(host.textContent).toContain('Histograms');
  });

  it('gives an ANALYSIS marked for it a page of its own, whatever its template — and the first never a break', () => {
    const report = sampleReport();
    // The sample is CBC, HBs Ag, HCV Ab, urine: the blood count and the urine analysis are the big ones.
    const tests = report.tests.map((test, index) => ({ ...test, fullPage: index === 0 || index === 3 }));
    const host = render({ report: { ...report, tests } }).nativeElement as HTMLElement;
    const blocks = [...host.querySelectorAll<HTMLElement>('[data-report-group]')];

    // The CBC is first: no break before it, but the virology after it starts the next page,
    // the two virology tests share it, and the urine analysis takes one more.
    expect(blocks.map((block) => block.hasAttribute('data-page-break'))).toEqual([false, true, true]);
    expect(blocks.map((block) => block.querySelectorAll('[data-report-test]').length)).toEqual([1, 2, 1]);
  });

  it('breaks nowhere by default — and a design never breaks a page, even one saved with the old switch', () => {
    const plain = render({ report: sampleReport() }).nativeElement as HTMLElement;
    expect(plain.querySelector('[data-page-break]')).toBeNull();

    // A design read raw from a server that has not moved its switch onto the tests yet.
    const old = { body: { fullPage: true } } as unknown as Parameters<typeof completeTemplate>[0];
    const designed = render({ report: sampleReport(), chrome: completeTemplate(old) }).nativeElement as HTMLElement;
    expect(designed.querySelector('[data-page-break]')).toBeNull();
    const tests = sampleReport().tests.map((test) => ({ ...test, template: old }));
    const perTest = render({ report: { ...sampleReport(), tests } }).nativeElement as HTMLElement;
    expect(perTest.querySelector('[data-page-break]')).toBeNull();
  });
});
