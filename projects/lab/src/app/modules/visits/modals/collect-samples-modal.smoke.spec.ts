import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { CollectSamplesModal } from './collect-samples-modal';
import { VisitsApi } from '../data-access/visits.api';
import { VisitItem, VisitRow } from '../data-access/visits.models';
import { SampleLabelPrinter } from '../labels/sample-label-printer';
import { SampleLabelSettings } from '../labels/sample-label-settings';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const visit = { _id: 'v1', code: 'V-00042', patient: { _id: 'p1', name: 'Sara Ali', code: 'P-1' } } as unknown as VisitRow;

const test = (code: string, sampleType: string, tubes: string[]) => ({
  _id: `t-${code}`,
  name: `${code} name`,
  code,
  sampleType,
  tubes,
  turnaroundTime: 4,
});

const ITEMS = [
  { _id: 'i1', visit: 'v1', test: test('CBC', 'blood', ['whole_blood_edta']), status: 'pending', price: 10 },
  { _id: 'i2', visit: 'v1', test: test('URINE', 'urine', []), status: 'pending', price: 10 },
  { _id: 'i3', visit: 'v1', test: test('ESR', 'blood', ['whole_blood_edta']), status: 'pending', price: 10 },
  // Already drawn: not offered again.
  { _id: 'i4', visit: 'v1', test: test('ALT', 'blood', ['serum']), status: 'sample_collected', price: 10 },
] as VisitItem[];

function render(items: VisitItem[] = ITEMS, answer: VisitItem[] = [], only?: string) {
  const collectVisit = vi.fn(() => of(answer));
  const print = vi.fn();
  const close = vi.fn();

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
      { provide: DIALOG_DATA, useValue: { visit, items, ...(only ? { only } : {}) } },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close,
          closed: EMPTY,
        },
      },
      { provide: VisitsApi, useValue: { collectVisit } },
      { provide: SampleLabelPrinter, useValue: { print } },
    ] as never[],
  });

  const fixture = TestBed.createComponent(CollectSamplesModal);
  fixture.detectChanges();
  const modal = fixture.componentInstance as unknown as {
    toggle(key: string, on: boolean): void;
    join(key: string, sampleId: string | null): void;
    submit(): void;
  };
  return { fixture, modal, collectVisit, print, close };
}

/**
 * Collecting a visit's samples: one row per tube still to draw, the ticked
 * tubes sent tube by tube in one request, and labels printed — with each tube's
 * own sample ID, as the server answered — only where this computer prints them.
 */
describe('collecting a visit’s samples', () => {
  afterEach(() => localStorage.clear());

  it('offers one row per tube still to be drawn', () => {
    const { fixture } = render();
    const rows = (fixture.nativeElement as HTMLElement).querySelectorAll('[data-collect-group]');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('EDTA');
    expect(rows[0].textContent).toContain('ESR');
    expect(fixture.nativeElement.textContent).not.toContain('ALT');
  });

  it('collects the ticked tubes, and prints their labels — with the IDs the server gave them', () => {
    const drawn = (item: VisitItem) => ({ ...item, status: 'sample_collected', sample: { barcode: 'V-00042-1', tube: 'whole_blood_edta' } });
    const { modal, collectVisit, print, close } = render(ITEMS, [drawn(ITEMS[0]), ITEMS[1], drawn(ITEMS[2]), ITEMS[3]] as VisitItem[]);
    TestBed.inject(SampleLabelSettings).update({ print: true });

    modal.toggle('type:urine', false);
    modal.submit();

    // Tube by tube: the server gives each its own sample ID.
    expect(collectVisit).toHaveBeenCalledWith('v1', { tubes: [{ items: ['i1', 'i3'] }] });
    expect(print).toHaveBeenCalledTimes(1);
    const [printedVisit, groups] = print.mock.calls[0] as unknown as [VisitRow, { key: string; sampleId?: string; items: VisitItem[] }[]];
    expect(printedVisit.code).toBe('V-00042');
    expect(groups.map((group) => [group.sampleId, group.items.map((item) => item._id)])).toEqual([['V-00042-1', ['i1', 'i3']]]);
    expect(close).toHaveBeenCalledWith(true);
  });

  it('offers to run a test from a tube of its kind already drawn — a new tube unless told', () => {
    const serum = { _id: 'i5', visit: 'v1', test: test('TSH', 'blood', ['serum']), status: 'pending', price: 10 } as VisitItem;
    const drawnSerum = { ...ITEMS[3], sample: { barcode: 'V-00042-1', tube: 'serum' } } as VisitItem;
    const { fixture, modal, collectVisit } = render([ITEMS[0], drawnSerum, serum]);

    const rows = (fixture.nativeElement as HTMLElement).querySelectorAll('[data-collect-group]');
    expect(rows[0].querySelector('[data-collect-join]')).toBeNull(); // no EDTA tube drawn yet
    expect(rows[1].querySelector('[data-collect-join]')).not.toBeNull();

    modal.submit();
    expect(collectVisit).toHaveBeenLastCalledWith('v1', { tubes: [{ items: ['i1'] }, { items: ['i5'] }] });

    modal.join('tube:serum', 'V-00042-1');
    (fixture.componentInstance as unknown as { saving: { set(v: boolean): void } }).saving.set(false);
    modal.submit();
    expect(collectVisit).toHaveBeenLastCalledWith('v1', { tubes: [{ items: ['i1'] }, { items: ['i5'], join: 'V-00042-1' }] });
  });

  it('opened from one test’s barcode: draws that test’s tube alone, and prints its label with the ID it is given (2026-12-03)', () => {
    const drawnUrine = { ...ITEMS[1], status: 'sample_collected', sample: { barcode: 'V-00042-2', tube: null } } as VisitItem;
    const { modal, collectVisit, print } = render(ITEMS, [ITEMS[0], drawnUrine, ITEMS[2], ITEMS[3]] as VisitItem[], 'i2');
    // This computer does not print labels — one was asked for, so this one does.
    TestBed.inject(SampleLabelSettings).update({ print: false });

    modal.submit();
    expect(collectVisit).toHaveBeenCalledWith('v1', { tubes: [{ items: ['i2'] }] });
    const [, groups] = print.mock.calls[0] as unknown as [VisitRow, { sampleId?: string; items: VisitItem[] }[]];
    expect(groups.map((group) => [group.sampleId, group.items.map((item) => item._id)])).toEqual([['V-00042-2', ['i2']]]);
    // And the computer's own switch is left as it was.
    expect(TestBed.inject(SampleLabelSettings).preferences().print).toBe(false);
  });

  it('prints nothing where this computer does not print labels', () => {
    const { modal, collectVisit, print } = render();
    TestBed.inject(SampleLabelSettings).update({ print: false });

    modal.submit();

    expect(collectVisit).toHaveBeenCalledWith('v1', { tubes: [{ items: ['i1', 'i3'] }, { items: ['i2'] }] });
    expect(print).not.toHaveBeenCalled();
  });
});
