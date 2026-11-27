import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { ModalService, provideModal } from '@space/ui-modal';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PERM } from '../../../core/permissions/perm-keys';
import { ResultEntryModal } from '@lab-shared/results';
import { CultureRow } from '../data-access/microbiology.models';
import { CultureReadingModal } from './culture-reading-modal';
import { CulturesPage } from './cultures-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

const culture = (id: string, over: Partial<CultureRow> = {}): CultureRow =>
  ({
    _id: id,
    status: 'in_progress',
    test: { _id: 't', name: { ar: 'مزرعة بول', en: 'Urine culture' }, code: 'UCS', turnaroundTime: 48, isCulture: true },
    sample: { collectedAt: ago(30) },
    cultureLog: [],
    visit: { _id: `v-${id}`, code: `V-${id}`, priority: 'normal', patient: { name: `Patient ${id}`, code: `P-${id}` } },
    ...over,
  }) as CultureRow;

/** Late (plated 3 days ago, 48 h), on time (plated 2 h ago), and not plated yet. */
const LATE = culture('late', { cultureLog: [{ stage: 'plated', at: ago(72) }, { stage: 'growth', count: '>100,000 CFU/mL', at: ago(48) }] });
const FRESH = culture('fresh', { cultureLog: [{ stage: 'plated', at: ago(2) }] });
const WAITING = culture('waiting', { status: 'sample_collected', sample: { collectedAt: ago(1) } });

function configure(granted: string[] = [PERM.resultsView, PERM.resultsCreate, PERM.labReportsView]) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      ...provideModal(),
      { provide: PermissionsService, useValue: { has: (key: string) => granted.includes(key), hasAny: (keys: string[]) => keys.some((k) => granted.includes(k)) } },
    ] as never[],
  });
}

async function render(rows: CultureRow[] = [FRESH, WAITING, LATE], granted?: string[]) {
  configure(granted);
  const fixture = TestBed.createComponent(CulturesPage);
  fixture.detectChanges();
  TestBed.inject(HttpTestingController).expectOne((req) => req.url.endsWith('/microbiology/cultures')).flush(rows);
  await fixture.whenStable();
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const cards = () => [...host.querySelectorAll('[data-culture-card]')];
  return { fixture, host, cards };
}

