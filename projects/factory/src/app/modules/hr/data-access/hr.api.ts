import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { HttpResponse } from '@angular/common/http';
import { ListQuery, Paginated } from '@space/core-http';

import { ApiService } from '../../../core/services/api.service';
import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import {
  AttendanceDevicePayload,
  AttendanceDeviceRow,
  AttendanceDeviceUpdate,
  AttendanceDeviceWithKey,
  AttendanceDeviceProbe,
  AttendancePullResult,
  AttendanceEnums,
  AttendancePayload,
  AttendanceRow,
  AttendanceSummary,
  AttendanceUpdate,
  DaySheetRecord,
  DaySheetResult,
  DepartmentPayload,
  DepartmentRow,
  EmployeeEnums,
  EmployeeLookup,
  EmployeePayload,
  EmployeeRow,
  ImportPunch,
  ImportResult,
  LeaveBalancePayload,
  LeaveBalanceRow,
  LeaveBalanceUpdate,
  LeaveRequestPayload,
  LeaveRequestRow,
  LeaveRequestUpdate,
  LeaveTypeLookup,
  LeaveTypePayload,
  LeaveTypeRow,
  OpenYearResult,
  OrgLookup,
  OvertimePayload,
  OvertimeRow,
  OvertimeUpdate,
  AdvancePayload,
  AdvanceRow,
  DeductionPayload,
  DeductionRow,
  EmployeeDocumentEnums,
  EmployeeDocumentPayload,
  EmployeeDocumentRow,
  EmployeePayrollRow,
  ExpiringDocuments,
  HeadcountReport,
  HrDashboard,
  LeaveLiabilityReport,
  PayrollByDepartmentReport,
  PayrollInputPayload,
  PayrollInputRow,
  PayrollInputSummary,
  PayrollInputTypeInfo,
  PayrollPeriodEnums,
  PayrollPeriodPayload,
  PayrollPeriodRow,
  PositionPayload,
  PositionRow,
  PunchPayload,
  SectionPayload,
  SectionRow,
  ShiftAssignmentPayload,
  ShiftAssignmentRow,
  ShiftAssignmentUpdate,
  ShiftLookup,
  ShiftPayload,
  ShiftRow,
  TerminatePayload,
} from './hr.models';

/**
 * Activate / deactivate, which the three organisation modules all expose.
 *
 * Deactivating drops a record out of `/lookup` while everything already
 * pointing at it stays readable — retiring a job title must not erase who held
 * it. That is a different act from soft-delete, which hides the record
 * entirely, and different again from deleting, which these modules refuse while
 * anyone is still attached.
 */
abstract class ActivatableResource<TRow, TPayload> extends ErpResource<TRow, TPayload> {
  setActive(id: ObjectId, isActive: boolean): Observable<TRow> {
    const action = isActive ? 'activate' : 'deactivate';
    return this.api.patch<TRow>(`${this.path}/${id}/${action}`, {});
  }
}

/** `apps/erp/src/modules/hr/organization/departments`. */
@Injectable({ providedIn: 'root' })
export class DepartmentsApi extends ActivatableResource<DepartmentRow, DepartmentPayload> {
  static readonly PATH = 'departments';
  readonly path = DepartmentsApi.PATH;
}

/** `apps/erp/src/modules/hr/organization/sections`. */
@Injectable({ providedIn: 'root' })
export class SectionsApi extends ActivatableResource<SectionRow, SectionPayload> {
  static readonly PATH = 'sections';
  readonly path = SectionsApi.PATH;

  /**
   * Sections belonging to one department.
   *
   * ALWAYS pass a department on an employee form: a person may only hold a
   * section inside their own department, so the unfiltered list offers choices
   * that come back as a 422. The filter is applied inside the query rather than
   * to the result, so the 50-row cap does not skew it.
   */
  lookupFor(departmentId: ObjectId, search?: string): Observable<OrgLookup[]> {
    return this.api.lookup<OrgLookup>(`${this.path}/lookup`, search, { departmentId });
  }
}

/** `apps/erp/src/modules/hr/organization/positions`. */
@Injectable({ providedIn: 'root' })
export class PositionsApi extends ActivatableResource<PositionRow, PositionPayload> {
  static readonly PATH = 'positions';
  readonly path = PositionsApi.PATH;

  /**
   * The jobs an employee in one department may actually hold: that department's
   * own positions PLUS every company-wide one.
   *
   * That is the difference from the list endpoint's `departmentId` filter,
   * which is an exact match and therefore excludes the company-wide jobs — and
   * it is the reason the employee form uses this endpoint rather than the list.
   */
  lookupFor(departmentId: ObjectId, search?: string): Observable<OrgLookup[]> {
    return this.api.lookup<OrgLookup>(`${this.path}/lookup`, search, { departmentId });
  }
}

