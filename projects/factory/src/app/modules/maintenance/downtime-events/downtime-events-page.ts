import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Badge,
  Btn,
  Option,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import {
  DataTable,
  DateRangeFilter,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { DowntimeEventsApi } from '../data-access/maintenance.api';
import {
  DowntimeEventRow,
  OpenDowntimeRow,
  durationMinutes,
  formatDuration,
  isOpen,
} from '../data-access/maintenance.models';
import { DowntimeEventFormModal } from './downtime-event-form-modal';

/**
 * The stoppage register (`/maintenance/downtime-events`).
 *
 * ## The board on top is what is down RIGHT NOW
 *
 * `GET /downtime-events/open` is the one call in this module that answers a
 * question about the present rather than about a window, and it is the first
 * thing anybody opening this screen wants. It is rendered above the table rather
 * than as a filter, because "which machines are stopped" and "what happened last
 * week" are different questions and a filter makes them look like the same one.
 *
 * It is not polled. A stoppage lasts minutes to hours, so a screen that
 * refreshes itself every few seconds spends the shift making requests to
 * discover nothing changed; the elapsed figures are recomputed locally from a
 * ticking clock instead, and the board reloads when somebody acts.
 *
 * ## Duration is derived here exactly as it is on the server
 *
 * Nothing stores one. `durationMinutes` mirrors the server so a row reads the
 * same whether it came from a list or from a report — and an OPEN row's figure
 * grows against the local clock, which is why every row on one render is
 * measured against a single `now`.
 */
@Component({
  selector: 'app-downtime-events-page',
  templateUrl: './downtime-events-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    DateRangeFilter,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<DowntimeEventRow>({
      fetch: (query) => inject(DowntimeEventsApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'machine', labelKey: 'factory.machines.title' },
        { key: 'reason', labelKey: 'factory.downtimeEvents.fields.reason' },
        { key: 'startedAt', labelKey: 'factory.downtimeEvents.fields.startedAt' },
        { key: 'duration', labelKey: 'factory.downtimeEvents.fields.duration' },
        { key: 'cost', labelKey: 'factory.downtimeEvents.fields.cost', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.downtimeEvents.searchPlaceholder' },
      filter: {
        active: true,
        // `duration` and `cost` are absent on purpose — both are computed after
        // the page is read, so the server cannot filter or sort on them.
        columns: ['machineId', 'reasonId', 'startedAt'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.downtimeEvents.emptyTitle',
          descriptionKey: 'factory.downtimeEvents.emptyHint',
          actions: [
            {
              labelKey: 'factory.downtimeEvents.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.downtimeEventsCreate,
              run: () => inject(ModalRouteService).openParam('stoppage', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.downtimeEvents.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DowntimeEventsPage {
  protected readonly PERM = PERM;
  protected readonly isOpen = isOpen;
  protected readonly formatDuration = formatDuration;

  private readonly api = inject(DowntimeEventsApi);
  private readonly store = injectDataTable<DowntimeEventRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** What is down right now. Reloaded on action, not polled. */
  protected readonly openEvents = signal<OpenDowntimeRow[]>([]);
  protected readonly loadingBoard = signal(false);

  /**
   * One clock for the whole render.
   *
   * Every open row's elapsed figure is measured against this, so two rows on the
   * same screen cannot disagree by the milliseconds it took to draw them.
   */
  private readonly now = signal(new Date());

  protected readonly boardRows = computed(() => {
    const asOf = this.now();
    return this.openEvents().map((row) => ({
      ...row,
      elapsed: durationMinutes(row, asOf),
    }));
  });

  /** Deep-linkable create/edit modal: `?stoppage=new` or `?stoppage=<id>`. */
  protected readonly stoppageRoute = injectModalHost().bind({
    param: 'stoppage',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        DowntimeEventFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.refresh();
      });
      return ref;
    },
  });

  constructor() {
    this.loadBoard();
  }

  protected refresh(): void {
    this.now.set(new Date());
    this.store.revalidate();
    this.loadBoard();
  }

  private loadBoard(): void {
    this.loadingBoard.set(true);
    this.api
      .open()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.now.set(new Date());
          this.openEvents.set(rows ?? []);
          this.loadingBoard.set(false);
        },
        error: () => this.loadingBoard.set(false),
      });
  }

  /** Minutes, or minutes-so-far on an open stoppage. */
  protected duration(row: DowntimeEventRow): string {
    return formatDuration(durationMinutes(row, this.now()));
  }

  /**
   * What the stoppage cost.
   *
   * From the SNAPSHOT when it has one, falling back to the machine's current
   * rate for an open event — which has no snapshot yet, because the snapshot is
   * taken at close. Mirrors the server exactly; a screen that computed it
   * differently would disagree with the report beneath it.
   */
  protected cost(row: DowntimeEventRow): number | null {
    const rate = row.machineSnapshot?.hourlyRate ?? row.machine?.hourlyRate;
    if (!rate) return null;
    return (
      Math.round((durationMinutes(row, this.now()) / 60) * Number(rate) * 100) / 100
    );
  }

  /**
   * The machine is running again.
   *
   * Confirmed, because it stamps a time that is then the stoppage's official
   * end — and because closing the wrong machine's stoppage on a busy shift is an
   * easy mis-click with a report-sized consequence.
   */
  protected close(row: DowntimeEventRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.downtimeEvents.closeTitle',
        messageKey: 'factory.downtimeEvents.closeMessage',
        color: 'success',
        action: () =>
          this.api
            .close(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.downtimeEvents.closed'),
          type: 'success',
        });
        this.refresh();
      });
  }

  protected remove(row: DowntimeEventRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.downtimeEvents.deleteTitle',
        messageKey: 'factory.downtimeEvents.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.downtimeEvents.deleted'),
          type: 'error',
        });
        this.refresh();
      });
  }
}
