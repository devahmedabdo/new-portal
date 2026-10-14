import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, Icon,TooltipDirective } from '@space/ui';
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
    Icon,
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
  private readonly router = inject(Router);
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

  /**
   * Open the person rather than the form.
   *
   * The profile is where a document's scan is attached, the shift timeline is
   * read and a payslip is looked up — none of which the edit modal can hold.
   * Editing the record stays on the pencil.
   */
  protected openProfile(row: EmployeeRow): void {
    void this.router.navigate(['/hr/employees', row._id]);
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
        action: () =>
          this.api
            .reinstate(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('factory.employees.reinstated'),
          type: 'success',
        });
        this.store.revalidate();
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

  /**
   * Delete the record — for one created by mistake, not for somebody leaving.
   *
   * The server refuses this the moment anything references the person:
   * attendance, a payroll input, a shift period, a direct report, or a
   * department or section they head. In practice that means anyone who has ever
   * been rostered can only be terminated, which is why this sits last while
   * Terminate keeps the prominent slot.
   *
   * The action was missing entirely until now, which left `/hr/employees/deleted`
   * a restore queue nothing could put a row into.
   */
  protected remove(row: EmployeeRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.employees.deleteTitle',
        messageKey: 'factory.employees.deleteMessage',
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
          message: this.transloco.translate('factory.employees.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
