import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';
import {
  Alert,
  Badge,
  BreadcrumbProvider,
  Btn,
  Card,
  Loading,
  Tab,
  TabContent,
  Tabs,
  ToastService,
  TooltipDirective,
} from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { EmployeesApi } from '../data-access/hr.api';
import { EmployeeRow } from '../data-access/hr.models';
import { EmployeeFormModal } from './employee-form-modal';
import { LinkUserModal } from './link-user-modal';
import { TerminateModal } from './terminate-modal';
import { EmployeeAttendanceTab } from './tabs/employee-attendance-tab';
import { EmployeeDocumentsTab } from './tabs/employee-documents-tab';
import { EmployeeLeaveTab } from './tabs/employee-leave-tab';
import { EmployeeOverviewTab } from './tabs/employee-overview-tab';
import { EmployeePayrollTab } from './tabs/employee-payroll-tab';
import { EmployeeShiftsTab } from './tabs/employee-shifts-tab';

/**
 * One employee, whole (`/hr/employees/:id`).
 *
 * The list answers "who works here"; this answers every question about one
 * person, which is the shape HR actually works in — a clerk holding a passport
 * scan, or a supervisor asked why a shift was scored late, arrives knowing the
 * NAME and nothing else.
 *
 * Five endpoints exist for exactly this view and had no screen at all before it:
 * `employee-documents/employee/:id`, `shift-assignments/employee/:id`,
 * `leave-balances/employee/:id/:year`, `employee-payrolls/employee/:id`, and
 * attendance filtered by employee. Each is a tab, each loads its own data, and
 * each is absent when the viewer lacks the code its endpoint is guarded on — a
 * supervisor sees attendance and no salary, which is the point of having three
 * catalogues.
 *
 * TABS ARE LAZY. `render_if_active` plus an `<ng-template tabContent>` per tab
 * means a tab's component is not constructed until it is opened, so landing here
 * costs one request rather than six. `?tab_url=` keeps the open tab linkable.
 *
 * The shell owns the employee record and the three lifecycle actions; the tabs
 * own their own data. Editing goes through the SAME modal the list uses, so
 * there is one employee form in the app rather than two that drift.
 */
@Component({
  selector: 'app-employee-profile-page',
  templateUrl: './employee-profile-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    LocalizedPipe,
    Card,
    Btn,
    Badge,
    Alert,
    Loading,
    Tabs,
    Tab,
    TabContent,
    EmployeeOverviewTab,
    EmployeeDocumentsTab,
    EmployeeShiftsTab,
    EmployeeAttendanceTab,
    EmployeeLeaveTab,
    EmployeePayrollTab,
    TooltipDirective,
  ],
  providers: [...provideModal()],
})
export class EmployeeProfilePage {
  protected readonly PERM = PERM;

  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(EmployeesApi);
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly breadcrumb = inject(BreadcrumbProvider);
  private readonly permissions = inject(PermissionsService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly employeeId = this.route.snapshot.paramMap.get('id') ?? '';

  protected readonly employee = signal<EmployeeRow | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  /**
   * The line manager, fetched separately.
   *
   * `ErpEmployeeRepository` populates department, section, position and shift —
   * not `managerId`, because the employee list has no column for it. A profile
   * does, so it is read on its own rather than left as a bare id nobody can
   * recognise. It fails quietly: a manager who cannot be read is not a reason
   * for the page to fail.
   */
  protected readonly manager = signal<EmployeeRow | null>(null);

  /**
   * Which tabs this viewer may see.
   *
   * A `computed`, and that is the whole point: `PermissionsStore` holds a
   * SIGNAL that is filled from storage during bootstrap, so the same checks
   * written as plain fields ran against an empty map — every tab but Overview
   * was hidden, permanently, because a plain boolean never re-reads. This is
   * why `*appHasPerm` works everywhere else: it does its check inside an
   * `effect`.
   *
   * The server re-checks every call — these only decide whether to offer a tab
   * whose every request would 403.
   */
  protected readonly can = computed(() => ({
    documents: this.permissions.has(PERM.employeeDocumentsView),
    shifts: this.permissions.has(PERM.shiftAssignmentsView),
    attendance: this.permissions.has(PERM.attendanceView),
    leave: this.permissions.has(PERM.leaveBalancesView),
    payroll: this.permissions.has(PERM.employeePayrollsView),
  }));

  protected readonly statusColor = computed<
    'success' | 'primary' | 'warning' | 'neutral'
  >(() => {
    const status = this.employee()?.employmentStatus;
    if (status === 'active') return 'success';
    if (status === 'on_leave') return 'primary';
    if (status === 'suspended') return 'warning';
    return 'neutral';
  });

  /** The one line that says where this person sits: department · section · job. */
  protected readonly placement = computed(() => {
    const employee = this.employee();
    if (!employee) return [];
    return [
      employee.department?.name,
      employee.section?.name,
      employee.position?.name,
    ].filter((name): name is NonNullable<typeof name> => Boolean(name));
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    if (!this.employeeId) {
      this.loading.set(false);
      this.loadFailed.set(true);
      return;
    }

    this.loading.set(true);
    this.api
      .get(this.employeeId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.employee.set(row);
          this.loading.set(false);
          this.loadFailed.set(false);
          // Appends the person's name to the trail the shell renders, so the
          // crumb reads "Human Resources › Employees › ياسر صابر".
          this.breadcrumb.dynamicLabel.set(row.name || row.code);
          this.loadManager(row);
        },
        error: () => {
          this.loading.set(false);
          // Only a total failure blanks the page; a refresh that fails leaves
          // the last good record up, and the interceptor has already reported it.
          this.loadFailed.set(this.employee() === null);
        },
      });
  }

  private loadManager(employee: EmployeeRow): void {
    if (!employee.managerId) {
      this.manager.set(null);
      return;
    }
    this.api
      .get(employee.managerId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => this.manager.set(row),
        error: () => this.manager.set(null),
      });
  }

  protected edit(): void {
    const ref = this.modalService.open(
      EmployeeFormModal,
      { data: { value: this.employeeId } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (saved) this.load();
    });
  }

  protected terminate(): void {
    const employee = this.employee();
    if (!employee) return;

    const ref = this.modalService.open(
      TerminateModal,
      { data: { employeeId: employee._id, name: employee.name } },
      'center',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (done) this.load();
    });
  }

  /** Clears the termination date and reason too — see the list page. */
  protected reinstate(): void {
    void this.confirm
      .ask({
        titleKey: 'factory.employees.reinstateTitle',
        messageKey: 'factory.employees.reinstateMessage',
        color: 'success',
        confirmKey: 'factory.employees.reinstate',
        action: () =>
          this.api
            .reinstate(this.employeeId)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('factory.employees.reinstated'),
          type: 'success',
        });
        this.load();
      });
  }

  protected linkUser(): void {
    const employee = this.employee();
    if (!employee) return;

    const ref = this.modalService.open(
      LinkUserModal,
      {
        data: {
          employeeId: employee._id,
          name: employee.name,
          userId: employee.userId ?? null,
        },
      },
      'center',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (done) this.load();
    });
  }
}
