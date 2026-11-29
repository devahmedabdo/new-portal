import { CdkConnectedOverlay } from '@angular/cdk/overlay';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { DesktopService } from '../../../desktop/desktop';
import { ExportsService } from '../../../exports/exports.service';
import { NotificationsService } from './notifications.service';
import { Notifications } from './notifications';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/**
 * The panel stays on a phone's screen.
 *
 * On a phone the bell sits a little way in from the edge of the header, and the
 * panel hung from it ran off the far side: it had neither `push` nor a viewport
 * margin, so the CDK settled for whichever position showed the most of it. jsdom
 * lays nothing out, so what is pinned here is the configuration that keeps it on.
 */
describe('the notifications panel on a narrow screen', () => {
  function render() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        ...provideSpaceUiTesting(),
        provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
        provideRouter([]),
        { provide: DesktopService, useValue: { bridge: null, present: false } },
        {
          provide: NotificationsService,
          useValue: {
            refresh: vi.fn(), markRead: vi.fn(), markAllRead: vi.fn(), selectTab: vi.fn(), loadMore: vi.fn(),
            unreadCount: () => 0, items: () => [], loading: () => false, loadingMore: () => false,
            hasMore: () => false, tab: () => 'unread',
          },
        },
        { provide: ExportsService, useValue: { saveFile: vi.fn() } },
      ] as never[],
    });
    const fixture = TestBed.createComponent(Notifications);
    fixture.detectChanges();
    return fixture;
  }

  it('is pushed back onto the screen, 8px from its edges, and opens under the bell', () => {
    const fixture = render();
    // On an <ng-template>, so a node rather than an element: `query` never sees it.
    const overlay = fixture.debugElement.queryAllNodes(By.directive(CdkConnectedOverlay))[0].injector.get(CdkConnectedOverlay);
    expect(overlay.push).toBe(true);
    expect(overlay.viewportMargin).toBe(8);
    expect(overlay.positions.length).toBeGreaterThan(0);
    expect(overlay.positions.every((position) => position.originY === 'bottom' && position.overlayY === 'top')).toBe(true);
  });

  it('is never wider than the screen less those margins, nor taller than it', async () => {
    const fixture = render();
    (fixture.componentInstance as unknown as { toggle(): void }).toggle();
    fixture.detectChanges();
    await fixture.whenStable();

    const panel = document.querySelector<HTMLElement>('[data-notifications-panel]')!;
    expect(panel).not.toBeNull();
    expect(panel.className).toContain('w-[min(24rem,calc(100vw-1rem))]');
    expect(panel.className).not.toMatch(/(^|\s)w-96(\s|$)/);
    expect(panel.querySelector('.overflow-y-auto')!.className).toContain('max-h-[min(24rem,calc(100dvh-12rem))]');
  });

  // The owner, 2026-11-29: "tabs, not two buttons" — unread first.
  it('switches between unread and all with TABS, unread first', async () => {
    const fixture = render();
    (fixture.componentInstance as unknown as { toggle(): void }).toggle();
    fixture.detectChanges();
    await fixture.whenStable();

    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[data-notifications-tabs] [role="tab"]')];
    expect(tabs.map((tab) => tab.getAttribute('data-notifications-tab'))).toEqual(['unread', 'all']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    tabs[1].click();
    const service = TestBed.inject(NotificationsService) as unknown as { selectTab: ReturnType<typeof vi.fn> };
    expect(service.selectTab).toHaveBeenCalledWith('all');
  });
});
