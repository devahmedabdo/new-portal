import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { firstValueFrom, Observable, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { DataRestoreApi, RestoredData, RestoreJob, TestMatch, UndoReport } from './data-access/data-restore.api';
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
    counts: { tests: 206, doctors: 327, patients: 4685, visits: 6770, results: 20296, readings: 145503, laterPayments: 395, expenses: 1154, expenseCategories: 240 },
    period: { from: '2022-06-10T06:00:00Z', to: '2026-10-12T10:00:00Z' },
    money: { charged: 1271160, discount: 277102, paidAtVisits: 850713, paidLater: 95990, owed: 47455, paidOut: 190074 },
    problems: [{ code: 'birth-date-estimated', count: 5 }],
    clashes: { patients: 0, visits: 0, invoices: 0 },
    already: { patients: 0, visits: 0 },
    samplePatients: ['محمد علي'],
  },
  matches: [CBC, SEMEN, FERRITIN],
  applyPrices: true,
  fromDay: null,
  progress: null,
  report: null,
  error: null,
  createdAt: '2026-11-02T10:00:00Z',
  startedAt: null,
  finishedAt: null,
  undoneAt: null,
};

const RESTORED: RestoredData = {
  system: 'reallab',
  name: 'realLab',
  patients: 4531,
  visits: 5683,
  doctors: 139,
  tests: 11,
  parameters: 40,
  expenses: 1154,
  since: '2026-11-04T18:20:00Z',
  changed: 3,
  visitsInUse: 1,
  patientsInUse: 2,
};
const UNDONE: UndoReport = {
  deleted: { patients: 4529, visits: 5682, items: 11221, results: 11221, invoices: 5610, payments: 106, doctors: 138, tests: 11, links: 41, parameters: 39, categories: 1, prices: 0, expenses: 1150, expenseCategories: 238 },
  kept: { patients: 2, visits: 1, doctors: 1, tests: 0, links: 1, parameters: 1, categories: 0, expenses: 4, expenseCategories: 2 },
  seconds: 7,
};

type Api = Partial<Record<keyof DataRestoreApi, (...args: any[]) => Observable<unknown>>>;

function render(job: RestoreJob | null, api: Api = {}, may: (key: string) => boolean = () => true) {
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
      { provide: PermissionsService, useValue: { has: may, hasAny: (keys: string[]) => keys.some(may), hasAll: (keys: string[]) => keys.every(may) } },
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
          restored: record('restored', []),
          deleteRestored: record('deleteRestored', UNDONE),
          deleteJob: record('deleteJob', null),
          ...api,
        },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(DataRestorePage);
  fixture.detectChanges();
  return { fixture, calls };
}

type Page = { show(job: RestoreJob): void; onlyLook: { set(v: boolean): void }; file: { set(f: File): void }; read(): void; edit(m: TestMatch): void; picked: { set(v: string): void }; decide(m: TestMatch, d: string): void; setFromDay(v: string | null): void };

