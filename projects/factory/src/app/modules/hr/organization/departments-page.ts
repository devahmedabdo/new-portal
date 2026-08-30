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
import { Btn, Option, Select, ToastService, TooltipDirective } from '@space-ui/ui';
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
import { DepartmentsApi, EmployeesApi } from '../data-access/hr.api';
import { DepartmentRow, usableValue } from '../data-access/hr.models';
import { DepartmentFormModal } from './department-form-modal';

/**
 * Departments (`/hr/departments`) — the factory's organisational units.
 *
 * FLAT: the API has no `parentId` and no tree endpoint, so this is a plain
 * table. The org chart is exactly two levels, and sections are the second.
 *
 * A department is NOT a permission scope. Putting somebody in one never
 * restricts who may see their record — it groups people for reporting and
 * payroll, and the manager named on it holds no authority over it in the
 * system.
 *
 * Deleting is refused while anyone is still in the department: their records
 * would point at a unit that no longer exists and every headcount report would
 * lose them. This page asks first so it can offer to show those people, and
 * points at deactivating as the softer alternative.
 */
@Component({
  selector: 'app-departments-page',
  templateUrl: './departments-page.html',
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
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<DepartmentRow>({
      fetch: (query) => inject(DepartmentsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'manager', labelKey: 'factory.hr.fields.manager' },
        { key: 'costCenter', labelKey: 'factory.departments.fields.costCenter', hideable: true },
        { key: 'description', labelKey: 'factory.common.fields.description', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // Matches `code`, `name.ar`, `name.en` and `description` server-side.
      search: { placeholder: 'factory.departments.searchPlaceholder' },
      filter: { active: true, columns: ['isActive', 'costCenter'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.departments.emptyTitle',
          descriptionKey: 'factory.departments.emptyHint',
          actions: [
            {
              labelKey: 'factory.departments.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.departmentsCreate,
              run: () => inject(ModalRouteService).openParam('department', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.departments.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DepartmentsPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(DepartmentsApi);
  private readonly employees = inject(EmployeesApi);
  private readonly store = injectDataTable<DepartmentRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?department=new` or `?department=<id>`. */
  protected readonly departmentRoute = injectModalHost().bind({
    param: 'department',
    open: (value: unknown) => {
      const ref = this.modalService.open(DepartmentFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected toggleActive(row: DepartmentRow): void {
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

  /**
   * Count the people in the department before offering to delete it. A
   * department with employees cannot be deleted at all, so the only useful next
   * step is showing them — `f.departmentId` is the employees list filter param.
   */
  protected remove(row: DepartmentRow): void {
    this.employees
      .byDepartment(row._id, { limit: 1 })
      .pipe(
        map((page) =>
          page.pagination?.mode === 'full' ? page.pagination.total : page.items.length,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (held) => (held > 0 ? this.showEmployees(row) : this.confirmDelete(row)),
        // The count is an optimisation, not a gate: if it fails, fall through
        // and let the server refusal be the answer.
        error: () => this.confirmDelete(row),
      });
  }

  private showEmployees(row: DepartmentRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.departments.inUseTitle',
        messageKey: 'factory.departments.inUseMessage',
        color: 'warning',
        confirmKey: 'factory.hr.viewEmployees',
      })
      .then((ok) => {
        if (!ok) return;
        void this.router.navigate(['/hr/employees'], {
          queryParams: { 'f.departmentId': row._id },
        });
      });
  }

  private confirmDelete(row: DepartmentRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.departments.deleteTitle',
        messageKey: 'factory.departments.deleteMessage',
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
              message: this.transloco.translate('factory.departments.deleted'),
              type: 'error',
            });
            this.store.revalidate();
          });
      });
  }
}