describe('cultures in progress', () => {
  it('lists every culture on the bench, the late ones first, each with its day and its state', async () => {
    const { cards } = await render();
    expect(cards().map((card) => card.getAttribute('data-culture-card'))).toEqual(['overdue', 'on_track', 'on_track']);
    expect(cards()[0].textContent).toContain('Patient late');
    expect(cards()[0].querySelector('[data-culture-days]')!.textContent).toContain('lis.cultures.dayOf');
    // Its latest reading, with the count noted.
    expect(cards()[0].querySelector('[data-culture-last]')!.textContent).toContain('>100,000 CFU/mL');
    expect(cards().at(-1)!.querySelector('[data-culture-last]')!.textContent).toContain('lis.cultures.noReading');
  });

  it('filters to the late, to those due today, and to those not plated yet — and by name', async () => {
    const { host, fixture, cards } = await render();
    const press = (filter: string) => {
      host.querySelector<HTMLButtonElement>(`[data-cultures-filter="${filter}"]`)!.click();
      fixture.detectChanges();
    };
    press('overdue');
    expect(cards().map((card) => card.textContent)).toEqual([expect.stringContaining('Patient late')]);
    press('not_started');
    expect(cards().map((card) => card.textContent)).toEqual([expect.stringContaining('Patient waiting')]);
    press('all');
    (fixture.componentInstance as unknown as { search: { set(value: string): void } }).search.set('V-fresh');
    fixture.detectChanges();
    expect(cards()).toHaveLength(1);
  });

  it('offers a preliminary report only for a culture with a reading, and opens it for that culture', async () => {
    const { host, cards } = await render();
    expect(cards().map((card) => !!card.querySelector('[data-culture-preliminary]'))).toEqual([true, true, false]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    cards()[0].querySelector<HTMLButtonElement>('[data-culture-preliminary] button')!.click();
    expect(navigate).toHaveBeenCalledWith(['/reports/visits', 'v-late'], { queryParams: { preliminary: 'late' } });
    void host;
  });

  it('today’s reading opens the reading dialog, and the card takes what it saved', async () => {
    const { cards, fixture } = await render();
    const closed = new Subject<unknown>();
    const opened: unknown[] = [];
    TestBed.inject(ModalService).open = ((component: unknown) => {
      opened.push(component);
      return { closed } as never;
    }) as never;
    cards()[1].querySelector<HTMLButtonElement>('[data-culture-read] button')!.click();
    expect(opened).toEqual([CultureReadingModal]);
    closed.next({ ...FRESH, cultureLog: [...FRESH.cultureLog, { stage: 'no_growth_yet', at: ago(0) }] });
    fixture.detectChanges();
    expect(cards()[1].querySelector('[data-culture-last]')!.textContent).toContain('lis.cultures.stage.no_growth_yet');
  });

  it('the final result opens the result form on that culture, its readings with it', async () => {
    const { cards } = await render();
    const opened: { component: unknown; item: { _id: string; cultureLog: unknown[] } }[] = [];
    TestBed.inject(ModalService).open = ((component: unknown, config: { data: { item: { _id: string; cultureLog: unknown[] } } }) => {
      opened.push({ component, item: config.data.item });
      return { closed: EMPTY } as never;
    }) as never;
    cards()[0].querySelector<HTMLButtonElement>('[data-culture-result] button')!.click();
    expect(opened[0].component).toBe(ResultEntryModal);
    expect(opened[0].item._id).toBe('late');
    expect(opened[0].item.cultureLog).toHaveLength(2);
  });

  it('a role that may only look sees the bench, with nothing to do on it', async () => {
    const { host } = await render([LATE], [PERM.resultsView]);
    expect(host.querySelector('[data-culture-card]')).not.toBeNull();
    expect(host.querySelector('[data-culture-read]')).toBeNull();
    expect(host.querySelector('[data-culture-result]')).toBeNull();
    expect(host.querySelector('[data-culture-preliminary]')).toBeNull();
  });

  it('an empty bench says so', async () => {
    const { host } = await render([]);
    expect(host.querySelector('[data-cultures-empty]')!.textContent).toContain('lis.cultures.none');
  });
});

describe('a culture reading', () => {
  function open(row: CultureRow) {
    configure();
    const close = vi.fn();
    TestBed.overrideProvider(DIALOG_DATA, { useValue: { culture: row } });
    TestBed.overrideProvider(DialogRef, {
      useValue: { disableClose: false, backdropClick: new Subject(), keydownEvents: new Subject(), close, closed: EMPTY },
    });
    const fixture = TestBed.createComponent(CultureReadingModal);
    fixture.detectChanges();
    type Modal = {
      stage: { set(value: string): void; (): string };
      note: { set(value: string): void };
      count: { set(value: string): void };
      canSave(): boolean;
      save(): void;
    };
    return { fixture, close, host: fixture.nativeElement as HTMLElement, modal: fixture.componentInstance as unknown as Modal };
  }

  it('starts on "plated" for a culture with no reading yet, and on nothing once it has one', () => {
    expect(open(WAITING).modal.stage()).toBe('plated');
    expect(open(LATE).modal.stage()).toBe('');
  });

  it('shows the days so far as a timeline, oldest first', () => {
    const { host } = open(LATE);
    const entries = [...host.querySelectorAll('[data-reading-entry]')].map((el) => el.textContent ?? '');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toContain('lis.cultures.stage.plated');
    expect(entries[1]).toContain('>100,000 CFU/mL');
  });

  it('a growth takes a colony count; a remark needs its words', async () => {
    const { modal, fixture, host } = open(FRESH);
    modal.stage.set('growth');
    fixture.detectChanges();
    expect(host.querySelector('[data-reading-count]')).not.toBeNull();
    modal.stage.set('note');
    expect(modal.canSave()).toBe(false);
    modal.note.set('Swarming on blood agar');
    expect(modal.canSave()).toBe(true);
  });

  it('saves the reading — the count only with a growth — and closes with the culture as saved', async () => {
    const { modal, fixture, close } = open(FRESH);
    modal.stage.set('growth');
    modal.count.set('>100,000 CFU/mL');
    modal.note.set('  lactose fermenter  ');
    modal.save();
    const post = TestBed.inject(HttpTestingController).expectOne((req) => req.method === 'POST' && req.url.endsWith('/microbiology/cultures/fresh/log'));
    expect(post.request.body).toEqual({ stage: 'growth', note: 'lactose fermenter', count: '>100,000 CFU/mL' });
    post.flush({ ...FRESH, cultureLog: [] });
    await fixture.whenStable();
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ _id: 'fresh' }));

    const plain = open(FRESH);
    plain.modal.stage.set('no_growth_yet');
    plain.modal.count.set('ignored');
    plain.modal.save();
    const second = TestBed.inject(HttpTestingController).expectOne((req) => req.url.endsWith('/log'));
    expect(second.request.body).toEqual({ stage: 'no_growth_yet' });
  });
});