/** READY, restored from 2024 on: what the server answers once a day is chosen. */
const FROM_2024: RestoreJob = {
  ...READY,
  fromDay: '2024-01-01',
  summary: {
    ...READY.summary,
    counts: { ...READY.summary.counts, patients: 2100, visits: 3000 },
    period: { from: '2024-01-01T07:00:00Z', to: '2026-10-12T10:00:00Z' },
    filePeriod: READY.summary.period,
    leftOut: { visits: 3770, patients: 2585, doctors: 200, tests: 40, laterPayments: 120, expenses: 600 },
  },
  matches: [CBC],
};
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
    // What the laboratory paid out, and the categories its names become.
    expect(at(fixture, '[data-restore-expenses]')?.textContent).toContain('lis.dataRestore.summary.expenses');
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

  it('restores from a chosen day: the server works the file out again, and the page says what is left out', async () => {
    const { fixture, calls } = render(null, { setOptions: (...args: unknown[]) => (calls.push({ name: 'setOptions', args }), of(FROM_2024)) });
    const page = fixture.componentInstance as unknown as Page;
    page.show(READY);
    await fixture.whenStable();
    fixture.detectChanges();
    // The whole file to begin with: the picker, its span, nothing left out.
    expect(at(fixture, '[data-restore-from] sa-datepicker')).toBeTruthy();
    expect(at(fixture, '[data-restore-from-hint]')?.textContent).toContain('lis.dataRestore.from.hint');
    expect(at(fixture, '[data-restore-left-out]')).toBeNull();

    page.setFromDay('2024-01-01');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(calls.filter((c) => c.name === 'setOptions').map((c) => c.args)).toEqual([['job-1', { fromDay: '2024-01-01' }]]);
    expect(at(fixture, '[data-restore-left-out]')?.textContent).toContain('lis.dataRestore.from.leftOut');
    expect(all(fixture, '[data-restore-match]').length).toBe(0);
    // The problems are the reader's, over the whole file — and say so.
    expect(at(fixture, '[data-restore-problems]')?.textContent).toContain('lis.dataRestore.summary.problemsWholeFile');

    // The same day again asks nothing; cleared, the whole file comes back.
    page.setFromDay('2024-01-01');
    page.setFromDay(null);
    expect(calls.filter((c) => c.name === 'setOptions').map((c) => c.args[1])).toEqual([{ fromDay: '2024-01-01' }, { fromDay: null }]);
  });

  it('once run, says from which day it restored, and offers no day to change', async () => {
    const { fixture, calls } = render(null);
    const page = fixture.componentInstance as unknown as Page;
    page.show({ ...FROM_2024, status: 'done' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(at(fixture, '[data-restore-from]')).toBeNull();
    expect(at(fixture, '[data-restore-from-done]')?.textContent).toContain('lis.dataRestore.from.restoredFrom');
    page.setFromDay('2025-01-01');
    expect(calls.some((c) => c.name === 'setOptions')).toBe(false);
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
    // A report from before expenses were restored has none to show — and still renders.
    expect(at(fixture, '[data-restore-report-expenses]')).toBeNull();
  });

  it('reports the expenses a restore wrote, and those a closed day kept out', () => {
    const { fixture } = render(null);
    const page = fixture.componentInstance as unknown as Page;
    page.show({
      ...READY,
      status: 'done',
      report: {
        tests: { matched: 193, created: 13, skipped: 0 }, parameters: { created: 50, added: 89 }, doctors: { created: 327, reused: 0 },
        patients: { created: 4685, existing: 0 }, visits: { created: 6770, existing: 0 }, results: 21066, payments: 5781, prices: 191,
        expenses: { created: 1150, existing: 0, closedDays: 4, categories: { created: 238, reused: 2 } }, seconds: 46,
      },
    });
    fixture.detectChanges();
    expect(at(fixture, '[data-restore-report-expenses]')?.textContent).toContain('lis.dataRestore.report.expenses');
    expect(at(fixture, '[data-restore-report-closed]')?.textContent).toContain('lis.dataRestore.report.expensesClosed');
  });

  it('offers the old system’s normal ranges only when the file brought some, and saves the choice', async () => {
    const { fixture, calls } = render(null);
    const page = fixture.componentInstance as unknown as Page & { setApplyRanges(v: boolean): void };
    page.show(READY);
    fixture.detectChanges();
    // A lab2k file brings no normals of its own: nothing to offer.
    expect(at(fixture, '[data-restore-ranges]')).toBeNull();
    expect(at(fixture, '[data-restore-normals]')).toBeNull();

    page.show({ ...READY, system: 'reallab', summary: { ...READY.summary, counts: { ...READY.summary.counts, ranges: 270, resultComments: 9, presetComments: 40 } } });
    fixture.detectChanges();
    expect(at(fixture, '[data-restore-normals]')?.textContent).toContain('lis.dataRestore.summary.normals');
    expect(at(fixture, '[data-restore-ranges]')?.textContent).toContain('lis.dataRestore.run.applyRanges');

    page.setApplyRanges(false);
    expect(calls.filter((c) => c.name === 'setOptions').map((c) => c.args)).toEqual([['job-1', { applyRanges: false }]]);
  });

  it('reports the normal ranges and comments a restore took — and the parameters it left as they were', () => {
    const { fixture } = render(null);
    const page = fixture.componentInstance as unknown as Page;
    page.show({
      ...READY,
      status: 'done',
      report: {
        tests: { matched: 40, created: 2, skipped: 0 }, parameters: { created: 5, added: 3 }, doctors: { created: 30, reused: 0 },
        patients: { created: 900, existing: 0 }, visits: { created: 1200, existing: 0 }, results: 3000, payments: 800, prices: 40,
        ranges: { parameters: 61, profiles: 14, otherUnit: 3, incomplete: 1 }, resultComments: 9, presetComments: 40, seconds: 12,
      },
    });
    fixture.detectChanges();
    expect(at(fixture, '[data-restore-report-ranges]')?.textContent).toContain('lis.dataRestore.report.ranges');
    expect(at(fixture, '[data-restore-report-ranges-left]')?.textContent).toContain('lis.dataRestore.report.rangesLeft');
    expect(at(fixture, '[data-restore-report-comments]')?.textContent).toContain('lis.dataRestore.report.comments');
  });
});

