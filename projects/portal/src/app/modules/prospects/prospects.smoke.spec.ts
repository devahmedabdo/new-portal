import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { DataTableProvider } from '@space/ui-entity';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { ProspectCountsService } from '../../core/errors/prospect-counts.service';
import { ProspectAnalysisPage } from './analysis/prospect-analysis-page';
import { bestByReply, dailyBars, funnelSteps, insights, periodRange, replyTime } from './analysis/prospect-analysis';
import { ProspectsApi } from './data-access/prospects.api';
import {
  CURRENT_SYSTEMS,
  isProfileLink,
  LOST_REASONS,
  percent,
  shortLink,
  PROSPECT_BREAKDOWNS,
  PROSPECT_CHANNELS,
  PROSPECT_EDITIONS,
  PROSPECT_FRIENDSHIPS,
  PROSPECT_ROLES,
  PROSPECT_STATES,
  ProspectRow,
  ProspectStats,
} from './data-access/prospects.models';
import { ProspectEntryMemory } from './prospect-entry-memory';
import { ProspectFormModal } from './prospect-form-modal';
import { ProspectsPage } from './prospects-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const row: ProspectRow = {
  _id: 'p1',
  name: 'د. منى',
  profileUrl: 'https://www.facebook.com/profile.php?id=42',
  phone: '01114345007',
  labName: 'معمل الشفاء',
  role: 'owner',
  country: 'EG',
  city: 'طنطا',
  channel: 'facebook_group',
  group: 'معامل مصر',
  pitch: 'رسالة 1',
  currentSystem: 'excel',
  edition: 'online',
  prospectState: 'messaged',
  nextFollowUpOn: '2026-01-01',
  createdAt: '2026-11-25T09:00:00.000Z',
};

const empty = (): ProspectStats['breakdowns'] =>
  Object.fromEntries(PROSPECT_BREAKDOWNS.map((field) => [field, []])) as unknown as ProspectStats['breakdowns'];

const stats: ProspectStats = {
  range: { from: '2026-11-01', to: '2026-11-27' },
  total: 40,
  messaged: 38,
  seen: 30,
  replied: 19,
  interested: 6,
  won: 2,
  lost: 8,
  noReply: 5,
  states: { messaged: 6, seen: 8, replied: 5, interested: 3, won: 2, lost: 8, no_reply: 5 },
  medianReplyHours: 5.4,
  lostReasons: [
    { key: 'price', count: 5 },
    { key: 'not_ready', count: 3 },
  ],
  days: [
    { day: '2026-11-25', added: 12, replied: 6 },
    { day: '2026-11-27', added: 9, replied: 2 },
  ],
  breakdowns: {
    ...empty(),
    pitch: [
      { key: 'رسالة 1', total: 20, messaged: 20, seen: 17, replied: 12, interested: 4, won: 1, lost: 4 },
      { key: 'التقرير', total: 18, messaged: 18, seen: 13, replied: 7, interested: 2, won: 1, lost: 4 },
    ],
    group: [{ key: 'معامل مصر', total: 40, messaged: 38, seen: 30, replied: 19, interested: 6, won: 2, lost: 8 }],
    country: [{ key: 'EG', total: 40, messaged: 38, seen: 30, replied: 19, interested: 6, won: 2, lost: 8 }],
    friendship: [
      { key: 'friend', total: 10, messaged: 10, seen: 9, replied: 6, interested: 2, won: 1, lost: 2 },
      { key: 'not_friend', total: 20, messaged: 20, seen: 12, replied: 9, interested: 3, won: 1, lost: 4 },
      { key: null, total: 10, messaged: 8, seen: 6, replied: 4, interested: 1, won: 0, lost: 2 },
    ],
    channel: [{ key: 'facebook_group', total: 40, messaged: 38, seen: 30, replied: 19, interested: 6, won: 2, lost: 8 }],
  },
};

function configure(api: Partial<ProspectsApi>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: ProspectsApi, useValue: api },
      { provide: ProspectCountsService, useValue: { refresh: vi.fn(), due: () => 0 } },
    ] as never[],
  });
}

/** What sa-modal-shell reads off the ref it sits in. */
const dialogRef = (close: () => void) => ({ disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close, closed: EMPTY });

function openForm(value: string, api: Partial<ProspectsApi>, close = vi.fn()) {
  configure(api);
  TestBed.overrideProvider(DIALOG_DATA, { useValue: { value } });
  TestBed.overrideProvider(DialogRef, { useValue: dialogRef(close) });
  const fixture = TestBed.createComponent(ProspectFormModal);
  fixture.detectChanges();
  return { fixture, close };
}

