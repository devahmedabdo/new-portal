import { Dialog } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmOptions, ConfirmService } from '@space/ui-modal';
import { firstValueFrom, isObservable, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { VerificationPage } from './verification-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** A CBC with a critical and a high value, amended, with a picture — review only. */
const CRITICAL_ROW = {
  _id: 'r1',
  visitItem: '66f000000000000000000001',
  status: 'resulted',
  isAmended: true,
  test: { _id: 't1', name: 'Complete Blood Count', code: 'CBC' },
  patient: { _id: 'p1', name: 'Mona Adel', code: 'P-00042', gender: 'female', dateOfBirth: '1996-04-12' },
  performedBy: { _id: 'u1', username: 'tech1', name: { ar: 'سارة', en: 'Sara' } },
  performedAt: '2026-09-29T07:15:00.000Z',
  items: [
    { parameter: 'hgb', value: '6.1', flag: 'critical_low', referenceRange: { normalFrom: 12, normalTo: 15, criticalLow: 7 } },
    { parameter: 'wbc', value: '12.4', flag: 'high', referenceRange: { normalFrom: 4, normalTo: 11 } },
    { parameter: 'plt', value: '250', flag: 'normal', referenceRange: { normalFrom: 150, normalTo: 400 } },
  ],
  images: [{ _id: 'img1', name: 'smear.png', mimeType: 'image/png', size: 120, order: 0 }],
  createdAt: '2026-09-29T07:00:00.000Z',
  updatedAt: '2026-09-29T07:15:00.000Z',
};

/** A fasting glucose, in range, no picture — signable from the row. */
const NORMAL_ROW = {
  _id: 'r2',
  visitItem: '66f000000000000000000002',
  status: 'resulted',
  isAmended: false,
  test: { _id: 't2', name: 'Fasting Blood Sugar', code: 'FBS' },
  patient: { _id: 'p2', name: 'Khaled Omar', code: 'P-00043', gender: 'male', dateOfBirth: '1970-01-01' },
  performedBy: { _id: 'u1', username: 'tech1', name: { ar: 'سارة', en: 'Sara' } },
  performedAt: '2026-09-29T08:00:00.000Z',
  items: [{ parameter: 'glu', value: '92', flag: 'normal', referenceRange: { normalFrom: 70, normalTo: 100 } }],
  images: [],
  createdAt: '2026-09-29T08:00:00.000Z',
  updatedAt: '2026-09-29T08:00:00.000Z',
};

const PAGE = { data: [CRITICAL_ROW, NORMAL_ROW], pagination: { total: 2, page: 1, limit: 20, pages: 1 } };

/** Every confirm is accepted, and its work run — the way the real dialog runs it. */
const acceptingConfirm = {
  asked: [] as ConfirmOptions[],
  async ask(options: ConfirmOptions): Promise<boolean> {
    this.asked.push(options);
    const work = options.action?.();
    if (isObservable(work)) await firstValueFrom(work);
    else await work;
    return true;
  },
};

async function open(url = '/results/verification') {
  acceptingConfirm.asked = [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([{ path: 'results/verification', component: VerificationPage }]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: ConfirmService, useValue: acceptingConfirm },
    ] as never[],
  });

  const harness = await RouterTestingHarness.create(url);
  await harness.fixture.whenStable();
  const http = TestBed.inject(HttpTestingController);
  const lists = http.match((request) => request.method === 'GET' && request.url.endsWith('/results'));
  return { harness, http, lists, host: harness.fixture.nativeElement as HTMLElement };
}

async function loaded() {
  const opened = await open();
  opened.lists[0].flush(PAGE);
  await opened.harness.fixture.whenStable();
  opened.harness.fixture.detectChanges();
  return opened;
}

