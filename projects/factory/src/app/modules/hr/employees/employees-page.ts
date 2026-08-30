import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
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
import { EmployeesApi } from '../data-access/hr.api';
import { EmployeeEnums, EmployeeRow } from '../data-access/hr.models';
import { EmployeeFormModal } from './employee-form-modal';
import { LinkUserModal } from './link-user-modal';
import { TerminateModal } from './terminate-modal';

/**
 * Employees (`/hr/employees`) — the people the factory employs.
 *
 * This is the PAYROLL list, not the login list. Most of a mill's headcount has
 * a record here and no account at all.
 *
 * Terminated people STAY in this list — they have to, for payroll and
 * attendance history — so the status filter is how you get the current crew.
 *
 * Deletion is deliberately kept out of the way. An employee with attendance,
 * payroll or shift history cannot be deleted at all, and in practice anyone who
 * was ever given a shift can only ever be terminated. Delete is for a record
 * created by mistake, before anything references it; "Terminate" is the real
 * action and gets the prominent slot.
 */
@Component({
  selector: 'app-employees-page',
  templateUrl: './employees-page.html',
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
    DatePipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<EmployeeRow>({
      fetch: (query) => inject(EmployeesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'department', labelKey: 'factory.hr.fields.department' },
        { key: 'section', labelKey: 'factory.hr.fields.section', hideable: true },
        { key: 'position', labelKey: 'factory.hr.fields.position' },
        { key: 'shift', labelKey: 'factory.hr.fields.shift', hideable: true },
        { key: 'hireDate', labelKey: 'factory.employees.fields.hireDate', hideable: true },
        { key: 'employmentStatus', labelKey: 'factory.employees.fields.employmentStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // Matches `code`, `name`, `nationalId`, `phone` and `email` server-side.
      search: { placeholder: 'factory.employees.searchPlaceholder' },
      filter: {
        active: true,
        columns: [
          'departmentId',
          'sectionId',
          'positionId',
          'employmentStatus',
          'employmentType',
        ],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.employees.emptyTitle',
          descriptionKey: 'factory.employees.emptyHint',
          actions: [
            {
              labelKey: 'factory.employees.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.employeesCreate,
              run: () => inject(ModalRouteService).openParam('employee', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.employees.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class EmployeesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(EmployeesApi);
  private readonly store = injectDataTable<EmployeeRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<EmployeeEnums>({
    genders: [],
    employmentTypes: [],
    employmentStatuses: [],
    salaryTypes: [],
  });

  /** Deep-linkable create/edit modal: `?employee=new` or `?employee=<id>`. */
  protected readonly employeeRoute = injectModalHost().bind({
    param: 'employee',
    open: (value: unknown) => {
      const ref = this.modalService.open(EmployeeFormModal, { data: { value } }, 'top');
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

  /** The colour of an employment state, which is not the soft-delete status. */
  protected statusColor(status: string): 'success' | 'primary' | 'warning' | 'neutral' {
    if (status === 'active') return 'success';
    if (status === 'on_leave') return 'primary';
    if (status === 'suspended') return 'warning';
    return 'neutral';
  }

  protected terminate(row: EmployeeRow): void {
    const ref = this.modalService.open(
      TerminateModal,
      { data: { employeeId: row._id, name: row.name } },
      'center',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (done) this.store.revalidate();
    });
  }

  /**
   * Bring a returning employee back. Clears the termination date and reason
   * too — a record saying "active" while still carrying a leaving date is one
   * that two reports will disagree about.
   */
  protected reinstate(row: EmployeeRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.employees.reinstateTitle',
        messageKey: 'factory.employees.reinstateMessage',
        color: 'success',
        confirmKey: 'factory.employees.reinstate',
      })
      .then((ok) => {
        if (!ok) return;
        this.api
          .reinstate(row._id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe(() => {
            this.toaster.show({
              icon: 'reload',
              message: this.transloco.translate('factory.employees.reinstated'),
              type: 'success',
            });
            this.store.revalidate();
          });
      });
  }

  protected linkUser(row: EmployeeRow): void {
    const ref = this.modalService.open(
      LinkUserModal,
      { data: { employeeId: row._id, name: row.name, userId: row.userId ?? null } },
      'center',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (done) this.store.revalidate();
    });
  }
}
