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

function render() {
  const collectVisit = vi.fn(() => of([]));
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
      { provide: DIALOG_DATA, useValue: { visit, items: ITEMS } },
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
    submit(): void;
  };
  return { fixture, modal, collectVisit, print, close };
}

/**
 * Collecting a visit's samples: one row per tube still to draw, the ticked
 * tubes' tests sent in one request, and labels printed only where this computer
 * prints them.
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

  it('collects the ticked tubes, and prints their labels where this computer prints them', () => {
    const { modal, collectVisit, print, close } = render();
    TestBed.inject(SampleLabelSettings).update({ print: true });

    modal.toggle('type:urine', false);
    modal.submit();

    expect(collectVisit).toHaveBeenCalledWith('v1', { items: ['i1', 'i3'] });
    expect(print).toHaveBeenCalledTimes(1);
    const [printedVisit, groups] = print.mock.calls[0] as unknown as [VisitRow, { key: string }[]];
    expect(printedVisit.code).toBe('V-00042');
    expect(groups.map((group) => group.key)).toEqual(['tube:whole_blood_edta']);
    expect(close).toHaveBeenCalledWith(true);
  });

  it('prints nothing where this computer does not print labels', () => {
    const { modal, collectVisit, print } = render();
    TestBed.inject(SampleLabelSettings).update({ print: false });

    modal.submit();

    expect(collectVisit).toHaveBeenCalledWith('v1', { items: ['i1', 'i3', 'i2'] });
    expect(print).not.toHaveBeenCalled();
  });
});
