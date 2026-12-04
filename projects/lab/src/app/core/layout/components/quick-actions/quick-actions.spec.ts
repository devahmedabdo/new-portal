import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PERM } from '../../../permissions/perm-keys';
import { VISITS_TODAY_STATE } from '../../../../modules/visits/list/visits-today';
import { QUICK_ACTIONS, QuickActions } from './quick-actions';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const EVERYTHING = QUICK_ACTIONS.flatMap((action) => action.perms);

function render({ wide, granted = EVERYTHING }: { wide: boolean; granted?: readonly string[] }) {
  TestBed.resetTestingModule();
  const has = new Set(granted);
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: ViewportService, useValue: { isDesktop: signal(wide) } },
      { provide: PermissionsService, useValue: { hasAll: (keys: readonly string[]) => keys.every((key) => has.has(key)) } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(QuickActions);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const keys = (root: ParentNode) =>
    [...root.querySelectorAll('[data-quick-action]')].map((el) => el.getAttribute('data-quick-action'));
  return { fixture, host, keys };
}

describe('the header quick actions', () => {
  it('on a desktop, draws each one as a button — new visit first, and the main one', () => {
    const { host, keys } = render({ wide: true });
    expect(host.querySelector('[data-quick-actions="buttons"]')).not.toBeNull();
    expect(host.querySelector('[data-quick-actions="menu"]')).toBeNull();
    expect(keys(host)).toEqual(['visit', 'today', 'expense']);
    expect(host.querySelector('[data-quick-action="visit"]')!.textContent).toContain('lis.visits.add');
  });

  it('a desktop button navigates the same way — "Today’s visits" with its state', async () => {
    const { fixture, host } = render({ wide: true });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    (host.querySelector('[data-quick-action="today"] button') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/visits'], { queryParams: {}, state: { [VISITS_TODAY_STATE]: true }, onSameUrlNavigation: 'reload' });
  });

  it('below that, folds them into ONE + button, and no copy of the buttons stays behind', async () => {
    const { fixture, host, keys } = render({ wide: false });
    expect(host.querySelector('[data-quick-actions="buttons"]')).toBeNull();
    expect(host.querySelector('[data-quick-actions-trigger]')).not.toBeNull();
    // Nothing in the page until it is opened: the menu lives in the overlay.
    expect(keys(document)).toEqual([]);

    (host.querySelector('[data-quick-actions-trigger]') as HTMLElement).closest('.cursor-pointer')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(keys(document)).toEqual(['visit', 'today', 'expense']);
  });

  it('a pick from the menu goes where its button does — today’s visits with the state that asks for today — and closes the menu', async () => {
    const { fixture, host } = render({ wide: false });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    (host.querySelector('[data-quick-actions-trigger]') as HTMLElement).closest('.cursor-pointer')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();

    const today = document.querySelector('[data-quick-action="today"] > div') as HTMLElement;
    today.click();
    fixture.detectChanges();
    await fixture.whenStable();
    // `reload`: pressed over a `/visits` that is already the URL, the router would otherwise ignore it.
    expect(navigate).toHaveBeenCalledWith(['/visits'], { queryParams: {}, state: { [VISITS_TODAY_STATE]: true }, onSameUrlNavigation: 'reload' });
    expect(document.querySelector('[data-quick-action]')).toBeNull();
  });

  it('offers only what the role may both open and create — and nothing at all for a role that may start none', () => {
    // May create expenses but not open the expenses list, nor the visits: either link would end on /forbidden.
    let view = render({ wide: true, granted: [PERM.visitsCreate, PERM.expensesCreate] });
    expect(view.keys(view.host)).toEqual(['visit']);

    view = render({ wide: true, granted: [] });
    expect(view.host.querySelector('[data-quick-actions]')).toBeNull();
    view = render({ wide: false, granted: [] });
    expect(view.host.querySelector('[data-quick-actions-trigger]')).toBeNull();
  });
});
