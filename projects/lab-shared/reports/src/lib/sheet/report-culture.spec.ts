import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PartialTemplate, ReportCulture, ReportTest, VisitReport, completeTemplate } from '../report-design.models';
import { previewTest, sampleReport } from '../sample/report-sample';
import { antibiogram, cultureHtml, culturePanel, hasMic } from './report-culture';
import { ReportSheet } from './report-sheet';

/**
 * A culture prints for the reader who acts on it — a doctor choosing a drug.
 * By default each organism is a panel with its antibiotics in three columns,
 * ✓ Sensitive · ~ Intermediate · ✗ Resistant, so what works is read down one
 * column; a template may choose a table (a row per drug, a column per organism)
 * or one line per answer.
 */
const TWO: ReportCulture = {
  growth: 'growth',
  isolates: [
    {
      organism: { code: 'ECOLI', name: 'Escherichia coli' },
      count: '>100,000 CFU/mL',
      antibiotics: [
        { name: 'Nitrofurantoin', result: 'S' },
        { name: 'Fosfomycin', result: 'S' },
        { name: 'Ciprofloxacin', result: 'R', mic: '>4' },
      ],
    },
    {
      organism: { code: 'EFA', name: 'Enterococcus faecalis' },
      antibiotics: [
        { name: 'Ampicillin', result: 'S' },
        { name: 'nitrofurantoin', result: 'I' },
      ],
    },
  ],
};

function culture(value: ReportCulture | null, parameters: ReportTest['parameters'] = [], template: PartialTemplate | null = null): ReportTest {
  return {
    name: 'Urine Culture',
    code: 'UCS',
    category: 'Microbiology',
    sampleType: 'urine',
    isAmended: false,
    template,
    parameters,
    culture: value,
  } as ReportTest;
}

function render(tests: ReportTest[], language: 'ar' | 'en' = 'en', chrome?: PartialTemplate): HTMLElement {
  const report: VisitReport = { ...sampleReport(), tests };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report);
  fixture.componentRef.setInput('language', language);
  if (chrome) fixture.componentRef.setInput('chrome', completeTemplate(chrome));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const layout = (cultureLayout: 'panels' | 'table' | 'lists', more: object = {}): PartialTemplate =>
  ({ body: { cultureLayout, ...more } }) as PartialTemplate;

describe('a culture’s pieces', () => {
  it('groups an organism’s drugs by answer, in the order entered, a column per answer it has', () => {
    const panel = culturePanel(TWO.isolates[0]);
    expect(panel.columns).toEqual(['S', 'R']); // no intermediate: no empty column
    expect(panel.rows.map((row) => row.map((drug) => drug?.name ?? null))).toEqual([
      ['Nitrofurantoin', 'Ciprofloxacin'],
      ['Fosfomycin', null],
    ]);
    expect(panel.lists).toEqual([
      { answer: 'S', text: 'Nitrofurantoin, Fosfomycin' },
      { answer: 'R', text: 'Ciprofloxacin (MIC >4)' },
    ]);
    expect(culturePanel(TWO.isolates[0], false).lists[1].text).toBe('Ciprofloxacin');
  });

  it('the table lists each drug once across organisms, with an answer per organism', () => {
    const rows = antibiogram(TWO);
    expect(rows.map((row) => row.name)).toEqual(['Nitrofurantoin', 'Fosfomycin', 'Ciprofloxacin', 'Ampicillin']);
    expect(rows[0].results).toEqual(['S', 'I']);
    expect(rows[2].results).toEqual(['R', null]);
    expect(hasMic(rows)).toBe(true);
    expect(antibiogram({ growth: 'no_growth', isolates: [] })).toEqual([]);
  });
});