describe('Prospects — smoke', () => {
  it('lists them: the profile link, WhatsApp, and a follow-up that is due', async () => {
    configure({ list: () => of({ items: [row], pagination: null }) as never });
    const fixture = TestBed.createComponent(ProspectsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('[data-prospect-row]').length).toBe(1);
    expect(el.textContent).toContain('معمل الشفاء');
    expect(el.querySelector('a[href="https://www.facebook.com/profile.php?id=42"]')).toBeTruthy();
    // With the platform's WhatsApp to read, the button opens the conversation in the portal.
    expect(el.querySelector('[data-open-chat]')?.getAttribute('href')).toContain('/whatsapp?phone=201114345007');
    expect(el.querySelector('a[href="https://wa.me/201114345007"]')).toBeNull();
    expect(el.querySelector('[data-due]')).toBeTruthy();
  });

  it('opens WhatsApp itself for an operator who may not read the platform chats', async () => {
    configure({ list: () => of({ items: [row], pagination: null }) as never });
    TestBed.overrideProvider(PermissionsService, {
      useValue: { has: (code: string) => code !== 'whatsapp:view', hasAny: () => true, hasAll: () => true },
    });
    const fixture = TestBed.createComponent(ProspectsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('a[href="https://wa.me/201114345007"]')).toBeTruthy();
    expect(el.querySelector('[data-open-chat]')).toBeNull();
  });

  it('searches a pasted Facebook link cut to what names the person', async () => {
    const list = vi.fn((_query: unknown) => of({ items: [row], pagination: null }));
    configure({ list } as never);
    const fixture = TestBed.createComponent(ProspectsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    const store = fixture.debugElement.injector.get(DataTableProvider) as unknown as { setSearch(term: string): void };
    store.setSearch(`https://web.facebook.com/groups/egylabs/user/100012345678/?__cft__[0]=${'A'.repeat(200)}`);
    await fixture.whenStable();
    const searched = list.mock.calls.map(([query]) => (query as { search?: string }).search).filter(Boolean);
    expect(searched.at(-1)).toBe('web.facebook.com/groups/egylabs/user/100012345678/');
  });

  it('a link searched for and not found opens the new form with it', async () => {
    configure({ check: () => of({ match: null }) } as never);
    TestBed.overrideProvider(DIALOG_DATA, { useValue: { value: 'new', profileUrl: 'https://www.facebook.com/profile.php?id=77' } });
    TestBed.overrideProvider(DialogRef, { useValue: dialogRef(vi.fn()) });
    const fixture = TestBed.createComponent(ProspectFormModal);
    fixture.detectChanges();
    await fixture.whenStable();
    const form = (fixture.componentInstance as unknown as { form: { getRawValue(): Record<string, unknown> } }).form;
    expect(form.getRawValue()['profileUrl']).toBe('https://www.facebook.com/profile.php?id=77');
  });

  it('opens a new form from the last one: same group, message, country and state', async () => {
    configure({});
    TestBed.overrideProvider(DIALOG_DATA, { useValue: { value: 'new' } });
    TestBed.overrideProvider(DialogRef, { useValue: dialogRef(vi.fn()) });
    TestBed.inject(ProspectEntryMemory).carry = { country: 'SA', channel: 'facebook_group', group: 'مختبرات السعودية', pitch: 'رسالة 2', prospectState: 'new' };
    const fixture = TestBed.createComponent(ProspectFormModal);
    fixture.detectChanges();
    await fixture.whenStable();
    const form = (fixture.componentInstance as unknown as { form: { getRawValue(): Record<string, unknown> } }).form;
    expect(form.getRawValue()).toMatchObject({ country: 'SA', group: 'مختبرات السعودية', pitch: 'رسالة 2', prospectState: 'new' });
    expect(fixture.nativeElement.querySelector('[data-add-another]')).toBeTruthy();
  });

  it('saves a new one as the server takes it, and remembers it for the next', async () => {
    const create = vi.fn(() => of({ ...row, _id: 'p2' }));
    const { fixture, close } = openForm('new', { create } as never);
    await fixture.whenStable();
    const modal = fixture.componentInstance as unknown as {
      form: { patchValue(v: Record<string, unknown>): void };
      store: { save(): void };
      again: { setValue(v: boolean): void };
    };
    modal.form.patchValue({ name: ' أحمد علي ', profileUrl: ' facebook.com/ahmed ', group: 'معامل مصر', pitch: 'رسالة 1', branches: '2', nextFollowUpOn: '2026-12-01' });
    modal.again.setValue(true);
    modal.store.save();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'أحمد علي',
        profileUrl: 'facebook.com/ahmed',
        phone: null,
        group: 'معامل مصر',
        branches: 2,
        prospectState: 'messaged',
        lostReason: null,
        nextFollowUpOn: '2026-12-01',
      }),
    );
    const memory = TestBed.inject(ProspectEntryMemory);
    expect(memory.carry).toMatchObject({ group: 'معامل مصر', pitch: 'رسالة 1' });
    expect(memory.again).toBe(true);
    expect(close).toHaveBeenCalled();
  });

  it('a refusal needs its reason, and shows the fields for it', async () => {
    const update = vi.fn(() => of(row));
    const { fixture } = openForm('p1', { get: () => of(row), update } as never);
    await fixture.whenStable();
    const modal = fixture.componentInstance as unknown as {
      form: { patchValue(v: Record<string, unknown>): void; invalid: boolean };
      store: { save(): void };
    };
    modal.form.patchValue({ prospectState: 'lost' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-lost-reason]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-follow-up]')).toBeNull();
    modal.store.save();
    expect(update).not.toHaveBeenCalled();
    modal.form.patchValue({ lostReason: 'price', lostDetail: 'عايز 200 في الشهر' });
    modal.store.save();
    expect(update).toHaveBeenCalledWith('p1', expect.objectContaining({ prospectState: 'lost', lostReason: 'price', nextFollowUpOn: null }));
  });

  it('chooses with one tap: the state, a refusal and its reason', async () => {
    const update = vi.fn(() => of(row));
    const { fixture } = openForm('p1', { get: () => of(row), update } as never);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const tap = async (selector: string) => {
      el.querySelector<HTMLButtonElement>(selector)!.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const modal = fixture.componentInstance as unknown as { form: { getRawValue(): Record<string, unknown> }; store: { save(): void } };
    // The row's own choices are the filled ones.
    expect(el.querySelector('[data-prospect-state] [data-choice="messaged"]')?.getAttribute('aria-checked')).toBe('true');
    expect(el.querySelector('[data-role] [data-choice="owner"]')?.getAttribute('aria-checked')).toBe('true');
    await tap('[data-prospect-state] [data-choice="seen"]');
    expect(modal.form.getRawValue()['prospectState']).toBe('seen');
    expect(el.querySelector('[data-prospect-state] [data-choice="messaged"]')?.getAttribute('aria-checked')).toBe('false');
    await tap('[data-prospect-state] [data-choice="lost"]');
    expect(el.querySelector('[data-lost-reason]')).toBeTruthy();
    modal.store.save();
    fixture.detectChanges();
    expect(update).not.toHaveBeenCalled();
    expect(el.querySelector('[data-lost-reason] control-error')).toBeTruthy();
    await tap('[data-lost-reason] [data-choice="price"]');
    modal.store.save();
    expect(update).toHaveBeenCalledWith('p1', expect.objectContaining({ prospectState: 'lost', lostReason: 'price' }));
  });

  it('asks whether we are friends, says what not being friends means, and clears on a second tap', async () => {
    const create = vi.fn(() => of({ ...row, _id: 'p3' }));
    const { fixture } = openForm('new', { create, check: () => of({ match: null }) } as never);
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const tap = async (selector: string) => {
      el.querySelector<HTMLButtonElement>(selector)!.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const modal = fixture.componentInstance as unknown as {
      form: { getRawValue(): Record<string, unknown>; patchValue(v: Record<string, unknown>): void };
      store: { save(): void };
    };
    expect(modal.form.getRawValue()['friendship']).toBeNull();
    expect(el.querySelector('[data-message-requests]')).toBeNull();
    await tap('[data-friendship] [data-choice="not_friend"]');
    expect(modal.form.getRawValue()['friendship']).toBe('not_friend');
    expect(el.querySelector('[data-message-requests]')).toBeTruthy();
    await tap('[data-friendship] [data-choice="not_friend"]');
    expect(modal.form.getRawValue()['friendship']).toBeNull();
    expect(el.querySelector('[data-message-requests]')).toBeNull();
    await tap('[data-friendship] [data-choice="requested"]');
    modal.form.patchValue({ name: 'سارة محمود' });
    modal.store.save();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ friendship: 'requested', prospectState: 'messaged' }));
  });

  it('says so when the person is saved already', async () => {
    vi.useFakeTimers();
    const check = vi.fn(() => of({ match: { _id: 'p9', name: 'د. منى', prospectState: 'replied' as const, field: 'profileUrl' as const } }));
    const { fixture } = openForm('new', { check } as never);
    const modal = fixture.componentInstance as unknown as { form: { get(n: string): { setValue(v: string): void } } };
    modal.form.get('profileUrl').setValue('https://m.facebook.com/profile.php?id=42');
    vi.advanceTimersByTime(450);
    fixture.detectChanges();
    vi.useRealTimers();
    expect(check).toHaveBeenCalledWith({ profileUrl: 'https://m.facebook.com/profile.php?id=42', phone: null, exclude: null });
    expect(fixture.nativeElement.querySelector('[data-prospect-match]')).toBeTruthy();
  });

  it('draws the analysis: figures, insights, the way to a subscription, reasons and breakdowns', async () => {
    configure({ stats: () => of(stats) });
    const fixture = TestBed.createComponent(ProspectAnalysisPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-kpi="replied"]')?.textContent).toContain('19');
    expect(el.querySelector('[data-kpi="seen"]')?.textContent).toContain('30');
    expect(el.querySelectorAll('[data-step]').length).toBe(5);
    expect(el.querySelector('[data-insight="unseen"]')).toBeTruthy();
    expect(el.querySelector('[data-insight="friendship"]')).toBeTruthy();
    expect(el.querySelector('[data-reason="price"]')).toBeTruthy();
    expect(el.querySelector('[data-insight="topReason"]')).toBeTruthy();
    expect(el.querySelector('[data-insight="bestPitch"]')).toBeTruthy();
    expect(el.querySelectorAll('[data-breakdown]').length).toBe(PROSPECT_BREAKDOWNS.length);
    expect(el.querySelector('[data-days]')).toBeTruthy();
  });

  it('picks the period with one tap', async () => {
    const statsCall = vi.fn((_range: unknown) => of(stats));
    configure({ stats: statsCall } as never);
    const fixture = TestBed.createComponent(ProspectAnalysisPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-analysis-period] [data-choice="all"]')!.click();
    await fixture.whenStable();
    expect(statsCall).toHaveBeenLastCalledWith({ from: null, to: null });
  });
});

