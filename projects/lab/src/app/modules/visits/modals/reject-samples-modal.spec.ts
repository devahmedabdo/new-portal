import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { VisitItem, VisitRow } from '../data-access/visits.models';
import { RejectSamplesModal } from './reject-samples-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const VISIT = { _id: 'v1', code: 'V-00042' } as VisitRow;
const test = (code: string, sampleType: string) => ({ _id: code, name: code, code, sampleType });
/** Two blood tests in one tube, a urine test, one still pending, one already read. */
const ITEMS = [
  { _id: 'cbc', visit: 'v1', test: test('CBC', 'blood'), status: 'sample_collected', price: 1 },
  { _id: 'esr', visit: 'v1', test: test('ESR', 'blood'), status: 'sample_collected', price: 1 },
  { _id: 'ua', visit: 'v1', test: test('UA', 'urine'), status: 'sample_collected', price: 1 },
  { _id: 'tsh', visit: 'v1', test: test('TSH', 'serum'), status: 'pending', price: 1 },
  { _id: 'glu', visit: 'v1', test: test('GLU', 'plasma'), status: 'resulted', price: 1, result: { _id: 'r', status: 'resulted' } },
] as unknown as VisitItem[];

function render(clicked = 'cbc') {
  TestBed.resetTestingModule();
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: DIALOG_DATA, useValue: { visit: VISIT, items: ITEMS, item: ITEMS.find((item) => item._id === clicked) } },
      {
        provide: DialogRef,
        useValue: { disableClose: false, backdropClick: new Subject(), keydownEvents: new Subject(), close, closed: EMPTY },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(RejectSamplesModal);
  fixture.detectChanges();
  type Modal = {
    reason: { set(value: string): void };
    note: { set(value: string): void };
    toggle(key: string, on: boolean): void;
    canSubmit(): boolean;
    submit(): void;
  };
  return { fixture, close, modal: fixture.componentInstance as unknown as Modal, host: fixture.nativeElement as HTMLElement };
}

describe('rejecting a sample', () => {
  it('offers every drawn tube nothing was read from, one row per tube, the one it was opened from ticked', () => {
    const { host } = render('cbc');
    const groups = [...host.querySelectorAll('[data-reject-group]')].map((el) => el.textContent!.replace(/\s+/g, ' '));
    // Blood (CBC + ESR, one tube) and urine: never the pending TSH, nor the read glucose.
    expect(groups).toHaveLength(2);
    expect(groups[0]).toContain('CBC');
    expect(groups[0]).toContain('ESR');
    expect(groups.join(' ')).not.toContain('TSH');
    expect(groups.join(' ')).not.toContain('GLU');
  });

  it('asks why before anything is sent — and "other" says what', () => {
    const { modal } = render();
    expect(modal.canSubmit()).toBe(false);
    modal.reason.set('other');
    expect(modal.canSubmit()).toBe(false);
    modal.note.set('the tube cracked in the centrifuge');
    expect(modal.canSubmit()).toBe(true);
    modal.reason.set('hemolyzed');
    modal.note.set('');
    expect(modal.canSubmit()).toBe(true);
  });

  it('rejects every test in the ticked tube, with the reason, and closes', async () => {
    const { modal, close, fixture } = render('esr');
    modal.reason.set('hemolyzed');
    modal.note.set('  grossly haemolysed ');
    modal.submit();
    const post = TestBed.inject(HttpTestingController).expectOne((req) => req.method === 'POST' && req.url.endsWith('/visits/v1/reject-samples'));
    expect(post.request.body).toEqual({ items: ['cbc', 'esr'], reason: 'hemolyzed', note: 'grossly haemolysed' });
    post.flush([]);
    await fixture.whenStable();
    expect(close).toHaveBeenCalledWith(true);
  });

  it('a second tube can be added, and an unticked one is left alone', () => {
    const { modal } = render('cbc');
    modal.toggle('type:urine', true);
    modal.toggle('type:blood', false);
    modal.reason.set('contaminated');
    modal.submit();
    const post = TestBed.inject(HttpTestingController).expectOne((req) => req.url.endsWith('/reject-samples'));
    expect(post.request.body.items).toEqual(['ua']);
  });
});
