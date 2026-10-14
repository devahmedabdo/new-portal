import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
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
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { DowntimeReasonsApi } from '../data-access/maintenance.api';
import { DowntimeReasonRow } from '../data-access/maintenance.models';
import { DowntimeReasonFormModal } from './downtime-reason-form-modal';

/**
 * The reason catalogue (`/maintenance/downtime-reasons`) — why machines stop.
 *
 * ## `isPlanned` is the only column that matters, and the table says why
 *
 * It decides whether a stoppage's time leaves the availability denominator or
 * counts against the machine. A booked maintenance window classified as
 * unplanned is charged twice — the machine neither ran nor was excused — so a
 * mill that maintains its plant diligently scores worse than one that never
 * stops.
 *
 * That is not something to render as a quiet boolean tick. It gets a badge with
 * words, and the form states the consequence beside the switch.
 *
 * ## A used reason cannot be deleted, only deactivated
 *
 * Every stoppage points at one, and a Pareto grouping by a reason that no longer
 * lists silently drops those hours: the total falls and nothing says why. The
 * server refuses it; the screen offers deactivation as the obvious alternative
 * rather than letting somebody discover the 422.
 */
@Component({
  selector: 'app-downtime-reasons-page',
  templateUrl: './downtime-reasons-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<DowntimeReasonRow>({
      fetch: (query) => inject(DowntimeReasonsApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'category', labelKey: 'factory.downtimeReasons.fields.category' },
        { key: 'isPlanned', labelKey: 'factory.downtimeReasons.fields.isPlanned' },
        {
          key: 'suggestsMaintenance',
          labelKey: 'factory.downtimeReasons.fields.suggestsMaintenance',
          hideable: true,
        },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.downtimeReasons.searchPlaceholder' },
      filter: { active: true, columns: ['category', 'isPlanned', 'isActive'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.downtimeReasons.emptyTitle',
          descriptionKey: 'factory.downtimeReasons.emptyHint',
          actions: [
            {
              labelKey: 'factory.downtimeReasons.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.downtimeReasonsCreate,
              run: () => inject(ModalRouteService).openParam('reason', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.downtimeReasons.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DowntimeReasonsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(DowntimeReasonsApi);
  private readonly store = injectDataTable<DowntimeReasonRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly categories = signal<string[]>([]);

  /** Deep-linkable create/edit modal: `?reason=new` or `?reason=<id>`. */
  protected readonly reasonRoute = injectModalHost().bind({
    param: 'reason',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        DowntimeReasonFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.categories.set(enums.categories ?? []));
  }

  protected toggleActive(row: DowntimeReasonRow): void {
    this.api
      .update(row._id, { isActive: !row.isActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.common.saved'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /**
   * Deleting is refused once the reason has been used, and the server says so.
   *
   * The confirm text names deactivation as the alternative, because that is what
   * somebody trying to delete a used reason actually wants — the row out of the
   * picker without its history disappearing from the Pareto.
   */
  protected remove(row: DowntimeReasonRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.downtimeReasons.deleteTitle',
        messageKey: 'factory.downtimeReasons.deleteMessage',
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
          message: this.transloco.translate('factory.downtimeReasons.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
