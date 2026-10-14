import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Badge, Btn, Card, Icon, PageHeadActions, TooltipDirective } from '@space/ui';
import { of, tap } from 'rxjs';

import { ConvoysStore } from '../../core/data/convoys.store';
import { Convoy } from '../../core/data/models';
import { convoyTotals } from '../../core/data/money';
import { VisitsStore } from '../../core/data/visits.store';
import { MoneyPipe } from '../../shared/money.pipe';
import { StatusBadge } from '../../shared/status-badge';
import { Toaster } from '../../shared/toaster';
import { ConvoyFormModal } from './convoy-form-modal';

/**
 * Convoys (`/convoys`) — the trips themselves.
 *
 * A card each rather than a table row: what matters about a convoy is its
 * standing (how many patients, how much collected, how much still owed), and
 * that is four numbers per convoy, not four columns.
 *
 * Closing is the normal end of a convoy and is reversible. Deleting takes its
 * visits with it, so it is only offered on an empty one — a convoy with
 * patients in it is a set of books, and books are closed, not deleted.
 */
@Component({
  selector: 'app-convoys-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Card,
    Btn,
    Badge,
    Icon,
    DatePipe,
    MoneyPipe,
    StatusBadge,
    TooltipDirective,
    PageHeadActions,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-btn *pageHeadActions variant="primary" color="success" icon="plus" (clicked)="open('new')">
        {{ t('cv.convoy.add') }}
      </sa-btn>

      @if (!rows().length) {
        <sa-card classes="text-center py-10">
          <sa-icon class="mx-auto mb-3 block text-ink-muted" icon="shipping-truck" [size]="40"></sa-icon>
          <p class="font-medium text-ink">{{ t('cv.convoy.emptyTitle') }}</p>
          <p class="mt-1 text-sm text-ink-secondary">{{ t('cv.convoy.emptyHint') }}</p>
          <sa-btn class="mt-4 inline-block" variant="primary" color="success" icon="plus" (clicked)="open('new')">
            {{ t('cv.convoy.add') }}
          </sa-btn>
        </sa-card>
      } @else {
        <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          @for (row of rows(); track row.convoy.id) {
            <sa-card [classes]="row.isActive ? 'ring-2 ring-brand' : ''">
              <div class="flex items-start gap-3">
                <div class="min-w-0 grow">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="truncate font-semibold text-ink">{{ row.convoy.name }}</h3>
                    @if (row.isActive) {
                      <sa-badge color="primary">{{ t('cv.convoy.active') }}</sa-badge>
                    }
                    <app-status-badge kind="convoy" [value]="row.convoy.closed"></app-status-badge>
                  </div>
                  <p class="mt-0.5 truncate text-sm text-ink-secondary">
                    {{ row.convoy.date | date: 'fullDate' }}
                    @if (row.convoy.place) {
                      · {{ row.convoy.place }}
                    }
                  </p>
                </div>
              </div>

              <dl class="mt-4 grid grid-cols-2 gap-3 border-t border-edge pt-3 text-sm">
                <div>
                  <dt class="text-xs text-ink-secondary">{{ t('cv.home.visits') }}</dt>
                  <dd class="tnum font-semibold text-ink">{{ row.totals.visits }}</dd>
                </div>
                <div>
                  <dt class="text-xs text-ink-secondary">{{ t('cv.home.collected') }}</dt>
                  <dd class="tnum font-semibold text-ink">{{ row.totals.collected | money }}</dd>
                </div>
                <div>
                  <dt class="text-xs text-ink-secondary">{{ t('cv.home.billed') }}</dt>
                  <dd class="tnum text-ink-secondary">{{ row.totals.billed | money }}</dd>
                </div>
                <div>
                  <dt class="text-xs text-ink-secondary">{{ t('cv.home.due') }}</dt>
                  <dd
                    class="tnum font-semibold"
                    [class]="row.totals.due ? 'text-error-600 dark:text-error-300' : 'text-ink-secondary'"
                  >
                    {{ row.totals.due | money }}
                  </dd>
                </div>
              </dl>

              <div class="mt-4 flex flex-wrap items-center gap-2 border-t border-edge pt-3">
                @if (!row.isActive) {
                  <sa-btn icon="check-mark" (clicked)="activate(row.convoy)">
                    {{ t('cv.convoy.active') }}
                  </sa-btn>
                }
                <sa-btn
                  variant=""
                  icon="edit"
                  [saTooltip]="t('common.edit')"
                  (clicked)="open(row.convoy.id)"
                ></sa-btn>
                <sa-btn
                  variant=""
                  [icon]="row.convoy.closed ? 'unlock' : 'lock'"
                  [saTooltip]="row.convoy.closed ? t('cv.convoy.reopen') : t('cv.convoy.close')"
                  (clicked)="toggleClosed(row.convoy)"
                ></sa-btn>
                <sa-btn
                  class="ms-auto"
                  variant=""
                  color="error"
                  icon="delete"
                  [disabled]="row.totals.visits > 0"
                  [saTooltip]="
                    row.totals.visits > 0
                      ? t('cv.convoy.hasVisits', { count: row.totals.visits })
                      : t('common.delete')
                  "
                  (clicked)="remove(row.convoy)"
                ></sa-btn>
              </div>
            </sa-card>
          }
        </div>
      }
    </ng-container>
  `,
})
export class ConvoysPage {
  private readonly convoys = inject(ConvoysStore);
  private readonly visits = inject(VisitsStore);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);

  /** One card's worth of state: the convoy, whether it is current, its books. */
  protected readonly rows = computed(() => {
    const activeId = this.convoys.activeIdValue();
    const visits = this.visits.all();
    return this.convoys.sorted().map((convoy) => ({
      convoy,
      isActive: convoy.id === activeId,
      totals: convoyTotals(visits.filter((visit) => visit.convoyId === convoy.id)),
    }));
  });

  protected open(value: string): void {
    this.modals.open(ConvoyFormModal, { data: { value } }, 'top');
  }

  protected activate(convoy: Convoy): void {
    this.convoys.setActive(convoy.id);
  }

  protected toggleClosed(convoy: Convoy): void {
    if (convoy.closed) {
      this.convoys.setClosed(convoy.id, false);
      return;
    }

    void this.confirm
      .ask({
        titleKey: 'cv.convoy.closeTitle',
        messageKey: 'cv.convoy.closeMessage',
        color: 'warning',
        action: () => of(this.convoys.setClosed(convoy.id, true)),
      })
      .then(() => undefined);
  }

  protected remove(convoy: Convoy): void {
    void this.confirm
      .ask({
        titleKey: 'cv.convoy.deleteTitle',
        messageKey: 'cv.convoy.deleteMessage',
        color: 'error',
        // The button only appears on an empty convoy, but the sweep runs
        // anyway: another tab could have registered someone into it while
        // this dialog was open, and orphaned visits would then be invisible.
        action: () =>
          of(null).pipe(
            tap(() => {
              this.visits.removeForConvoy(convoy.id);
              this.convoys.remove(convoy.id);
            }),
          ),
      })
      .then((ok) => {
        if (ok) this.toaster.deleted('cv.convoy.title');
      });
  }
}