/**
 * `apps/erp/src/modules/hr/shifts`.
 *
 * Deactivating is the intended way to retire a pattern, and it is not the same
 * as deleting: a deactivated shift drops out of `/lookup` but STILL SCORES
 * attendance for anyone already on it — otherwise retiring a pattern would
 * silently zero their hours. Deleting is refused outright while an employee, a
 * timeline period or any attendance row still references it.
 */
@Injectable({ providedIn: 'root' })
export class ShiftsApi extends ActivatableResource<ShiftRow, ShiftPayload> {
  static readonly PATH = 'shifts';
  readonly path = ShiftsApi.PATH;

  /**
   * Active shifts, carrying their times.
   *
   * Typed over `ShiftLookup` rather than the base `LookupItem` because the row
   * brings `startTime` / `endTime` along, which is what lets a picker render
   * "Night · 23:00–07:00" without a second call per option.
   */
  override lookup(search?: string): Observable<ShiftLookup[]> {
    return this.api.lookup<ShiftLookup>(`${this.path}/lookup`, search);
  }
}

/**
 * `apps/erp/src/modules/hr/shift-assignments`.
 *
 * There is no `/lookup` here — a dated period is not something anything picks
 * from — so the inherited one is never called.
 *
 * The write surface is deliberately narrow: `employeeId` cannot be changed on
 * an existing period, so `update()` is typed to refuse it at compile time
 * rather than letting the server reject it.
 */
@Injectable({ providedIn: 'root' })
export class ShiftAssignmentsApi extends ErpResource<
  ShiftAssignmentRow,
  ShiftAssignmentPayload
> {
  static readonly PATH = 'shift-assignments';
  readonly path = ShiftAssignmentsApi.PATH;

  /**
   * The whole timeline for one person, newest period first.
   *
   * A FLAT ARRAY, not a page — a timeline is read whole or not at all, and the
   * server returns it unpaginated.
   */
  timeline(employeeId: ObjectId): Observable<ShiftAssignmentRow[]> {
    return this.api.get<ShiftAssignmentRow[]>(`${this.path}/employee/${employeeId}`);
  }

  /**
   * Narrowed from the base: sending `employeeId` would be rejected, and moving
   * a period to another person is two decisions rather than an edit.
   */
  override update(
    id: ObjectId,
    payload: Partial<ShiftAssignmentUpdate>,
  ): Observable<ShiftAssignmentRow> {
    return this.api.patch<ShiftAssignmentRow>(`${this.path}/${id}`, payload);
  }

  /** One person's periods as a PAGE — the list screen filtered, not the timeline. */
  byEmployee(employeeId: ObjectId, query?: ListQuery): Observable<Paginated<ShiftAssignmentRow>> {
    return this.list({ ...query, columns: { ...query?.columns, employeeId } });
  }
}

/**
 * `apps/erp/src/modules/hr/attendance` — the module payroll reads.
 *
 * The write surface here is the single-row one. The clerk-facing paths — the
 * day sheet, the live check-in/check-out and the punch import — are separate
 * endpoints with their own result shapes, because none of them is
 * all-or-nothing: a sheet of eighty rows must not lose seventy-nine because one
 * person had no shift assigned.
 */
@Injectable({ providedIn: 'root' })
export class AttendanceApi extends ErpResource<AttendanceRow, AttendancePayload> {
  static readonly PATH = 'attendance';
  readonly path = AttendanceApi.PATH;

  /** Statuses, sources, and any registered capture drivers. */
  enums(): Observable<AttendanceEnums> {
    return this.api.get<AttendanceEnums>(`${this.path}/enums`);
  }

  /**
   * Narrowed from the base: `employeeId` and `date` are the record's identity
   * and the unique index is built on them, so neither can be patched.
   */
  override update(id: ObjectId, payload: Partial<AttendanceUpdate>): Observable<AttendanceRow> {
    return this.api.patch<AttendanceRow>(`${this.path}/${id}`, payload);
  }

  /**
   * Per-employee totals over an inclusive range — the attendance half of a
   * payroll run.
   *
   * `from` and `to` are REQUIRED. An employee with no records in the range does
   * not appear at all: the rows come from the attendance that exists, not from
   * the headcount.
   */
  summary(
    from: string,
    to: string,
    scope?: { employeeId?: ObjectId; departmentId?: ObjectId },
  ): Observable<AttendanceSummary> {
    const params = new URLSearchParams({ from, to });
    // `employeeId` wins if both are sent — the server's rule, mirrored here so
    // the request says exactly one thing.
    if (scope?.employeeId) params.set('employeeId', scope.employeeId);
    else if (scope?.departmentId) params.set('departmentId', scope.departmentId);
    return this.api.get<AttendanceSummary>(`${this.path}/summary?${params.toString()}`);
  }