describe('the restore page — deleting', () => {
  /** The confirmation answered yes, running the action it was handed, as the dialog does. */
  const approve = (fixture: ReturnType<typeof render>['fixture']) => {
    const confirm = (fixture.componentInstance as any).confirm;
    const asked: { messageKey: string }[] = [];
    confirm.ask = async (options: { messageKey: string; action?: () => Observable<unknown> }) => {
      asked.push(options);
      if (options.action) await firstValueFrom(options.action());
      return true;
    };
    return asked;
  };

  it('shows what each system’s restores brought in, and what a delete would keep', () => {
    const { fixture } = render(null, { restored: () => of([RESTORED]) });
    expect(all(fixture, '[data-restore-restored-system]').length).toBe(1);
    expect(at(fixture, '[data-restore-restored]')?.textContent).toContain('realLab');
    expect(at(fixture, '[data-restore-in-use]')).toBeTruthy();
    expect(at(fixture, '[data-restore-changed]')).toBeTruthy();
    expect(at(fixture, '[data-restore-delete-restored]')).toBeTruthy();
  });

  it('deletes a system’s restored data through a confirmation, and says what went and what stayed', async () => {
    const { fixture, calls } = render(null, { restored: () => of([RESTORED]) });
    approve(fixture);
    (fixture.componentInstance as unknown as { deleteRestored(d: RestoredData): void }).deleteRestored(RESTORED);
    // The confirmation resolves outside anything Angular tracks: let it settle.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    expect(calls.find((c) => c.name === 'deleteRestored')?.args[0]).toBe('reallab');
    expect(at(fixture, '[data-restore-undo-report]')).toBeTruthy();
    expect(at(fixture, '[data-restore-undo-expenses]')?.textContent).toContain('lis.dataRestore.restored.deletedExpenses');
    expect(at(fixture, '[data-restore-undo-kept-expenses]')?.textContent).toContain('lis.dataRestore.restored.keptExpenses');
    // Nothing of the old system's normals was taken: no line about them.
    expect(at(fixture, '[data-restore-undo-ranges]')).toBeNull();
  });

  it('says which normal ranges a delete gave back, and which it kept because they were changed since', async () => {
    const report: UndoReport = {
      ...UNDONE,
      deleted: { ...UNDONE.deleted, ranges: 58, profiles: 12, resultComments: 9, presetComments: 40 },
      kept: { ...UNDONE.kept, ranges: 3, profiles: 2 },
    };
    const { fixture } = render(null, { restored: () => of([RESTORED]), deleteRestored: () => of(report) });
    approve(fixture);
    (fixture.componentInstance as unknown as { deleteRestored(d: RestoredData): void }).deleteRestored(RESTORED);
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    expect(at(fixture, '[data-restore-undo-ranges]')?.textContent).toContain('lis.dataRestore.restored.deletedRanges');
    expect(at(fixture, '[data-restore-undo-comments]')?.textContent).toContain('lis.dataRestore.restored.deletedComments');
    expect(at(fixture, '[data-restore-undo-kept-ranges]')?.textContent).toContain('lis.dataRestore.restored.keptRanges');
  });

  it('deletes a read from the list — and says, for one that ran, that what it brought in stays', async () => {
    const done = { ...READY, status: 'done' as const };
    const { fixture, calls } = render(done);
    expect(all(fixture, '[data-restore-delete-job]').length).toBe(1);
    const asked = approve(fixture);
    (fixture.componentInstance as unknown as { deleteJob(j: RestoreJob): void }).deleteJob(done);
    await fixture.whenStable();
    expect(calls.find((c) => c.name === 'deleteJob')?.args[0]).toBe('job-1');
    expect(asked[0].messageKey).toBe('lis.dataRestore.history.deleteDoneMessage');
  });

  it('offers no delete while a restore runs', () => {
    const running = { ...READY, status: 'running' as const };
    const { fixture } = render(running, { restored: () => of([RESTORED]) });
    expect(at(fixture, '[data-restore-delete-job]')).toBeNull();
    expect((fixture.componentInstance as unknown as { running(): boolean }).running()).toBe(true);
  });

  it('a restore whose data was deleted says so, and offers no run', async () => {
    const { fixture } = render(null);
    (fixture.componentInstance as unknown as Page).show({ ...READY, status: 'undone', undoneAt: '2026-11-04T20:00:00Z' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(at(fixture, '[data-restore-undone]')).toBeTruthy();
    expect(at(fixture, '[data-restore-start]')).toBeNull();
  });
});

describe('the restore page — the duplicates it leaves', () => {
  it('leaves them to their own screens: no merge card here', () => {
    const { fixture } = render(null);
    expect(at(fixture, '[data-restore-merge]')).toBeNull();
    expect(at(fixture, 'app-merge-panel')).toBeNull();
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
    ...family('problems', ['patient-without-name', 'gender-unknown', 'birth-date-estimated', 'visit-without-patient', 'visit-without-date', 'visit-without-tests', 'ordered-not-resulted', 'test-not-in-catalogue', 'money-mismatch', 'payment-over-balance', 'payment-without-visit', 'visit-date-replaced', 'patients-joined-by-name', 'age-unusable', 'result-without-visit', 'profile-not-resulted', 'profile-not-carried', 'money-without-tests', 'payment-not-recorded', 'result-without-order', 'reading-without-label', 'reading-not-carried', 'report-not-carried', 'visit-renumbered', 'test-never-resulted']),
    ...family('file.hints', ['lab2k', 'reallab', 'andalus', 'biogenius']),
    ...family('basis', ['code', 'template', 'name', 'chosen']),
    ...family('fieldAction', ['match', 'link', 'create']),
    ...family('stages', ['reading', 'catalogue', 'doctors', 'patients', 'visits', 'prices']),
    ...family('status', ['ready', 'running', 'done', 'failed', 'undone']),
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
