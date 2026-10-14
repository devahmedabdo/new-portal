import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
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
import { Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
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
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { MachinesApi } from '../data-access/manufacturing.api';
import {
  formatQuantity,
  MachineEnums,
  MachineRow,
  usableValue,
} from '../data-access/manufacturing.models';
import { MachineFormModal } from './machine-form-modal';
import { MoneyPipe } from '../../../shared/money.pipe';

/**
 * Machines (`/manufacturing/machines`) — the equipment on a line.
 *
 * ## `isActive` is retirement, not running/stopped
 *
 * There is deliberately no operating-state column and no start/stop button.
 * Whether a machine is running is a reading of the downtime records and the
 * stage runs, and a stored flag is wrong the first morning somebody forgets to
 * clear it. Phase 10 reads those records; nothing here writes a state.
 *
 * ## `hourlyRate` is a costing input with no consumer yet
 *
 * Phase 8 multiplies it by machine hours. It is collected here because that is
 * where the fact lives — asking for it retroactively means asking about machines
 * that have already run.
 */
@Component({
  selector: 'app-machines-page',
  templateUrl: './machines-page.html',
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
    Btn,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<MachineRow>({
      fetch: (query) => inject(MachinesApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'productionLine', labelKey: 'factory.productionLines.title' },
        { key: 'machineType', labelKey: 'factory.machines.fields.machineType' },
        { key: 'capacityPerHour', labelKey: 'factory.machines.fields.capacity', hideable: true },
        { key: 'hourlyRate', labelKey: 'factory.machines.fields.hourlyRate', hideable: true },
        { key: 'commissionedAt', labelKey: 'factory.machines.fields.commissioned', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.machines.searchPlaceholder' },
      filter: { active: true, columns: ['productionLineId', 'machineType', 'isActive'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.machines.emptyTitle',
          descriptionKey: 'factory.machines.emptyHint',
          actions: [
            {
              labelKey: 'factory.machines.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.machinesCreate,
              run: () => inject(ModalRouteService).openParam('machine', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.machines.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class MachinesPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;
  protected readonly quantity = formatQuantity;

  private readonly api = inject(MachinesApi);
  private readonly store = injectDataTable<MachineRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<MachineEnums>({ types: [] });

  protected readonly machineRoute = injectModalHost().bind({
    param: 'machine',
    open: (value: unknown) => {
      const ref = this.modalService.open(MachineFormModal, { data: { value } }, 'top');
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
      .subscribe((enums) => this.enums.set(enums));
  }

  /** Retiring a machine, which keeps every run it recorded readable. */
  protected toggleActive(row: MachineRow): void {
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

  protected remove(row: MachineRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.machines.deleteTitle',
        messageKey: 'factory.machines.deleteMessage',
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
          message: this.transloco.translate('factory.machines.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