  /**
   * The day sheet: one date, the whole crew, one submission.
   *
   * The date is sent ONCE rather than per row — that is what makes it a day
   * sheet and not a batch of unrelated records, and it is why no row can land
   * on the wrong day.
   *
   * Resolves even when rows failed: the result reports each line's outcome, and
   * only a malformed request (or one person listed twice) throws.
   */
  recordDay(date: string, records: DaySheetRecord[]): Observable<DaySheetResult> {
    return this.api.post<DaySheetResult>(`${this.path}/day`, { date, records });
  }

  /** Opens the day. Punching in twice is refused rather than overwriting: moving
   * an arrival time silently rewrites the lateness. */
  checkIn(payload: PunchPayload): Observable<AttendanceRow> {
    return this.api.post<AttendanceRow>(`${this.path}/check-in`, payload);
  }

  /**
   * Closes the open day.
   *
   * The server FINDS the open row rather than re-deriving the day, and only
   * looks back two days — far enough for a night shift that started yesterday,
   * not so far that a punch silently closes a shift somebody forgot to end last
   * week.
   */
  checkOut(payload: PunchPayload): Observable<AttendanceRow> {
    return this.api.post<AttendanceRow>(`${this.path}/check-out`, payload);
  }

  /**
   * A batch of raw punches — a spreadsheet, or one day a terminal.
   *
   * Punches are SORTED BY TIME server-side before processing, so a batch that
   * arrives out of order still pairs correctly. Re-importing an overlapping
   * window is safe: an already-ingested punch comes back `skipped`, not
   * `failed`.
   */
  importPunches(punches: ImportPunch[], source: 'import' | 'device' = 'import'): Observable<ImportResult> {
    return this.api.post<ImportResult>(`${this.path}/import`, { source, punches });
  }

  /** One person's days — the list endpoint filtered, for an employee view. */
  byEmployee(employeeId: ObjectId, query?: ListQuery): Observable<Paginated<AttendanceRow>> {
    return this.list({ ...query, columns: { ...query?.columns, employeeId } });
  }
}

/**
 * `apps/erp/src/modules/hr/leaves/leave-types`.
 *
 * Deactivating is how a type is retired: it drops out of `/lookup` and cannot
 * be used on a new request, while every past request and balance naming it stays
 * readable. Deleting is refused outright while any balance or request references
 * it — those rows would be left naming a kind of leave that no longer exists.
 */
@Injectable({ providedIn: 'root' })
export class LeaveTypesApi extends ActivatableResource<LeaveTypeRow, LeaveTypePayload> {
  static readonly PATH = 'leave-types';
  readonly path = LeaveTypesApi.PATH;

  /** Active types, carrying the flags a request form needs to warn in advance. */
  override lookup(search?: string): Observable<LeaveTypeLookup[]> {
    return this.api.lookup<LeaveTypeLookup>(`${this.path}/lookup`, search);
  }
}

/**
 * `apps/erp/src/modules/hr/leaves/leave-balances`.
 *
 * `update()` is narrowed to entitlement and notes: the other counters are a
 * cache of an aggregation over the requests, and a hand-edited `usedDays` would
 * be a number that disagrees with what it summarises.
 */
@Injectable({ providedIn: 'root' })
export class LeaveBalancesApi extends ErpResource<LeaveBalanceRow, LeaveBalancePayload> {
  static readonly PATH = 'leave-balances';
  readonly path = LeaveBalancesApi.PATH;

  override update(id: ObjectId, payload: LeaveBalanceUpdate): Observable<LeaveBalanceRow> {
    return this.api.patch<LeaveBalanceRow>(`${this.path}/${id}`, payload);
  }

  /**
   * Open a year for one employee — one balance per BALANCE-TRACKING type, each
   * seeded from that type's `defaultDays`.
   *
   * IDEMPOTENT: a type that already has a row for the year is left exactly as it
   * is, entitlement included. That is what makes re-running it the way to
   * backfill after adding a leave type mid-year.
   */
  openYear(employeeId: ObjectId, year: number): Observable<OpenYearResult> {
    return this.api.post<OpenYearResult>(`${this.path}/open-year`, { employeeId, year });
  }

  /** The leave card — every balance one employee holds in one year. */
  card(employeeId: ObjectId, year: number): Observable<LeaveBalanceRow[]> {
    return this.api.get<LeaveBalanceRow[]>(`${this.path}/employee/${employeeId}/${year}`);
  }

