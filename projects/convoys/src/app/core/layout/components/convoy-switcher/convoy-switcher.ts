import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalService } from '@space/ui-modal';
import { Badge, Icon, MenuItem, Popup } from '@space/ui';

import { ConvoysStore } from '../../../data/convoys.store';
import { VisitsStore } from '../../../data/visits.store';
import { Convoy } from '../../../data/models';
import { ConvoyFormModal } from '../../../../modules/convoys/convoy-form-modal';

/**
 * Which convoy the app is looking at, and how to change it.
 *
 * This is the header's most important control, so it is the widest thing in
 * it: everything money-related on every other screen is scoped to whatever it
 * says, and a technician who registers twenty patients into last week's convoy
 * because the header was a quiet icon has lost a morning's books.
 */
@Component({
  selector: 'app-convoy-switcher',
  imports: [TranslocoDirective, Popup, MenuItem, Icon, Badge, DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sa-popup *transloco="let t" #menu header_class="block" [width]="290" [height]="420">
      <button
        popup-trigger
        type="button"
        class="group flex h-9 max-w-[16rem] cursor-pointer items-center gap-2 rounded-lg border border-edge bg-panel px-2.5 text-start hover:bg-panel-hover"
      >
        <sa-icon class="shrink-0 text-brand" icon="shipping-truck" [size]="18"></sa-icon>
        <span class="min-w-0 leading-tight">
          <span class="block truncate text-[13px] font-medium text-ink">
            {{ active()?.name || t('cv.convoy.noneTitle') }}
          </span>
          @if (active(); as convoy) {
            <span class="block truncate text-[11px] text-ink-secondary">
              {{ convoy.date | date: 'mediumDate' }}
              @if (convoy.place) {
                · {{ convoy.place }}
              }
            </span>
          }
        </span>
        <sa-icon class="shrink-0 text-ink-secondary" icon="down" [size]="16"></sa-icon>
      </button>

      <div class="border-b border-edge px-3 py-2 text-xs text-ink-secondary">
        {{ t('cv.convoy.switch') }}
      </div>

      @for (convoy of convoys(); track convoy.id) {
        <menu-item
          [selected]="convoy.id === active()?.id"
          [select]="true"
          (clicked)="choose(convoy, menu)"
        >
          <span class="min-w-0">
            <span class="flex items-center gap-2">
              <span class="truncate">{{ convoy.name }}</span>
              @if (convoy.closed) {
                <sa-badge color="neutral">{{ t('cv.convoy.closed') }}</sa-badge>
              }
            </span>
            <span class="block text-[11px] text-ink-secondary">
              {{ convoy.date | date: 'mediumDate' }} ·
              {{ t('cv.convoy.hasVisits', { count: visitCount(convoy.id) }) }}
            </span>
          </span>
        </menu-item>
      }

      <menu-item icon="plus" [divider]="true" (clicked)="create(menu)">
        {{ t('cv.convoy.add') }}
      </menu-item>
      <menu-item icon="settings" routerLink="/convoys" (clicked)="menu.close()">
        {{ t('cv.convoy.title') }}
      </menu-item>
    </sa-popup>
  `,
})
export class ConvoySwitcher {
  private readonly store = inject(ConvoysStore);
  private readonly visits = inject(VisitsStore);
  private readonly modals = inject(ModalService);

  protected readonly convoys = this.store.sorted;
  protected readonly active = this.store.active;

  protected visitCount(convoyId: string): number {
    return this.visits.countForConvoy(convoyId);
  }

  protected choose(convoy: Convoy, menu: Popup): void {
    this.store.setActive(convoy.id);
    menu.close();
  }

  protected create(menu: Popup): void {
    menu.close();
    // `create()` already activates what it makes, so there is nothing to do
    // with the result here beyond letting the modal close.
    this.modals.open(ConvoyFormModal, { data: { value: 'new' } }, 'top');
  }
}
