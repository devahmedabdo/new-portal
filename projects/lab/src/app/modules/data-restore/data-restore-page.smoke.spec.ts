import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { Observable, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { DataRestoreApi, RestoreJob, TestMatch } from './data-access/data-restore.api';
import { DataRestorePage } from './data-restore-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const CBC: TestMatch = {
  testKey: '230',
  name: 'CBC (Complete Blood Picture)',
  results: 3203,
  decision: 'match',
  basis: 'code',
  review: false,
  labTest: { id: 't-cbc', code: '230', name: 'Complete Blood Count' },
  fields: [
    { fieldKey: 'Heamoglobin', label: 'Haemoglobin', readings: 3200, action: 'match', code: 'HGB', name: 'Haemoglobin', unit: 'g/dL' },
    { fieldKey: 'Neutrophil Band', label: 'Band neutrophils', readings: 3000, action: 'create', code: 'BAND%', name: 'Band neutrophils', unit: '%' },
  ],
};
const SEMEN: TestMatch = { testKey: '393', name: 'Semen By CASA', results: 29, decision: 'create', basis: null, review: false, createCode: '393', fields: [] };
const FERRITIN: TestMatch = { testKey: '99', name: 'Ferritin', results: 14, decision: 'match', basis: 'code', review: true, labTest: { id: 't-99', code: '99', name: 'Vitamin B12' }, fields: [] };

const READY: RestoreJob = {
  _id: 'job-1',
  system: 'lab2k',
  fileName: '14-10-26.mdb',
  status: 'ready',
  summary: {
    counts: { tests: 206, doctors: 327, patients: 4685, visits: 6770, results: 20296, readings: 145503, laterPayments: 395 },
    period: { from: '2022-06-10T06:00:00Z', to: '2026-10-12T10:00:00Z' },
    money: { charged: 1271160, discount: 277102, paidAtVisits: 850713, paidLater: 95990, owed: 47455 },
    problems: [{ code: 'birth-date-estimated', count: 5 }],
    clashes: { patients: 0, visits: 0, invoices: 0 },
    already: { patients: 0, visits: 0 },
    samplePatients: ['محمد علي'],
  },
  matches: [CBC, SEMEN, FERRITIN],
  applyPrices: true,
  progress: null,
  report: null,
  error: null,
  createdAt: '2026-11-02T10:00:00Z',
  startedAt: null,
  finishedAt: null,
};

type Api = Partial<Record<keyof DataRestoreApi, (...args: any[]) => Observable<unknown>>>;