  /**
   * Rebuild `usedDays` and `pendingDays` from the requests.
   *
   * The counters are a cache, and this installation runs without MongoDB
   * transactions — so an approval that fails half-way can leave the cache
   * disagreeing with the requests it summarises. This repairs the difference
   * deterministically and does nothing when everything already agrees, which is
   * why it is safe to offer as a plain refresh.
   */
  recalculate(id: ObjectId): Observable<LeaveBalanceRow> {
    return this.api.patch<LeaveBalanceRow>(`${this.path}/${id}/recalculate`, {});
  }
}

/**
 * `apps/erp/src/modules/hr/leaves/leave-requests`.
 *
 * Deciding is a separate permission from editing — see `PERM.leaveRequestsApprove`.
 */
@Injectable({ providedIn: 'root' })
export class LeaveRequestsApi extends ErpResource<LeaveRequestRow, LeaveRequestPayload> {
  static readonly PATH = 'leave-requests';
  readonly path = LeaveRequestsApi.PATH;

  /**
   * Editable ONLY while pending — a decided request returns 422. Editing an
   * approved request's dates would silently move days already charged to a
   * balance and written onto the attendance sheet.
   */
  override update(id: ObjectId, payload: Partial<LeaveRequestUpdate>): Observable<LeaveRequestRow> {
    return this.api.patch<LeaveRequestRow>(`${this.path}/${id}`, payload);
  }

  /** The approval queue — every pending request, paginated. */
  pending(query?: ListQuery): Observable<Paginated<LeaveRequestRow>> {
    return this.api.list<LeaveRequestRow>(`${this.path}/pending`, query);
  }

  /**
   * Grant it. Beyond the status this moves the days from pending to used on the
   * balance AND marks each working day on the attendance sheet as `on_leave` —
   * so the attendance range on screen is stale afterwards.
   *
   * A day that already has an attendance record is left alone: a clerk may have
   * marked it deliberately.
   */
  approve(id: ObjectId): Observable<LeaveRequestRow> {
    return this.api.post<LeaveRequestRow>(`${this.path}/${id}/approve`, {});
  }

  /** Refuse it and release the pending days. Only a pending request. */
  reject(id: ObjectId, rejectionReason?: string): Observable<LeaveRequestRow> {
    return this.api.post<LeaveRequestRow>(`${this.path}/${id}/reject`, { rejectionReason });
  }

  /**
   * Withdraw it — works on a pending OR approved request, because plans change
   * and a cancellation has to be able to give the days back.
   *
   * The attendance days an approved request wrote are NOT removed: by then the
   * sheet may have been corrected by hand, and silently undoing that is worse
   * than leaving a day to fix.
   */
  cancel(id: ObjectId): Observable<LeaveRequestRow> {
    return this.api.post<LeaveRequestRow>(`${this.path}/${id}/cancel`, {});
  }
}

/**
 * `apps/erp/src/modules/hr/overtime`.
 *
 * The same decide-or-withdraw shape as leave requests, with one difference that
 * matters: approving BOOKS MONEY. It freezes the hourly rate and amount and
 * writes a payroll input line, so the two cancel paths are not symmetric —
 * cancelling does not reverse the line.
 */
@Injectable({ providedIn: 'root' })
export class OvertimeApi extends ErpResource<OvertimeRow, OvertimePayload> {
  static readonly PATH = 'overtime-requests';
  readonly path = OvertimeApi.PATH;

  /** Editable only while pending — a decided claim's money may already be booked. */
  override update(id: ObjectId, payload: Partial<OvertimeUpdate>): Observable<OvertimeRow> {
    return this.api.patch<OvertimeRow>(`${this.path}/${id}`, payload);
  }

  /** The approval queue. */
  pending(query?: ListQuery): Observable<Paginated<OvertimeRow>> {
    return this.api.list<OvertimeRow>(`${this.path}/pending`, query);
  }

  /**
   * Grant it. This freezes `hourlyRate` and `amount` and, when there is an
   * amount, books a payroll input line of type `overtime` for that month — so
   * overtime reaches the period summary through the one path every other
   * adjustment uses.
   *
   * If the line cannot be written the APPROVAL STILL STANDS and the failure is
   * logged: the decision is the valuable half, and the line can be entered by
   * hand.
   */
  approve(id: ObjectId): Observable<OvertimeRow> {
    return this.api.post<OvertimeRow>(`${this.path}/${id}/approve`, {});
  }

  reject(id: ObjectId, rejectionReason?: string): Observable<OvertimeRow> {
    return this.api.post<OvertimeRow>(`${this.path}/${id}/reject`, { rejectionReason });
  }

  /**
   * Withdraw it — pending or approved.
   *
   * THE PAYROLL LINE IS NOT REVERSED. The period may already be closed, and
   * silently removing a line from a month somebody has reconciled is worse than
   * leaving it to be corrected deliberately; the line stays reachable through
   * `payrollInputId`.
   */
  cancel(id: ObjectId): Observable<OvertimeRow> {
    return this.api.post<OvertimeRow>(`${this.path}/${id}/cancel`, {});
  }
}