describe('a Facebook link in the search', () => {
  it('is told from words', () => {
    expect(isProfileLink('https://www.facebook.com/ahmed')).toBe(true);
    expect(isProfileLink('facebook.com/profile.php?id=42')).toBe(true);
    expect(isProfileLink('m.facebook.com/ahmed')).toBe(true);
    expect(isProfileLink('أحمد علي')).toBe(false);
    expect(isProfileLink('ahmed.ali')).toBe(false);
    expect(isProfileLink(undefined)).toBe(false);
  });

  it('keeps the path, and the id of a profile.php link, and drops the rest', () => {
    expect(shortLink('https://www.facebook.com/profile.php?id=42&mibextid=ZbWKwL')).toBe('www.facebook.com/profile.php?id=42');
    expect(shortLink('https://m.facebook.com/ahmed.ali.75?ref=bookmarks#x')).toBe('m.facebook.com/ahmed.ali.75');
    expect(shortLink('facebook.com/groups/x/user/9/?__cft__[0]=AZ')).toBe('facebook.com/groups/x/user/9/');
  });
});

describe('the analysis, worked out', () => {
  it('periods are Cairo days, inclusive', () => {
    expect(periodRange('7d', '2026-11-27')).toEqual({ from: '2026-11-21', to: '2026-11-27' });
    expect(periodRange('month', '2026-11-27')).toEqual({ from: '2026-11-01', to: '2026-11-27' });
    expect(periodRange('30d', '2026-03-01')).toEqual({ from: '2026-01-31', to: '2026-03-01' });
    expect(periodRange('all', '2026-11-27')).toEqual({ from: null, to: null });
  });

  it('rates multiply first', () => {
    expect(percent(11500, 20000)).toBe(58);
    expect(percent(1, 0)).toBeNull();
  });

  it('each step of the funnel is a share of the messaged, and of the step before', () => {
    const steps = funnelSteps(stats);
    expect(steps.map((s) => s.key)).toEqual(['messaged', 'seen', 'replied', 'interested', 'won']);
    expect(steps.map((s) => s.count)).toEqual([38, 30, 19, 6, 2]);
    expect(steps[1]).toMatchObject({ ofMessaged: 79, ofPrevious: 79 });
    expect(steps[2]).toMatchObject({ ofMessaged: 50, ofPrevious: 63 });
    expect(steps[0].ofPrevious).toBeNull();
  });

  it('reply time reads as a person would say it', () => {
    expect(replyTime(0.25)).toEqual({ value: 15, unit: 'minutes' });
    expect(replyTime(5.4)).toEqual({ value: 5, unit: 'hours' });
    expect(replyTime(72)).toEqual({ value: 3, unit: 'days' });
    expect(replyTime(null)).toBeNull();
  });

  it('never calls a row the best on fewer than five messages', () => {
    const best = bestByReply([
      { key: 'one', total: 1, messaged: 1, seen: 1, replied: 1, interested: 0, won: 0, lost: 0 },
      { key: 'many', total: 10, messaged: 10, seen: 8, replied: 4, interested: 0, won: 0, lost: 0 },
    ]);
    expect(best?.key).toBe('many');
    expect(insights({ ...stats, messaged: 3 })).toEqual([{ kind: 'tooFew' }]);
  });

  it('says the top reason, the best message and how many never answered', () => {
    const said = insights(stats);
    expect(said).toContainEqual({ kind: 'topReason', reason: 'price', count: 5, share: 63 });
    expect(said).toContainEqual({ kind: 'bestPitch', key: 'رسالة 1', rate: 60, messaged: 20 });
    expect(said).toContainEqual({ kind: 'unanswered', count: 19, share: 50 });
    expect(said).toContainEqual({ kind: 'unseen', count: 8, share: 21 });
    expect(said).toContainEqual({ kind: 'friendship', friend: 90, notFriend: 60 });
    // One group only: nothing to compare it with.
    expect(said.find((i) => i.kind === 'bestGroup')).toBeUndefined();
  });

  it('compares friends with strangers only with enough of each', () => {
    const few = { ...stats, breakdowns: { ...stats.breakdowns, friendship: [stats.breakdowns.friendship[0], { ...stats.breakdowns.friendship[1], messaged: 4 }] } };
    expect(insights(few).find((i) => i.kind === 'friendship')).toBeUndefined();
    expect(insights({ ...stats, seen: 38 }).find((i) => i.kind === 'unseen')).toBeUndefined();
  });

  it('draws every day of the period, an empty one as 0', () => {
    const bars = dailyBars(stats, { from: '2026-11-25', to: '2026-11-27' });
    expect(bars.map((b) => b.added)).toEqual([12, 0, 9]);
  });
});

