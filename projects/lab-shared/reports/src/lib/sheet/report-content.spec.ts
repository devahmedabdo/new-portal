import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { fillReportContent } from './report-content';
import { PartialTemplate, ReportTest, VisitReport, completeTemplate } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

const TEST = {
  name: 'Complete Blood Count',
  code: 'CBC',
  parameters: [
    { name: 'Haemoglobin', code: 'HGB', value: '11.2', unit: 'g/dL', flag: 'low', normalFrom: 13, normalTo: 17 },
    {
      name: 'Neutrophils',
      code: 'NEUT%',
      value: '62',
      unit: '%',
      flag: 'normal',
      absolute: { name: 'Neutrophils (abs)', code: 'NEUT-ABS', value: '4.3', unit: '10^3/uL', flag: 'normal' },
    },
  ],
} as unknown as ReportTest;

const context = {
  test: TEST,
  report: {
    patient: { name: 'Sample Patient', code: 'P-1' },
    visit: { code: 'V-9', createdAt: '2026-09-01T09:00:00.000Z' },
  },
  age: '34 years',
  sex: 'Male',
  date: '01/09/2026',
  rangeOf: (p: { normalFrom?: number | null; normalTo?: number | null }) =>
    p.normalFrom != null && p.normalTo != null ? `${p.normalFrom} – ${p.normalTo}` : '',
  flagOf: (flag: string | null | undefined) => (flag === 'low' ? 'L' : ''),
} as unknown as Parameters<typeof fillReportContent>[1];

/**
 * An analysis's report WRITTEN by the laboratory, with the readings filled in.
 *
 * This is the answer to "a component for every analysis": the wording is text
 * somebody types on the settings screen, and the print substitutes the values.
 */
describe('filling a written report', () => {
  it('puts a reading’s value where its code is named', () => {
    expect(fillReportContent('Haemoglobin is {{HGB}} today.', context)).toBe(
      'Haemoglobin is 11.2 today.',
    );
  });

  it('matches a code whatever case it was written in', () => {
    // A laboratory writing a template should not have to remember whether the
    // catalogue spelled it HGB or hgb.
    expect(fillReportContent('{{hgb}} {{Hgb}} {{HGB}}', context)).toBe('11.2 11.2 11.2');
  });

  it('reads the unit, the interval, the flag and the name of a reading', () => {
    expect(
      fillReportContent('{{HGB.name}}: {{HGB}} {{HGB.unit}} ({{HGB.range}}) {{HGB.flag}}', context),
    ).toBe('Haemoglobin: 11.2 g/dL (13 – 17) L');
  });

  it('knows the patient, the visit and the analysis', () => {
    expect(
      fillReportContent(
        '{{test.name}} for {{patient.name}} ({{patient.code}}, {{patient.sex}}, {{patient.age}}) — visit {{visit.code}} on {{visit.date}}',
        context,
      ),
    ).toBe('Complete Blood Count for Sample Patient (P-1, Male, 34 years) — visit V-9 on 01/09/2026');
  });

  it('names the absolute half of a pair as a reading of its own', () => {
    expect(fillReportContent('{{NEUT%}} % = {{NEUT-ABS}} {{NEUT-ABS.unit}}', context)).toBe(
      '62 % = 4.3 10^3/uL',
    );
  });

  it('leaves an unknown placeholder ON the page', () => {
    // Printing nothing would turn a typo into a blank space on a patient's
    // report — indistinguishable from a reading the analyser never produced.
    expect(fillReportContent('WBC is {{WBCC}} and HGB is {{HGB}}', context)).toBe(
      'WBC is {{WBCC}} and HGB is 11.2',
    );
  });

  it('tolerates spaces inside the braces, and empty content', () => {
    expect(fillReportContent('{{ HGB }}', context)).toBe('11.2');
    expect(fillReportContent('', context)).toBe('');
  });
});