/**
 * `apps/erp/src/modules/hr/payroll-inputs`.
 *
 * The capture layer the payroll run reads: what has to be added to or taken off
 * someone's pay for a month.
 */
@Injectable({ providedIn: 'root' })
export class PayrollInputsApi extends ErpResource<PayrollInputRow, PayrollInputPayload> {
  static readonly PATH = 'payroll-inputs';
  readonly path = PayrollInputsApi.PATH;

  /** The `type → direction` mapping, so the form never hardcodes the sign. */
  types(): Observable<PayrollInputTypeInfo[]> {
    return this.api.get<PayrollInputTypeInfo[]>(`${this.path}/types`);
  }

  /**
   * The money half of a payroll run — pair it with the attendance summary for
   * the hours half. `period` is required; `employeeId` wins over `departmentId`.
   */
  summary(
    period: string,
    scope?: { employeeId?: ObjectId; departmentId?: ObjectId },
  ): Observable<PayrollInputSummary> {
    const params = new URLSearchParams({ period });
    if (scope?.employeeId) params.set('employeeId', scope.employeeId);
    else if (scope?.departmentId) params.set('departmentId', scope.departmentId);
    return this.api.get<PayrollInputSummary>(`${this.path}/summary?${params.toString()}`);
  }
}

/**
 * `apps/erp/src/modules/hr/payroll/payroll-periods` — a payroll run.
 *
 * Four verbs, four permissions: computing the payroll, signing it off and
 * releasing the money are separate acts of authority.
 *
 * ONE RUN PER MONTH, enforced by a unique index — that is what lets a re-run
 * replace its lines instead of a second period double-charging every advance
 * instalment.
 */
@Injectable({ providedIn: 'root' })
export class PayrollPeriodsApi extends ErpResource<PayrollPeriodRow, PayrollPeriodPayload> {
  static readonly PATH = 'payroll-periods';
  readonly path = PayrollPeriodsApi.PATH;

  enums(): Observable<PayrollPeriodEnums> {
    return this.api.get<PayrollPeriodEnums>(`${this.path}/enums`);
  }

  /**
   * Compute a payslip for everyone employed during the period.
   *
   * RE-RUNNABLE while draft or processing: the lines are replaced wholesale, not
   * merged — a re-run is a fresh answer, not a diff. Nothing is committed until
   * approval, which is exactly why re-processing cannot eat an advance twice.
   */
  process(id: ObjectId): Observable<PayrollPeriodRow> {
    return this.api.post<PayrollPeriodRow>(`${this.path}/${id}/process`, {});
  }

  /**
   * Sign it off. Freezes the lines and — the important part — the advance
   * instalments they charged NOW COUNT AS RECOVERED.
   *
   * Each advance's remainder is then recomputed from the committed payslips
   * rather than decremented, so approving twice or crashing half-way cannot
   * corrupt it.
   */
  approve(id: ObjectId): Observable<PayrollPeriodRow> {
    return this.api.post<PayrollPeriodRow>(`${this.path}/${id}/approve`, {});
  }

  /** Release the money. Terminal, and it harmlessly re-runs the advance refresh. */
  pay(id: ObjectId): Observable<PayrollPeriodRow> {
    return this.api.post<PayrollPeriodRow>(`${this.path}/${id}/pay`, {});
  }

  /** Abandon a draft or processing run and clear its provisional lines. */
  cancel(id: ObjectId): Observable<PayrollPeriodRow> {
    return this.api.post<PayrollPeriodRow>(`${this.path}/${id}/cancel`, {});
  }

  /** Every payslip in the run, unpaginated and sorted by employee code. */
  lines(id: ObjectId): Observable<EmployeePayrollRow[]> {
    return this.api.get<EmployeePayrollRow[]>(`${this.path}/${id}/lines`);
  }
}

/**
 * `apps/erp/src/modules/hr/payroll/employee-payrolls` — payslips.
 *
 * READ-ONLY: no create, update or delete exists, because these rows are produced
 * by the run and replaced wholesale by a re-run. The base resource's write
 * methods are inherited but the server has no route for them; nothing here calls
 * them.
 */
@Injectable({ providedIn: 'root' })
export class EmployeePayrollsApi extends ErpResource<EmployeePayrollRow> {
  static readonly PATH = 'employee-payrolls';
  readonly path = EmployeePayrollsApi.PATH;

  /** One employee's payslip history, newest period first. */
  forEmployee(employeeId: ObjectId): Observable<EmployeePayrollRow[]> {
    return this.api.get<EmployeePayrollRow[]>(`${this.path}/employee/${employeeId}`);
  }
}