describe('the words', () => {
  it('has every state, reason, role, channel, system, edition, period and breakdown in both bundles', () => {
    for (const bundle of [arBundle, enBundle] as Record<string, any>[]) {
      const p = bundle['portal']?.['prospects'];
      expect(p?.['title']).toBeTruthy();
      for (const key of PROSPECT_STATES) expect(p['states'][key], key).toBeTruthy();
      for (const key of LOST_REASONS) expect(p['reasons'][key], key).toBeTruthy();
      for (const key of PROSPECT_ROLES) expect(p['roles'][key], key).toBeTruthy();
      for (const key of PROSPECT_CHANNELS) expect(p['channels'][key], key).toBeTruthy();
      for (const key of CURRENT_SYSTEMS) expect(p['systems'][key], key).toBeTruthy();
      for (const key of PROSPECT_EDITIONS) expect(p['editions'][key], key).toBeTruthy();
      for (const key of PROSPECT_FRIENDSHIPS) expect(p['friendships'][key], key).toBeTruthy();
      expect(p['fields']['friendship']).toBeTruthy();
      for (const key of ['friendshipHint', 'messageRequestsHint']) expect(p[key], key).toBeTruthy();
      for (const key of ['kpi', 'funnel', 'cols']) expect(p['analysis'][key]['seen'], key).toBeTruthy();
      for (const key of ['7d', '30d', '90d', 'month', 'all']) expect(p['analysis']['periods'][key], key).toBeTruthy();
      for (const key of PROSPECT_BREAKDOWNS) expect(p['analysis']['by'][key], key).toBeTruthy();
      for (const key of ['topReason', 'bestPitch', 'bestGroup', 'unseen', 'friendship', 'unanswered', 'tooFew', 'none']) expect(p['analysis']['insights'][key], key).toBeTruthy();
      for (const key of ['minutes', 'hours', 'days']) expect(p['analysis']['units'][key], key).toBeTruthy();
    }
  });
});
