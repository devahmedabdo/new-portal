import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space-ui/modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space-ui/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space-ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { EmployeesApi, PositionsApi } from '../data-access/hr.api';
import { PositionRow, usableValue } from '../data-access/hr.models';
import { PositionFormModal } from './position-form-modal';

/**
 * Positions (`/hr/positions`) — the jobs the factory employs people to do.
 *
 * A position is WHAT someone does; a section is WHERE they do it. Keeping them
 * apart lets two people hold the same job in different sections without
 * duplicating the definition, which is why this replaced the free-text
 * `jobTitle` an employee used to carry.
 *
 * A position with no department is COMPANY-WIDE and holdable anywhere; the list
 * badges those, because it is the difference that decides who may hold the job.
 *
 * Note the list's `departmentId` filter is an exact match and therefore
 * excludes the company-wide ones — unlike `/positions/lookup`, which the
 * employee form uses precisely because it includes them.
 */
@Component({
  selector: 'app-positions-page',
  templateUrl: './positions-page.html',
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
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<PositionRow>({
      fetch: (query) => inject(PositionsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'department', labelKey: 'factory.hr.fields.department' },
        { key: 'description', labelKey: 'factory.common.fields.description', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.positions.searchPlaceholder' },
      filter: { active: true, columns: ['departmentId', 'isActive'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.positions.emptyTitle',
          descriptionKey: 'factory.positions.emptyHint',
          actions: [
            {
              labelKey: 'factory.positions.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.positionsCreate,
              run: () => inject(ModalRouteService).openParam('position', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.positions.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PositionsPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(PositionsApi);
  private readonly employees = inject(EmployeesApi);
  private readonly store = injectDataTable<PositionRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly positionRoute = injectModalHost().bind({
    param: 'position',
    open: (value: unknown) => {
      const ref = this.modalService.open(PositionFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * Retiring a job title must not erase who held it, which is what deactivating
   * does — the position drops out of the pickers while the employees holding it
   * stay readable.
   */
  protected toggleActive(row: PositionRow): void {
    const next = !row.isActive;
    this.api
      .setActive(row._id, next)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: next ? 'check-mark' : 'pause',
          message: this.transloco.translate(
            next ? 'factory.hr.activated' : 'factory.hr.deactivated',
          ),
          type: next ? 'success' : 'warning',
        });
        this.store.revalidate();
      });
  }

  /** A position anybody holds cannot be deleted — offer to show them. */
  protected remove(row: PositionRow): void {
    this.employees
      .byPosition(row._id, { limit: 1 })
      .pipe(
        map((page) =>
          page.pagination?.mode === 'full' ? page.pagination.total : page.items.length,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (held) => (held > 0 ? this.showEmployees(row) : this.confirmDelete(row)),
        error: () => this.confirmDelete(row),
      });
  }

  private showEmployees(row: PositionRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.positions.inUseTitle',
        messageKey: 'factory.positions.inUseMessage',
        color: 'warning',
        confirmKey: 'factory.hr.viewEmployees',
      })
      .then((ok) => {
        if (!ok) return;
        void this.router.navigate(['/hr/employees'], {
          queryParams: { 'f.positionId': row._id },
        });
      });
  }

  private confirmDelete(row: PositionRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.positions.deleteTitle',
        messageKey: 'factory.positions.deleteMessage',
        color: 'error',
      })
      .then((ok) => {
        if (!ok) return;
        this.api
          .remove(row._id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe(() => {
            this.toaster.show({
              icon: 'delete',
              message: this.transloco.translate('factory.positions.deleted'),
              type: 'error',
            });
            this.store.revalidate();
          });
      });
  }
}