describe('a culture on the report — panels, by default', () => {
  it('says what grew, then each organism as a panel: its name and count, and its drugs under ✓ / ~ / ✗', () => {
    const host = render([culture(TWO)]);
    expect(text(host.querySelector('[data-report-culture-growth]'))).toBe('Culture result: Growth · 2 organisms isolated');

    // The name at the start of the band, the count at its end: two flex items.
    const organisms = [...host.querySelectorAll('[data-report-culture-organism]')];
    expect(text(organisms[0].querySelector('.italic'))).toBe('Escherichia coli');
    expect(text(organisms[0])).toContain('Colony count: >100,000 CFU/mL');
    expect(text(organisms[1])).toBe('2 Enterococcus faecalis');

    const headings = [...host.querySelectorAll('[data-report-culture-columns]')].map((row) =>
      [...row.querySelectorAll('[data-report-susceptibility]')].map(text),
    );
    expect(headings).toEqual([
      ['✓ Sensitive', '✗ Resistant'],
      ['✓ Sensitive', '~ Intermediate'],
    ]);

    const drugs = [...host.querySelectorAll('[data-report-drug]')].map((el) => `${el.getAttribute('data-report-drug')}:${text(el)}`);
    expect(drugs).toEqual([
      'S:Nitrofurantoin',
      'R:Ciprofloxacin MIC >4',
      'S:Fosfomycin',
      'S:Ampicillin',
      'I:nitrofurantoin',
    ]);
  });

  it('the MIC can be left off', () => {
    const host = render([culture(TWO, [], { body: { cultureMic: false } } as PartialTemplate)]);
    expect(host.textContent).not.toContain('MIC');
  });

  it('an organism with no sensitivity done says so', () => {
    const host = render([culture({ growth: 'growth', isolates: [{ organism: { name: 'Candida albicans' }, antibiotics: [] }] })]);
    expect(text(host.querySelector('[data-report-culture-untested]'))).toBe('Sensitivity not performed');
  });

  it('nothing grown is the one line, with no organism and no columns', () => {
    const host = render([culture({ growth: 'no_growth', isolates: [] })]);
    expect(text(host.querySelector('[data-report-culture-growth]'))).toBe('Culture result: No growth');
    expect(host.querySelector('[data-report-culture-organism]')).toBeNull();
    expect(host.querySelector('[data-report-culture-columns]')).toBeNull();
  });

  it('prints in the REPORT’s language', () => {
    const host = render([culture(TWO)], 'ar');
    expect(text(host.querySelector('[data-report-culture-growth]'))).toContain('نتيجة المزرعة: يوجد نمو');
    expect(text(host.querySelector('[data-report-culture-columns]'))).toContain('✓ حساس');
  });

  it('keeps its own readings under its name, rather than collapsing to one row', () => {
    const host = render([culture({ growth: 'no_growth', isolates: [] }, [{ name: 'Gram stain', value: 'Gram-negative bacilli', unit: '', flag: 'normal' }])]);
    expect(text(host.querySelector('[data-report-test-name]'))).toContain('Urine Culture');
    expect(host.querySelector('[data-report-one-row]')).toBeNull();
  });

  it('an analysis that is not a culture prints none of it', () => {
    const host = render([{ ...culture(null), parameters: [{ name: 'Glucose', value: '90', unit: 'mg/dL', flag: 'normal' }] }]);
    expect(host.querySelector('[data-report-culture-growth]')).toBeNull();
  });
});

describe('a culture on the report — the other layouts', () => {
  it('table: a row per antibiotic, a column per organism, resistance in bold', () => {
    const host = render([culture(TWO, [], layout('table'))]);
    expect(text(host.querySelector('[data-report-antibiogram-head]'))).toBe('Antibiotic 1. Escherichia coli 2. Enterococcus faecalis');
    const rows = [...host.querySelectorAll('[data-report-antibiogram-row]')];
    expect(text(rows[0])).toBe('Nitrofurantoin ✓ Sensitive ~ Intermediate');
    const resistant = rows[2].querySelector('[data-report-susceptibility="R"]')!;
    expect(resistant.classList.contains('font-bold')).toBe(true);
    expect(text(resistant)).toBe('✗ Resistant (MIC >4)');
    expect(text(rows[3])).toBe('Ampicillin — ✓ Sensitive');
  });

  it('lists: one line per answer, under each organism', () => {
    const host = render([culture(TWO, [], layout('lists'))]);
    const lines = [...host.querySelectorAll('[data-report-culture-list]')].map(text);
    expect(lines).toEqual([
      '✓ Sensitive to: Nitrofurantoin, Fosfomycin',
      '✗ Resistant to: Ciprofloxacin (MIC >4)',
      '✓ Sensitive to: Ampicillin',
      '~ Intermediate to: nitrofurantoin',
    ]);
  });
});