describe('the verification queue renders', () => {
  it('asks only for results waiting to be signed', async () => {
    const { lists } = await open();
    expect(lists).toHaveLength(1);
    expect(lists[0].request.params.get('status[in]')).toBe('resulted,amended');
  });

  it('keeps the queue pinned even when a link asks for another status', async () => {
    const { lists } = await open('/results/verification?f.status=verified');
    expect(lists[0].request.params.get('status[in]')).toBe('resulted,amended');
    expect(lists[0].request.params.get('status')).toBeNull();
  });

  it('names the patient and the analysis on every row, never a raw id', async () => {
    const { host } = await loaded();

    const patients = [...host.querySelectorAll('[data-queue-patient]')].map((cell) => cell.textContent!);
    expect(patients[0]).toContain('Mona Adel');
    expect(patients[0]).toContain('P-00042');
    expect(patients[1]).toContain('Khaled Omar');

    const tests = [...host.querySelectorAll('[data-queue-test]')].map((cell) => cell.textContent!);
    expect(tests[0]).toContain('Complete Blood Count');
    expect(tests[0]).toContain('CBC');
    expect(tests[0]).toContain('lis.result.amended');
    expect(tests[1]).toContain('Fasting Blood Sugar');

    // Who entered it.
    expect(host.querySelector('[data-queue-entered]')!.textContent).toMatch(/سارة|Sara/);

    expect(host.textContent).not.toContain('66f000000000000000000001');
    expect(host.textContent).not.toContain('[object Object]');
  });

  it('counts a critical apart from the merely abnormal', async () => {
    const { host } = await loaded();
    const [first, second] = [...host.querySelectorAll('[data-queue-readings]')];

    expect(first.querySelector('[data-queue-critical]')).not.toBeNull();
    expect(first.querySelector('[data-queue-abnormal]')).not.toBeNull();
    expect(first.querySelector('[data-queue-normal]')).toBeNull();
    expect(first.querySelector('[data-queue-pictures]')).not.toBeNull();

    expect(second.querySelector('[data-queue-critical]')).toBeNull();
    expect(second.querySelector('[data-queue-normal]')).not.toBeNull();
  });

  it('offers a one-click sign-off only where every value is in range and nothing is attached', async () => {
    const { host } = await loaded();
    const buttons = host.querySelectorAll('[data-queue-verify]');
    expect(buttons).toHaveLength(1);
    // Every row can be opened for review.
    expect(host.querySelectorAll('[data-queue-review]')).toHaveLength(2);
  });

  it('signs a normal row from the queue and drops it', async () => {
    const { harness, http, host } = await loaded();

    (host.querySelector('[data-queue-verify] button') as HTMLElement).click();
    const request = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/results/r2/verify'));
    request.flush({ ...NORMAL_ROW, status: 'verified' });
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();

    expect(acceptingConfirm.asked).toHaveLength(1);
    expect(host.textContent).not.toContain('Khaled Omar');
  });

  it('opens the review for a row, deep-linked in the URL', async () => {
    const { harness } = await loaded();

    (harness.fixture.nativeElement as HTMLElement)
      .querySelector<HTMLElement>('[data-queue-review] button')!
      .click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toContain('review=r1');
    expect(document.body.querySelector('app-verification-review-modal')).not.toBeNull();
    expect(document.body.querySelector('[data-review-patient]')!.textContent).toContain('Mona Adel');
  });

  it('after "verify and next", drops the signed row and opens the one after it', async () => {
    const { harness, host } = await loaded();
    const router = TestBed.inject(Router);
    await router.navigate([], { queryParams: { review: 'r1' }, queryParamsHandling: 'merge' });
    await harness.fixture.whenStable();

    const dialog = TestBed.inject(Dialog);
    expect(dialog.openDialogs).toHaveLength(1);
    // What the review closes with once the server has signed it.
    dialog.openDialogs[0].close({ verified: true, next: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();

    expect(router.url).toContain('review=r2');
    expect(host.textContent).not.toContain('Mona Adel');
    const open = document.body.querySelectorAll('app-verification-review-modal');
    expect(open[open.length - 1].querySelector('[data-review-patient]')!.textContent).toContain('Khaled Omar');
  });
});

/** An analyser is nobody: its result has no performedBy, and the queue names the analyser. */
describe('a result an analyser entered', () => {
  it('names the analyser where a person would be named', async () => {
    const { harness, lists, host } = await open();
    lists[0].flush({
      ...PAGE,
      data: [{ ...NORMAL_ROW, performedBy: null, entrySource: { kind: 'instrument', instrumentName: 'Mindray BS-240' } }],
    });
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();

    const cell = host.querySelector('[data-queue-entered]')!;
    expect(cell.querySelector('[data-queue-instrument]')!.textContent).toContain('Mindray BS-240');
  });

  it('names the person on a typed one, as before', async () => {
    const { host } = await loaded();
    expect(host.querySelector('[data-queue-instrument]')).toBeNull();
  });
});