/** What the sheet does with it. */
function render(template: PartialTemplate): HTMLElement {
  const base = sampleReport();
  const report: VisitReport = { ...base, tests: [{ ...base.tests[0], ...TEST } as ReportTest] };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report);
  fixture.componentRef.setInput('chrome', completeTemplate(template));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('a written report on the page', () => {
  const CONTENT =
    '<p>Haemoglobin <b>{{HGB}}</b> {{HGB.unit}}</p><p>Reported for {{patient.name}}</p>';

  it('prints the written report instead of the table’s rows', () => {
    const host = render({ body: { layout: 'custom', customContent: CONTENT } });
    const block = host.querySelector('[data-report-written] td')!;

    expect(block.textContent).toContain('Haemoglobin 11.2 g/dL');
    expect(block.textContent).toContain('Reported for Sample Patient');
    expect(block.querySelector('b')?.textContent).toBe('11.2');
    expect(host.querySelectorAll('[data-report-value]')).toHaveLength(0);
  });

  it('prints it through the sanitizer', () => {
    // The content is typed by a laboratory; a template is not a licence to put
    // a script on a patient's report.
    const host = render({
      body: { layout: 'custom', customContent: '<p>{{HGB}}<img src="x" onerror="alert(1)"></p>' },
    });
    const block = host.querySelector('[data-report-written] td')!;

    expect(block.innerHTML).not.toContain('onerror');
    expect(block.textContent).toContain('11.2');
  });

  it('keeps the inline styles the laboratory wrote', () => {
    // Angular's own sanitizer drops every `style` attribute, so a pasted form
    // used to print as bare text.
    const host = render({
      body: {
        layout: 'custom',
        customContent: '<div style="border:1px solid #888;text-align:center;position:fixed">{{HGB}}</div>',
      },
    });
    const box = host.querySelector('[data-report-written] td div')!;

    expect(box.getAttribute('style')).toBe('border: 1px solid #888; text-align: center');
    expect(box.textContent).toBe('11.2');
  });

  it('keeps the analysis’s name, note and interpretation around it', () => {
    const host = render({ body: { layout: 'custom', customContent: CONTENT } });

    expect(host.querySelector('[data-report-test-name]')?.textContent).toContain('Complete Blood Count');
    expect(host.querySelector('[data-report-written]')).not.toBeNull();
  });

  it('fills the table, so the row does not run short of a column', () => {
    const host = render({ body: { layout: 'custom', customContent: CONTENT } });
    const table = host.querySelector('[data-report-group] table')!;
    const columns = table.querySelectorAll('[data-report-columns] th').length;
    const row = table.querySelector('[data-report-written]')!;
    const spans = [...row.children].reduce(
      (total, cell) => total + Number(cell.getAttribute('colspan') ?? 1),
      0,
    );

    expect(spans).toBe(columns);
  });

  it('prints nothing of its own when the template holds no content yet', () => {
    const host = render({ body: { layout: 'custom', customContent: '' } });
    expect(host.querySelector('[data-report-written] td')?.textContent?.trim()).toBe('');
  });
});

/** `valueBorder`: a box round each value, as on a printed form. */
describe('a frame round every value', () => {
  it('draws none unless the template asks', () => {
    const host = render({});
    const value = host.querySelector('[data-report-value] [data-report-value-text]') as HTMLElement;

    expect(value.textContent).toBe('11.2');
    expect(value.style.border).toBe('');
    expect(value.className).toBe('');
  });

  it('frames the value, and the absolute half of a pair, in the table', () => {
    const host = render({ body: { valueBorder: true, valueBorderStyle: 'dashed' } });
    const rows = host.querySelectorAll('[data-report-value]');
    const first = rows[0].querySelector('[data-report-value-text]') as HTMLElement;
    // The value cell — the label cell carries an "(Absolute)" line of its own.
    const valueCell = rows[1].querySelector('[data-report-value-text]')!.parentElement!;
    const pair = valueCell.querySelector('[data-report-absolute] span') as HTMLElement;

    expect(first.style.borderStyle).toBe('dashed');
    expect(first.className).toContain('inline-block');
    expect(pair.textContent).toBe('4.3');
    expect(pair.style.borderStyle).toBe('dashed');
  });

  it('frames the value when the readings print in two columns', () => {
    const host = render({ body: { layout: 'twoColumns', valueBorder: true } });
    const value = host.querySelector('[data-report-reading] [data-report-value-text]') as HTMLElement;

    expect(value.textContent).toBe('11.2');
    expect(value.style.borderStyle).toBe('solid');
  });
});

/**
 * The picture, placed by whoever writes the report.
 *
 * A written report that says "the sediment showed" wants the photograph on the
 * next line, not in a column three inches to the side — and it must not print
 * in both places, which is the one thing worse than either.
 */
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function withImages(images: { src: string; caption?: string }[]): ReportTest {
  return { ...TEST, images } as ReportTest;
}