/**
 * `apps/erp/src/modules/hr/payroll/advances`.
 *
 * Note what `recalculate` is for: the remainder is rebuilt from the committed
 * payslips rather than decremented, because this installation runs without
 * MongoDB transactions and a decrement applied twice is silently wrong forever.
 * It never revives a cancelled or suspended advance — that would restart
 * something somebody deliberately stopped.
 */
@Injectable({ providedIn: 'root' })
export class AdvancesApi extends ErpResource<AdvanceRow, AdvancePayload> {
  static readonly PATH = 'salary-advances';
  readonly path = AdvancesApi.PATH;

  /** Pause recovery — for someone whose payslip the instalment would sink. */
  suspend(id: ObjectId): Observable<AdvanceRow> {
    return this.api.patch<AdvanceRow>(`${this.path}/${id}/suspend`, {});
  }

  /** Resume, settling the advance outright if nothing is left. */
  resume(id: ObjectId): Observable<AdvanceRow> {
    return this.api.patch<AdvanceRow>(`${this.path}/${id}/resume`, {});
  }

  /** Write it off: nothing further is recovered, and what was taken stays taken. */
  cancel(id: ObjectId): Observable<AdvanceRow> {
    return this.api.patch<AdvanceRow>(`${this.path}/${id}/cancel`, {});
  }

  recalculate(id: ObjectId): Observable<AdvanceRow> {
    return this.api.patch<AdvanceRow>(`${this.path}/${id}/recalculate`, {});
  }
}

/**
 * `apps/erp/src/modules/hr/payroll/deductions` — standing deductions.
 *
 * Editing affects FUTURE runs only; payslips already committed keep the figure
 * they were computed with.
 */
@Injectable({ providedIn: 'root' })
export class DeductionsApi extends ErpResource<DeductionRow, DeductionPayload> {
  static readonly PATH = 'deductions';
  readonly path = DeductionsApi.PATH;

  /** Skipped by every run until resumed. */
  suspend(id: ObjectId): Observable<DeductionRow> {
    return this.api.patch<DeductionRow>(`${this.path}/${id}/suspend`, {});
  }

  resume(id: ObjectId): Observable<DeductionRow> {
    return this.api.patch<DeductionRow>(`${this.path}/${id}/resume`, {});
  }

  /** Stop it. Periods already run keep what they took. */
  cancel(id: ObjectId): Observable<DeductionRow> {
    return this.api.patch<DeductionRow>(`${this.path}/${id}/cancel`, {});
  }
}

/**
 * `apps/erp/src/modules/hr/documents`.
 *
 * TWO STEPS: the record, then the file. A document is a real thing before
 * anybody scans it, and the number and expiry date are what the reports run on —
 * refusing to record them until someone finds a scanner would push the dates
 * into a spreadsheet.
 */
@Injectable({ providedIn: 'root' })
export class EmployeeDocumentsApi extends ErpResource<
  EmployeeDocumentRow,
  EmployeeDocumentPayload
> {
  static readonly PATH = 'employee-documents';
  readonly path = EmployeeDocumentsApi.PATH;

  /** Document types, expiry states, and which storage driver is live. */
  enums(): Observable<EmployeeDocumentEnums> {
    return this.api.get<EmployeeDocumentEnums>(`${this.path}/enums`);
  }

  /**
   * The list HR actually works from — expired and expiring-soon together, most
   * urgent first. Documents with no expiry date never appear.
   */
  expiring(options?: {
    windowDays?: number;
    state?: 'expired' | 'expiring_soon';
    employeeId?: ObjectId;
  }): Observable<ExpiringDocuments> {
    const params = new URLSearchParams();
    if (options?.windowDays) params.set('windowDays', String(options.windowDays));
    if (options?.state) params.set('state', options.state);
    if (options?.employeeId) params.set('employeeId', options.employeeId);
    const query = params.toString();
    return this.api.get<ExpiringDocuments>(`${this.path}/expiring${query ? '?' + query : ''}`);
  }

  /** One employee's whole file, grouped by type and ordered by expiry. */
  forEmployee(employeeId: ObjectId): Observable<EmployeeDocumentRow[]> {
    return this.api.get<EmployeeDocumentRow[]>(`${this.path}/employee/${employeeId}`);
  }

  /**
   * Attach or replace the scan. `multipart/form-data`, field name `file`.
   *
   * Uploading again REPLACES the file and deletes the previous one, so there is
   * no separate "change file" call.
   */
  uploadFile(id: ObjectId, file: File): Observable<EmployeeDocumentRow> {
    const body = new FormData();
    body.append('file', file);
    // No explicit Content-Type: the browser has to set the multipart boundary.
    return this.api.post<EmployeeDocumentRow>(`${this.path}/${id}/file`, body);
  }

  /**
   * The bytes. Served as an attachment and never inline — these are
   * staff-uploaded scans, so they are downloaded or opened in a sandboxed
   * viewer, never dropped into an iframe on this origin.
   */
  downloadFile(id: ObjectId): Observable<HttpResponse<Blob>> {
    return this.api.download(`${this.path}/${id}/file`);
  }

  /** Removes the attachment and keeps the record, its number and its dates. */
  deleteFile(id: ObjectId): Observable<EmployeeDocumentRow> {
    return this.api.delete<EmployeeDocumentRow>(`${this.path}/${id}/file`);
  }
}

