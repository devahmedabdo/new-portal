import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { CultureDraft, MicrobiologyLists, culturePayload } from './culture.models';
import { CultureEntry } from './culture-entry';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const LISTS: MicrobiologyLists = {
  organisms: [
    { code: 'ECOLI', name: 'Escherichia coli', group: 'gram_negative', panel: 'GN-URINE' },
    { code: 'EFA', name: 'Enterococcus faecalis', group: 'gram_positive', panel: 'GP' },
  ],
  antibiotics: [
    { code: 'NIT', name: 'Nitrofurantoin' },
    { code: 'CIP', name: 'Ciprofloxacin' },
    { code: 'VAN', name: 'Vancomycin' },
  ],
  panels: [
    { code: 'GN-URINE', name: 'Gram-negative — urine', antibiotics: ['NIT', 'CIP'] },
    { code: 'GP', name: 'Gram-positive', antibiotics: ['VAN', 'NIT'] },
  ],
};

@Component({
  imports: [CultureEntry],
  template: `<lab-culture-entry [lists]="lists" [(draft)]="draft"></lab-culture-entry>`,
})
class Host {
  readonly lists = LISTS;
  readonly draft = signal<CultureDraft>({ growth: '', isolates: [] });
}

type Entry = {
  setGrowth(growth: string): void;
  pickOrganism(index: number, code: string): void;
  applyPanel(index: number, code: string): void;
  setAnswer(index: number, line: number, result: string): void;
  addLine(index: number, code: string): void;
  addIsolate(): void;
};

function render() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
    ] as never[],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const entry = fixture.debugElement.children[0].componentInstance as Entry;
  const host = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { fixture, entry, host, draft: fixture.componentInstance.draft, settle };
}

describe('entering a culture', () => {
  it('asks for the result first, and names no organism until it is a growth', async () => {
    const { entry, host, draft, settle } = render();
    expect(host.querySelector('[data-culture-growth]')).not.toBeNull();
    expect(host.querySelector('[data-culture-problem]')!.textContent).toContain('lis.culture.problem.growth-required');

    entry.setGrowth('no_growth');
    await settle();
    expect(host.querySelector('[data-culture-isolate]')).toBeNull();
    expect(culturePayload(draft())).toEqual({ growth: 'no_growth', isolates: [] });
  });

  it('a growth starts one organism; picking it fills its usual panel, and each answer is one press', async () => {
    const { entry, host, draft, settle } = render();
    entry.setGrowth('growth');
    await settle();
    expect(host.querySelectorAll('[data-culture-isolate]')).toHaveLength(1);

    entry.pickOrganism(0, 'ECOLI');
    await settle();
    const names = [...host.querySelectorAll('[data-culture-antibiotic] span[title]')].map((el) => el.getAttribute('title'));
    expect(names).toEqual(['Nitrofurantoin', 'Ciprofloxacin']);

    // The R button on the second line.
    (host.querySelectorAll('[data-culture-antibiotic]')[1].querySelector('[data-answer="R"]') as HTMLButtonElement).click();
    entry.setAnswer(0, 0, 'S');
    await settle();
    expect(culturePayload(draft())).toEqual({
      growth: 'growth',
      isolates: [
        {
          organism: { code: 'ECOLI', name: 'Escherichia coli' },
          antibiotics: [
            { code: 'NIT', name: 'Nitrofurantoin', result: 'S' },
            { code: 'CIP', name: 'Ciprofloxacin', result: 'R' },
          ],
        },
      ],
    });
  });

  it('pressing the chosen answer again takes it back — not tested, not sent', async () => {
    const { entry, draft, settle } = render();
    entry.setGrowth('growth');
    entry.pickOrganism(0, 'ECOLI');
    entry.setAnswer(0, 0, 'S');
    entry.setAnswer(0, 0, '');
    await settle();
    expect(culturePayload(draft())!.isolates[0].antibiotics).toEqual([]);
  });

  it('another panel keeps the answers given; an antibiotic can be added by hand', async () => {
    const { entry, draft, settle } = render();
    entry.setGrowth('growth');
    entry.pickOrganism(0, 'ECOLI');
    entry.setAnswer(0, 1, 'R'); // Ciprofloxacin
    entry.applyPanel(0, 'GP');
    entry.addLine(0, 'CIP'); // already there: not added twice
    await settle();
    expect(draft().isolates[0].antibiotics.map((line) => `${line.name}:${line.result}`)).toEqual([
      'Vancomycin:',
      'Nitrofurantoin:',
      'Ciprofloxacin:R',
    ]);
  });

  it('takes three organisms at most', async () => {
    const { entry, host, settle } = render();
    entry.setGrowth('growth');
    entry.addIsolate();
    entry.addIsolate();
    await settle();
    expect(host.querySelectorAll('[data-culture-isolate]')).toHaveLength(3);
    expect(host.querySelector('[data-culture-add-isolate]')).toBeNull();
  });

  it('an organism not in the list can be typed', async () => {
    const { entry, host, draft, settle } = render();
    entry.setGrowth('growth');
    entry.pickOrganism(0, '__other__');
    await settle();
    expect(host.querySelector('[data-culture-organism-name]')).not.toBeNull();
    expect(host.querySelector('[data-culture-problem]')!.textContent).toContain('organism-name-required');
    expect(draft().isolates[0]).toMatchObject({ custom: true, code: '' });
  });
});