describe('placing a picture in a written report', () => {
  const withTest = (test: ReportTest, over: Record<string, unknown> = {}) =>
    ({ ...(context as object), test, ...over }) as Parameters<typeof fillReportContent>[1];

  it('puts the attached picture where it is named', () => {
    const html = fillReportContent(
      '<p>Sediment:</p>{{image}}',
      withTest(withImages([{ src: PIXEL, caption: 'Pus cells, ×400' }])),
    );

    expect(html).toContain(`src="${PIXEL}"`);
    expect(html).toContain('Pus cells, ×400');
  });

  it('counts them from one, as somebody writing counts', () => {
    const html = fillReportContent(
      '{{image.2}}',
      withTest(withImages([{ src: PIXEL, caption: 'first' }, { src: PIXEL, caption: 'second' }])),
    );

    expect(html).toContain('second');
    expect(html).not.toContain('first');
  });

  it('takes all of them at once', () => {
    const html = fillReportContent(
      '{{images}}',
      withTest(withImages([{ src: PIXEL, caption: 'one' }, { src: PIXEL, caption: 'two' }])),
    );

    expect(html.match(/<figure/g)).toHaveLength(2);
    expect(html).toContain('one');
    expect(html).toContain('two');
  });

  it('sizes it by the template’s own millimetres', () => {
    const html = fillReportContent(
      '{{image}}',
      withTest(withImages([{ src: PIXEL }]), { imageMaxHeight: 120 }),
    );

    expect(html).toContain('max-height:120mm');
  });

  it('escapes a caption, which a laboratory typed', () => {
    const html = fillReportContent(
      '{{image}}',
      withTest(withImages([{ src: PIXEL, caption: '<script>alert(1)</script>' }])),
    );

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('leaves the placeholder on the page when there is no such picture', () => {
    // A picture that is not there and a placeholder that printed nothing look
    // identical on paper.
    expect(fillReportContent('{{image.3}}', withTest(withImages([{ src: PIXEL }])))).toBe('{{image.3}}');
    expect(fillReportContent('{{image}}', withTest(withImages([])))).toBe('{{image}}');
  });
});

describe('a placed picture is not printed twice', () => {
  const content = '<p>Sediment</p>{{image}}';

  it('drops the pictures column for an analysis that places its own', () => {
    const base = sampleReport();
    const test = { ...base.tests[0], ...TEST, images: [{ src: PIXEL }] } as ReportTest;

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ReportSheet);
    fixture.componentRef.setInput('report', { ...base, tests: [test] });
    fixture.componentRef.setInput(
      'chrome',
      completeTemplate({ body: { layout: 'custom', customContent: content } }),
    );
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    // Once, inside the written report — and no column opened beside it.
    expect(host.querySelectorAll('img')).toHaveLength(1);
    expect(host.querySelector('[data-report-images]')).toBeNull();
    // At the template's height ON THE PAGE, not only in the filled text: the
    // sanitizer the sheet used before dropped the style that carries it.
    expect(host.querySelector('[data-report-written] img')!.getAttribute('style')).toContain('max-height: 90mm');
  });

  it('keeps the column for a written report that names no picture', () => {
    const base = sampleReport();
    const test = { ...base.tests[0], ...TEST, images: [{ src: PIXEL }] } as ReportTest;

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ReportSheet);
    fixture.componentRef.setInput('report', { ...base, tests: [test] });
    fixture.componentRef.setInput(
      'chrome',
      completeTemplate({ body: { layout: 'custom', customContent: '<p>No picture named</p>' } }),
    );
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('[data-report-images] img')).not.toBeNull();
  });
});

/**
 * The analyser's histograms where the written report puts them (2026-12-09,
 * the owner's blood count: «فوق على اليمين الهيستوجرام تحت بعض»).
 */