/**
 * `apps/erp/src/modules/hr/reports` — the cross-module questions no single
 * module can answer.
 *
 * Everything is a READ; nothing is stored. A report that cached its own numbers
 * would be a fifth copy of figures that already have owners.
 *
 * NOTE THERE IS NO `reports:*` PERMISSION. Each route is guarded on the `view`
 * code of the module whose data it reads, because a separate report permission
 * would be a way to see salary totals without holding
 * `erp_employee_payrolls:view` — precisely the hole a permission catalogue
 * exists to close. The routes mirror that.
 */
@Injectable({ providedIn: 'root' })
export class HrReportsApi {
  private readonly api = inject(ApiService);
  private readonly path = 'hr-reports';

  headcount(): Observable<HeadcountReport> {
    return this.api.get<HeadcountReport>(`${this.path}/headcount`);
  }

  leaveLiability(year: number, departmentId?: ObjectId): Observable<LeaveLiabilityReport> {
    const params = new URLSearchParams({ year: String(year) });
    if (departmentId) params.set('departmentId', departmentId);
    return this.api.get<LeaveLiabilityReport>(`${this.path}/leave-liability?${params.toString()}`);
  }

  payrollByDepartment(period: string): Observable<PayrollByDepartmentReport> {
    return this.api.get<PayrollByDepartmentReport>(
      `${this.path}/payroll-by-department?period=${encodeURIComponent(period)}`,
    );
  }

  /**
   * A pass-through to the documents module rather than a second implementation,
   * so the two can never disagree about what "expiring soon" means.
   */
  expiringDocuments(windowDays?: number): Observable<ExpiringDocuments> {
    const query = windowDays ? `?windowDays=${windowDays}` : '';
    return this.api.get<ExpiringDocuments>(`${this.path}/expiring-documents${query}`);
  }

  /** `period` is optional; omit it and `payroll` comes back null. */
  dashboard(year: number, period?: string): Observable<HrDashboard> {
    const params = new URLSearchParams({ year: String(year) });
    if (period) params.set('period', period);
    return this.api.get<HrDashboard>(`${this.path}/dashboard?${params.toString()}`);
  }
}

/**
 * `apps/erp/src/modules/hr/attendance/devices` — the terminals that push punches.
 *
 * The gateway the devices themselves POST to (`/device-gateway/*`) is not here:
 * it authenticates with a device key rather than a JWT and is talked to by
 * hardware, not by this app.
 */
@Injectable({ providedIn: 'root' })
export class AttendanceDevicesApi extends ErpResource<
  AttendanceDeviceRow,
  AttendanceDevicePayload
> {
  static readonly PATH = 'attendance-devices';
  readonly path = AttendanceDevicesApi.PATH;

  /**
   * Register a device.
   *
   * Its own method rather than the inherited `create()` because it does not
   * return the saved row: it returns the row PLUS the key in clear, once. Only
   * the hash is kept and no read will ever show it again, so that difference has
   * to be visible in the type rather than hidden behind a familiar name.
   */
  register(payload: AttendanceDevicePayload): Observable<AttendanceDeviceWithKey> {
    return this.api.post<AttendanceDeviceWithKey>(this.path, payload);
  }

  /** `apiKey` is not accepted here — rotating one is its own endpoint. */
  override update(
    id: ObjectId,
    payload: Partial<AttendanceDeviceUpdate>,
  ): Observable<AttendanceDeviceRow> {
    return this.api.patch<AttendanceDeviceRow>(`${this.path}/${id}`, payload);
  }

  /**
   * Issue a new key. Supply one when the terminal already has a fixed key;
   * otherwise the server mints it. Returns it in clear, once.
   */
  rotateKey(id: ObjectId, apiKey?: string): Observable<AttendanceDeviceWithKey> {
    return this.api.patch<AttendanceDeviceWithKey>(`${this.path}/${id}/rotate-key`, { apiKey });
  }


  /** Stops pushes and keeps the history. A deactivated key is refused outright. */
  setActive(id: ObjectId, isActive: boolean): Observable<AttendanceDeviceRow> {
    const action = isActive ? 'activate' : 'deactivate';
    return this.api.patch<AttendanceDeviceRow>(`${this.path}/${id}/${action}`, {});
  }

  /**
   * Reach the terminal and ask what it is. Reads no records.
   *
   * The call to make FIRST when a pull fails: it separates a wrong address from
   * wrong credentials from a clock nobody has set, which a failed pull reports
   * as one indistinguishable refusal.
   */
  probe(id: ObjectId): Observable<AttendanceDeviceProbe> {
    return this.api.post<AttendanceDeviceProbe>(`${this.path}/${id}/probe`, {});
  }

  /**
   * Read a window of punches off the terminal and ingest them.
   *
   * Both bounds are optional — omitted, the server pulls today. Re-pulling a
   * window already pulled is safe: ingestion de-bounces, so the second pass
   * reports `skipped` rather than doubling anybody's day.
   */
  pull(
    id: ObjectId,
    body: { from?: string; to?: string; ignoreClockSkew?: boolean },
  ): Observable<AttendancePullResult> {
    return this.api.post<AttendancePullResult>(`${this.path}/${id}/pull`, body);
  }
}