describe('a culture in a report the laboratory wrote', () => {
  const written = (content: string, more: object = {}): PartialTemplate =>
    ({ body: { layout: 'custom', customContent: content, ...more } }) as PartialTemplate;

  it('{{culture}} draws it where it is placed — and the rows below are not printed a second time', () => {
    const host = render([culture(TWO, [], written('<h2>Urine culture</h2>{{culture}}<p>Comment.</p>'))]);
    const cell = host.querySelector('[data-report-written]')!;
    expect(cell.textContent).toContain('Culture result');
    expect(cell.textContent).toContain('Escherichia coli');
    expect(cell.textContent).toContain('✓ Sensitive');
    expect(host.querySelector('[data-report-culture-growth]')).toBeNull();
  });

  it('{{culture.growth}} and {{culture.organisms}} go into a sentence', () => {
    const host = render([culture(TWO, [], written('<p>{{culture.growth}} of {{culture.organisms}} after 48 h.</p>'))]);
    expect(text(host.querySelector('[data-report-written]'))).toBe('Growth of Escherichia coli · Enterococcus faecalis after 48 h.');
    // Placed nowhere in the text: the culture still prints, under it.
    expect(host.querySelector('[data-report-culture-growth]')).not.toBeNull();
  });

  it('the markup follows the template’s layout', () => {
    expect(cultureHtml(TWO, { layout: 'lists' })).toContain('Sensitive to:');
    expect(cultureHtml(TWO, { layout: 'table' })).toContain('<th');
    expect(cultureHtml(TWO, { layout: 'panels', mic: false })).not.toContain('MIC');
    expect(cultureHtml(null)).toBe('');
  });
});

describe('the designer’s preview of a culture analysis', () => {
  it('draws a sample growth and sensitivities, so the layout can be judged', () => {
    const host = render([previewTest({ name: 'Urine Culture', isCulture: true, parameters: [] })]);
    expect(host.querySelector('[data-report-culture-organism]')!.textContent).toContain('Escherichia coli');
    expect(host.querySelectorAll('[data-report-culture-columns] [data-report-susceptibility]')).toHaveLength(3);
  });
});

describe('a preliminary culture report', () => {
  const preliminary = (stage: 'plated' | 'no_growth_yet' | 'growth' | 'sensitivity_set', hours: number, count?: string) =>
    ({ ...culture(null), preliminary: { stage, hours, count } }) as ReportTest;

  it('is banded as preliminary — a final report to follow — and says where the culture stood', () => {
    const host = render([preliminary('no_growth_yet', 24)]);
    expect(text(host.querySelector('[data-report-preliminary-label]'))).toBe('Preliminary report');
    expect(text(host.querySelector('[data-report-preliminary]'))).toContain('Final report to follow');
    expect(text(host.querySelector('[data-report-preliminary-text]'))).toBe('No growth after 24 hours of incubation.');
    // No sensitivities yet, and none pretended.
    expect(host.querySelector('[data-report-culture-growth]')).toBeNull();
  });

  it('a growth carries the colony count noted; it is worded in the report’s language', () => {
    expect(text(render([preliminary('growth', 18, '>100,000 CFU/mL')]).querySelector('[data-report-preliminary-text]'))).toBe(
      'Growth after 18 hours (>100,000 CFU/mL). Identification and sensitivity are in progress.',
    );
    const arabic = render([preliminary('no_growth_yet', 48)], 'ar');
    expect(text(arabic.querySelector('[data-report-preliminary-label]'))).toBe('تقرير مبدئي');
    expect(text(arabic.querySelector('[data-report-preliminary-text]'))).toBe('لا يوجد نمو بعد 48 ساعة من التحضين.');
  });
});
