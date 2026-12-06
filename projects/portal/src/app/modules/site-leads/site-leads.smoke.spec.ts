import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { LeadCountsService } from '../../core/errors/lead-counts.service';
import { SiteLeadsApi } from './data-access/site-leads.api';
import { SiteLeadRow } from './data-access/site-leads.models';
import { LeadFollowModal } from './lead-follow-modal';
import { SiteLeadsPage } from './site-leads-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const lead: SiteLeadRow = {
  _id: 'l1',
  name: 'د. منى',
  lab: 'معمل الشفاء',
  phone: '+20 100 000 0000',
  city: 'طنطا',
  edition: 'offline',
  note: 'فرعين وجهاز كوباس',
  leadState: 'new',
  createdAt: '2026-11-25T09:00:00.000Z',
};

function configure(api: Partial<SiteLeadsApi>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: SiteLeadsApi, useValue: api },
      { provide: LeadCountsService, useValue: { refresh: vi.fn(), fresh: () => 0 } },
    ] as never[],
  });
}

describe('Demo requests — smoke', () => {
  it('lists the requests', async () => {
    configure({ list: () => of({ items: [lead], pagination: null }) as never });
    const fixture = TestBed.createComponent(SiteLeadsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('[data-lead-row]').length).toBe(1);
    expect(el.textContent).toContain('معمل الشفاء');
    // The phone opens the conversation in the portal, on the platform's number.
    expect(el.querySelector('[data-lead-chat]')?.getAttribute('href')).toContain('/whatsapp?phone=201000000000');
  });

  it('opens WhatsApp itself for an operator who may not read the platform chats', async () => {
    configure({ list: () => of({ items: [lead], pagination: null }) as never });
    TestBed.overrideProvider(PermissionsService, {
      useValue: { has: (code: string) => code !== 'whatsapp:view', hasAny: () => true, hasAll: () => true },
    });
    const fixture = TestBed.createComponent(SiteLeadsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('a[href="https://wa.me/201000000000"]')).toBeTruthy();
    expect(el.querySelector('[data-lead-chat]')).toBeNull();
  });

  it('deletes one — after asking — and counts again', async () => {
    const remove = vi.fn(() => of(null));
    configure({ list: () => of({ items: [lead], pagination: null }) as never, remove } as never);
    const ask = vi.fn(async (options: { action: () => unknown }) => {
      await options.action();
      return true;
    });
    TestBed.overrideProvider(ConfirmService, { useValue: { ask } });
    const fixture = TestBed.createComponent(SiteLeadsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const button = el.querySelector('[data-lead-delete] button') as HTMLButtonElement;
    expect(button).toBeTruthy();
    button.click();
    await fixture.whenStable();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ titleKey: 'portal.leads.deleteTitle', color: 'error' }));
    expect(remove).toHaveBeenCalledWith('l1');
    expect(TestBed.inject(LeadCountsService).refresh).toHaveBeenCalled();
  });

  it('offers no delete to a role without the permission', async () => {
    configure({ list: () => of({ items: [lead], pagination: null }) as never });
    TestBed.overrideProvider(PermissionsService, {
      // `*appHasPerm` asks `hasAny`.
      useValue: {
        has: (code: string) => code !== 'site-leads:delete',
        hasAny: (codes: string[]) => codes.some((code) => code !== 'site-leads:delete'),
        hasAll: () => true,
      },
    });
    const fixture = TestBed.createComponent(SiteLeadsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-lead-delete]')).toBeNull();
  });

  it('keeps the delete wording in both languages', () => {
    for (const bundle of [arBundle, enBundle] as any[]) {
      expect(bundle.portal.leads.deleteTitle).toBeTruthy();
      expect(bundle.portal.leads.deleteMessage).toBeTruthy();
      expect(bundle.portal.leads.deleted).toBeTruthy();
    }
  });

  it('follows one up: its state and a note', async () => {
    const follow = vi.fn(() => of({ ...lead, leadState: 'contacted' as const }));
    configure({ follow } as never);
    const close = vi.fn();
    TestBed.overrideProvider(DIALOG_DATA, { useValue: { lead } });
    // What sa-modal-shell reads off the ref it sits in, or it throws while rendering.
    TestBed.overrideProvider(DialogRef, {
      useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close, closed: EMPTY },
    });
    const fixture = TestBed.createComponent(LeadFollowModal);
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as { leadState: string; followUp: string; save(): void };
    modal.leadState = 'contacted';
    modal.followUp = ' اتصلت، الديمو الخميس ';
    modal.save();
    expect(follow).toHaveBeenCalledWith('l1', { leadState: 'contacted', followUp: 'اتصلت، الديمو الخميس' });
    expect(close).toHaveBeenCalledWith(true);
  });

  it('has its words in both bundles', () => {
    for (const bundle of [arBundle, enBundle] as Record<string, any>[]) {
      expect(bundle['portal']?.['leads']?.['title']).toBeTruthy();
      for (const state of ['new', 'contacted', 'demo', 'won', 'lost']) expect(bundle['portal']['leads']['states'][state]).toBeTruthy();
    }
  });
});
