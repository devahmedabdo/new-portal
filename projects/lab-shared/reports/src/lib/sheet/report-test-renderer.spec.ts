import { ChangeDetectionStrategy, Component, input, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { ReportBodyConfig, ReportLanguage, ReportTest, VisitReport } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';
import { provideReportTestRenderers, rendererFor } from './report-test-renderer';

/**
 * A component that draws ONE analysis its own way — here, the two-column shape
 * a semen analysis reads as, standing in for whatever a laboratory needs.
 */
@Component({
  selector: 'lab-test-semen-report',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section data-semen-report>
      <h3>{{ test().name }} — {{ lang() }}</h3>
      <div data-columns>
        @for (parameter of test().parameters; track $index) {
          <span data-reading>{{ parameter.name }}: {{ parameter.value }}</span>
        }
      </div>
      <span data-mode>{{ mode() }}</span>
      <span data-font>{{ body().fontSize }}</span>
    </section>
  `,
})
class SemenReport {
  readonly test = input.required<ReportTest>();
  readonly body = input.required<ReportBodyConfig>();
  readonly lang = input.required<ReportLanguage>();
  readonly mode = input.required<string>();
}

function report(over: Partial<ReportTest> = {}): VisitReport {
  const base = sampleReport();
  const test: ReportTest = {
    ...base.tests[0],
    name: 'Semen Analysis',
    code: 'SEMEN',
    category: 'Andrology',
    parameters: [
      { name: 'Volume', value: '3.0', unit: 'mL', flag: 'normal' },
      { name: 'Count', value: '45', unit: 'M/mL', flag: 'normal' },
    ],
    ...over,
  } as ReportTest;
  return { ...base, tests: [test, base.tests[1]] };
}

function render(registered: boolean, over: Partial<ReportTest> = {}): HTMLElement {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...(registered ? provideReportTestRenderers([{ code: 'SEMEN', component: SemenReport }]) : []),
    ],
  });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report(over));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

/**
 * Handing one analysis to a component of its own.
 *
 * The report draws every analysis as rows under a shared column header, which
 * is right for the hundreds that are a list of numbers and wrong for the few
 * that are not. A renderer replaces that analysis's block and nothing else: the
 * letterhead still repeats, the analyses around it still print the ordinary
 * way, and an analysis with no renderer registered cannot tell the difference.
 */
describe('a bespoke renderer for one analysis', () => {
  it('draws the registered analysis, and not its ordinary rows', () => {
    const host = render(true);
    const block = host.querySelector('[data-report-custom="SEMEN"]')!;

    expect(block).not.toBeNull();
    expect(block.querySelector('[data-semen-report]')).not.toBeNull();
    // The readings are the renderer's own, not the table's.
    expect(block.querySelectorAll('[data-report-value]')).toHaveLength(0);
    expect([...block.querySelectorAll('[data-reading]')].map((el) => el.textContent?.trim())).toEqual([
      'Volume: 3.0',
      'Count: 45',
    ]);
  });

  it('leaves every other analysis on the ordinary path', () => {
    const host = render(true);
    const ordinary = [...host.querySelectorAll('[data-report-test]')].filter(
      (block) => !block.hasAttribute('data-report-custom'),
    );

    expect(ordinary.length).toBeGreaterThan(0);
    expect(ordinary.some((block) => block.querySelector('[data-report-value]'))).toBe(true);
  });

  it('changes nothing at all when no renderer is registered', () => {
    const host = render(false);

    expect(host.querySelector('[data-report-custom]')).toBeNull();
    expect(host.querySelector('[data-semen-report]')).toBeNull();
    // The analysis prints its readings as any other does.
    expect(host.textContent).toContain('Volume');
    expect(host.querySelectorAll('[data-report-value]').length).toBeGreaterThan(0);
  });

  it('hands the renderer the analysis, its table settings, the report’s language and the mode', () => {
    const host = render(true);
    const block = host.querySelector('[data-semen-report]')!;

    expect(block.querySelector('h3')?.textContent).toContain('Semen Analysis');
    // The REPORT's language, not the app's.
    expect(block.querySelector('h3')?.textContent).toContain('en');
    expect(block.querySelector('[data-mode]')?.textContent).toBe('screen');
    expect(block.querySelector('[data-font]')?.textContent).toBe('12');
  });

  it('draws into one cell spanning the table, so the columns do not apply', () => {
    const host = render(true);
    const cell = host.querySelector('[data-report-rendered] td')!;

    expect(Number(cell.getAttribute('colspan'))).toBeGreaterThanOrEqual(3);
    expect(cell.closest('[data-report-test]')).not.toBeNull();
  });

  it('matches on the CODE, case-insensitively, and never on the name', () => {
    // A name is bilingual, gets renamed, and is not unique; a silent revert to
    // the ordinary layout because somebody tidied a name would be hard to explain.
    expect(rendererFor([{ code: 'semen', component: SemenReport }], { code: 'SEMEN' } as ReportTest)).toBe(
      SemenReport,
    );
    expect(rendererFor([{ code: 'SEMEN', component: SemenReport }], { name: 'SEMEN' } as ReportTest)).toBeNull();
    expect(rendererFor([{ code: 'SEMEN', component: SemenReport }], { code: 'CBC' } as ReportTest)).toBeNull();
    expect(rendererFor(null, { code: 'SEMEN' } as ReportTest)).toBeNull();
  });

  it('prints the analysis the ordinary way when the API sent no code', () => {
    // Which is every report from an API older than this.
    const host = render(true, { code: null });

    expect(host.querySelector('[data-report-custom]')).toBeNull();
    expect(host.querySelector('[data-semen-report]')).toBeNull();
  });
});