function render(job: RestoreJob | null, api: Api = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record = (name: string, answer: unknown) => (...args: unknown[]) => {
    calls.push({ name, args });
    return of(answer);
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      {
        provide: DataRestoreApi,
        useValue: {
          systems: record('systems', [{ id: 'lab2k', name: 'Lab2000 (lab2k)', accept: ['.mdb'] }]),
          jobs: record('jobs', job ? [job] : []),
          job: record('job', job),
          inspect: record('inspect', READY),
          setMatch: record('setMatch', READY),
          setOptions: record('setOptions', READY),
          run: record('run', { ...READY, status: 'running' }),
          ...api,
        },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(DataRestorePage);
  fixture.detectChanges();
  return { fixture, calls };
}

type Page = { show(job: RestoreJob): void; onlyLook: { set(v: boolean): void }; file: { set(f: File): void }; read(): void; edit(m: TestMatch): void; picked: { set(v: string): void }; decide(m: TestMatch, d: string): void };
const at = (fixture: ReturnType<typeof render>['fixture'], selector: string) => (fixture.nativeElement as HTMLElement).querySelector(selector);
const all = (fixture: ReturnType<typeof render>['fixture'], selector: string) => (fixture.nativeElement as HTMLElement).querySelectorAll(selector);

describe('the restore page', () => {
  it('starts with the old system and its file, nothing read yet', () => {
    const { fixture } = render(null);
    expect(at(fixture, '[data-restore-file]')).toBeTruthy();
    expect(all(fixture, '[data-restore-system]').length).toBe(1);
    expect(at(fixture, '[data-restore-summary]')).toBeNull();
  });

  it('uploads the chosen file with the system and the browser’s time zone', () => {
    const { fixture, calls } = render(null);
    const page = fixture.componentInstance as unknown as Page;
    page.file.set(new File([new Uint8Array(4)], 'old.mdb'));
    page.read();
    const inspect = calls.find((c) => c.name === 'inspect')!;
    expect((inspect.args[0] as File).name).toBe('old.mdb');
    expect(inspect.args[1]).toBe('lab2k');
    expect(typeof inspect.args[2]).toBe('string');
  });

  it('shows what the file holds, and only the matches worth a look — or all of them', async () => {
    const { fixture } = render(null);
    const page = fixture.componentInstance as unknown as Page;
    page.show(READY);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(at(fixture, '[data-restore-summary]')?.textContent).toContain('محمد علي');
    // The test to create and the one whose names differ; the clean match is folded away.
    expect(all(fixture, '[data-restore-match]').length).toBe(2);
    expect(at(fixture, '[data-restore-review]')).toBeTruthy();
    page.onlyLook.set(false);
    fixture.detectChanges();
    expect(all(fixture, '[data-restore-match]').length).toBe(3);
  });

  it('changes a match: to a chosen test of the laboratory’s, or left out', async () => {
    const { fixture, calls } = render(null);
    const page = fixture.componentInstance as unknown as Page;
    page.show(READY);
    page.edit(FERRITIN);
    page.picked.set('t-ferritin');
    page.decide(FERRITIN, 'match');
    page.decide(SEMEN, 'skip');
    expect(calls.filter((c) => c.name === 'setMatch').map((c) => c.args)).toEqual([
      ['job-1', '99', { decision: 'match', labTestId: 't-ferritin' }],
      ['job-1', '393', { decision: 'skip' }],
    ]);
  });

  it('holds the run while the laboratory already uses old numbers', async () => {
    const { fixture } = render(null);
    const page = fixture.componentInstance as unknown as Page;
    page.show({ ...READY, summary: { ...READY.summary, clashes: { patients: 3, visits: 0, invoices: 0 } } });
    fixture.detectChanges();
    expect(at(fixture, '[data-restore-clashes]')).toBeTruthy();
    expect((at(fixture, '[data-restore-start] button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('follows a running restore, and ends on its report', async () => {
    const { fixture } = render(null);
    const page = fixture.componentInstance as unknown as Page;
    page.show({ ...READY, status: 'running', progress: { stage: 'visits', done: 300, total: 6770 } });
    fixture.detectChanges();
    expect(at(fixture, '[data-restore-progress]')?.textContent).toContain('lis.dataRestore.stages.visits');
    page.show({
      ...READY,
      status: 'done',
      report: { tests: { matched: 193, created: 13, skipped: 0 }, parameters: { created: 50, added: 89 }, doctors: { created: 327, reused: 0 }, patients: { created: 4685, existing: 0 }, visits: { created: 6770, existing: 0 }, results: 21066, payments: 5781, prices: 191, seconds: 46 },
    });
    fixture.detectChanges();
    expect(at(fixture, '[data-restore-report]')).toBeTruthy();
    expect(at(fixture, '[data-restore-progress]')).toBeNull();
  });
});

describe('the restore page — its words', () => {
  const sources = {
    ...((import.meta as any).glob('./*.html', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
    ...((import.meta as any).glob(['./*.ts', '!./*.spec.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  };
  const literal = new Set<string>();
  for (const source of Object.values(sources)) {
    for (const match of source.matchAll(/['`](lis\.dataRestore\.[A-Za-z0-9.-]+[A-Za-z0-9])['`]/g)) literal.add(match[1]);
  }
  const family = (prefix: string, names: string[]) => names.map((name) => `lis.dataRestore.${prefix}.${name}`);
  const built = [
    ...family('problems', ['patient-without-name', 'gender-unknown', 'birth-date-estimated', 'visit-without-patient', 'visit-without-date', 'visit-without-tests', 'ordered-not-resulted', 'test-not-in-catalogue', 'money-mismatch', 'payment-over-balance', 'payment-without-visit', 'visit-date-replaced', 'patients-joined-by-name', 'age-unusable', 'result-without-visit', 'profile-not-resulted', 'profile-not-carried', 'money-without-tests']),
    ...family('file.hints', ['lab2k', 'reallab']),
    ...family('basis', ['code', 'template', 'name', 'chosen']),
    ...family('fieldAction', ['match', 'link', 'create']),
    ...family('stages', ['reading', 'catalogue', 'doctors', 'patients', 'visits', 'prices']),
    ...family('status', ['ready', 'running', 'done', 'failed']),
  ];
  const valueAt = (bundle: unknown, key: string) =>
    key.split('.').reduce<unknown>((value, part) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined), bundle);

  it('reads its sources (or this check checks nothing)', () => {
    expect(literal.size).toBeGreaterThan(30);
  });

  it('finds every key it names in both bundles', () => {
    const missing: string[] = [];
    for (const key of [...literal, ...built]) {
      for (const [lang, bundle] of [['en', enBundle], ['ar', arBundle]] as const) {
        const value = valueAt(bundle, key);
        if (typeof value !== 'string' || !value.trim()) missing.push(`${lang}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