describe('histograms in a written report', () => {
  const curve = Array.from({ length: 64 }, (_, x) => Math.round(100 * Math.exp(-((x - 30) ** 2) / 120)));
  const WITH = {
    ...TEST,
    histograms: [
      { kind: 'wbc', points: curve, lines: [10, 50] },
      { kind: 'rbc', src: PIXEL },
      { kind: 'plt', points: curve },
    ],
  } as unknown as ReportTest;
  const fill = (content: string, test: ReportTest = WITH) => fillReportContent(content, { ...context, test });

  it('draws each where it is named: a curve from numbers as an SVG picture, the analyser’s own picture as it is', () => {
    const wbc = fill('{{histogram.wbc}}');
    expect(wbc).toContain('WBC');
    expect(wbc).toContain('src="data:image/svg+xml;base64,');
    // The curve and its two dividing lines, inside the picture.
    const svg = atob(wbc.match(/base64,([^"]+)"/)![1]);
    expect(svg.match(/<line /g)).toHaveLength(2);
    expect(fill('{{ histogram.RBC }}')).toContain(`src="${PIXEL}"`);
  });

  it('draws all of them, one under the other, for {{histograms}}', () => {
    const all = fill('{{histograms}}');
    expect(all.match(/<figure/g)).toHaveLength(3);
    expect(all.indexOf('WBC')).toBeLessThan(all.indexOf('RBC'));
  });

  it('prints NOTHING for a histogram the result has not got — a count typed by hand reads right', () => {
    expect(fill('<p>{{histogram.wbc}}</p>', TEST)).toBe('<p></p>');
    expect(fill('{{histograms}}', TEST)).toBe('');
  });

  it('leaves a name it does not know on the page, as every other placeholder', () => {
    expect(fill('{{histogram}} {{histogram.nrbc}}')).toBe('{{histogram}} {{histogram.nrbc}}');
  });

  function sheet(content: string): HTMLElement {
    const base = sampleReport();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ReportSheet);
    fixture.componentRef.setInput('report', { ...base, tests: [{ ...base.tests[0], ...WITH }] });
    fixture.componentRef.setInput('chrome', completeTemplate({ body: { layout: 'custom', customContent: content } }));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('on the page: kept by the report’s HTML cleaner, and no histogram column beside it', () => {
    const host = sheet('<table><tr><td>{{HGB}}</td><td>{{histogram.wbc}}{{histogram.rbc}}{{histogram.plt}}</td></tr></table>');
    const pictures = Array.from(host.querySelectorAll<HTMLImageElement>('[data-report-written] img'));
    expect(pictures.map((img) => img.getAttribute('src')!.slice(0, 26))).toEqual([
      'data:image/svg+xml;base64,',
      PIXEL.slice(0, 26),
      'data:image/svg+xml;base64,',
    ]);
    expect(host.querySelector('[data-report-histogram]')).toBeNull();
    expect(host.querySelector('[data-report-images]')).toBeNull();
  });

  it('keeps the column for a written report that names no histogram', () => {
    const host = sheet('<p>{{HGB}}</p>');
    expect(host.querySelectorAll('[data-report-histogram]')).toHaveLength(3);
  });
});

/** One design for every laboratory's blood count (2026-12-09): rows that print only where the reading is. */
describe('a block printed only when its reading is there', () => {
  const fill = (content: string, test: ReportTest = TEST) => fillReportContent(content, { ...context, test });

  it('keeps what is between for a reading with a value, filled like the rest', () => {
    expect(fill('<tr>{{#HGB}}<td>Hb {{HGB}}</td>{{/HGB}}</tr>')).toBe('<tr><td>Hb 11.2</td></tr>');
    // The absolute half of a pair is a reading of its own here too.
    expect(fill('{{#NEUT-ABS}}abs {{NEUT-ABS}}{{/NEUT-ABS}}')).toBe('abs 4.3');
  });

  it('drops it for a reading the analysis has not got — an older blood count with no PDW', () => {
    expect(fill('<table><tr><td>Hb</td></tr>{{#PDW}}<tr><td>PDW {{PDW}}</td></tr>{{/PDW}}</table>')).toBe('<table><tr><td>Hb</td></tr></table>');
  });

  it('drops it for a reading left empty — a 3-part analyser’s basophils', () => {
    const empty = { ...TEST, parameters: [...TEST.parameters, { name: 'Basophils', code: 'BASO%', value: '', unit: '%', flag: null }] } as unknown as ReportTest;
    expect(fill('{{# baso% }}<tr>{{BASO%}}</tr>{{/ BASO% }}after', empty)).toBe('after');
  });

  it('takes each block on its own, in order', () => {
    expect(fill('{{#HGB}}a{{/HGB}}{{#PDW}}b{{/PDW}}{{#HGB}}c{{/HGB}}')).toBe('ac');
  });
});

describe('a value in its flag’s colour', () => {
  const fill = (content: string) => fillReportContent(content, context);

  it('colours an abnormal value as the flag column does, and leaves a normal one as it is', () => {
    expect(fill('{{HGB.colored}}')).toBe('<span style="color:#1d4ed8">11.2</span>');
    expect(fill('{{NEUT%.colored}}')).toBe('62');
  });

  it('bolds a critical one', () => {
    const critical = { ...TEST, parameters: [{ ...TEST.parameters[0], flag: 'critical_high', value: '22' }] } as unknown as ReportTest;
    expect(fillReportContent('{{HGB.colored}}', { ...context, test: critical })).toBe('<span style="color:#6d28d9;font-weight:bold">22</span>');
  });
});