/** `apps/erp/src/modules/hr/employees`. */
@Injectable({ providedIn: 'root' })
export class EmployeesApi extends ErpResource<EmployeeRow, EmployeePayload> {
  static readonly PATH = 'employees';
  readonly path = EmployeesApi.PATH;

  /** The vocabularies the employee form needs. */
  enums(): Observable<EmployeeEnums> {
    return this.api.get<EmployeeEnums>(`${this.path}/enums`);
  }

  /** Excludes terminated people; carries `shiftId` and the placement ids. */
  override lookup(search?: string): Observable<EmployeeLookup[]> {
    return this.api.lookup<EmployeeLookup>(`${this.path}/lookup`, search);
  }

  /**
   * End employment (`PATCH /employees/:id/terminate`).
   *
   * A route of its own because ending employment is a decision, not a field
   * edit — it gets its own line in the audit log rather than being buried in a
   * payload that also changed a phone number.
   *
   * It also CLEARS that person from `managerId` on every department and section
   * they headed, so those lists must be refetched afterwards. Their direct
   * reports are deliberately left pointing at them: "who did this person report
   * to last month" is a question the record still has to answer.
   */
  terminate(id: ObjectId, payload: TerminatePayload): Observable<EmployeeRow> {
    return this.api.patch<EmployeeRow>(`${this.path}/${id}/terminate`, payload);
  }

  /** Bring a returning employee back, clearing the termination date and reason. */
  reinstate(id: ObjectId): Observable<EmployeeRow> {
    return this.api.patch<EmployeeRow>(`${this.path}/${id}/reinstate`, {});
  }

  /**
   * Link this employee to a login, or break the link. Both return the EMPLOYEE.
   *
   * The employee owns this relationship — `ErpUser.employeeId` is a mirror the
   * server maintains and never accepts through `/users`. Two independently
   * writable pointers at one relationship is two facts that eventually
   * disagree, and here the disagreement would decide whose payslip somebody
   * sees.
   *
   * Moving a link to a different login clears the old one in the same write, so
   * any user rows on screen are stale afterwards.
   */
  linkUser(id: ObjectId, userId: ObjectId): Observable<EmployeeRow> {
    return this.api.patch<EmployeeRow>(`${this.path}/${id}/link-user`, { userId });
  }

  unlinkUser(id: ObjectId): Observable<EmployeeRow> {
    return this.api.patch<EmployeeRow>(`${this.path}/${id}/unlink-user`, {});
  }

  /** Everyone in one department — what a delete guard needs to count. */
  byDepartment(departmentId: ObjectId, query?: ListQuery): Observable<Paginated<EmployeeRow>> {
    return this.list({ ...query, columns: { ...query?.columns, departmentId } });
  }

  /** Everyone in one section. */
  bySection(sectionId: ObjectId, query?: ListQuery): Observable<Paginated<EmployeeRow>> {
    return this.list({ ...query, columns: { ...query?.columns, sectionId } });
  }

  /** Everyone holding one position. */
  byPosition(positionId: ObjectId, query?: ListQuery): Observable<Paginated<EmployeeRow>> {
    return this.list({ ...query, columns: { ...query?.columns, positionId } });
  }

  /**
   * Everyone currently on one shift.
   *
   * This is the CURRENT assignment the employee record carries, not the shift
   * timeline — somebody who worked nights in February and mornings now counts
   * only against mornings here.
   */
  byShift(shiftId: ObjectId, query?: ListQuery): Observable<Paginated<EmployeeRow>> {
    return this.list({ ...query, columns: { ...query?.columns, shiftId } });
  }
}
