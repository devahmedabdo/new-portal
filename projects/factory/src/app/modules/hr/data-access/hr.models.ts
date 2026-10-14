import { EntityMeta, LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * Human resources: the organisation chart and the people in it.
 *
 * Two rules run through everything here and are worth stating once.
 *
 * **A user is not an employee.** A login is an account with a role; an employee
 * is a person on the payroll. Most of a mill's headcount — the operators on the
 * machine — have attendance and payslips and no account at all. The two are
 * linked only when the same person needs both, and the link grants no
 * permissions either way.
 *
 * **None of this is a permission scope.** The ERP has no record-level scoping,
 * so putting somebody in a department, naming them its manager, or linking them
 * to a login never restricts or widens who may see their record. Departments
 * group people for reporting and payroll; RBAC alone decides access.
 */

// ----- shared references ------------------------------------------------------

/** A populated organisation reference — bilingual, like every config record. */
export interface OrgUnitRef {
  _id: ObjectId;
  code: string;
  name: LocalizedText;
}

/**
 * A populated employee reference.
 *
 * `name` is a PLAIN STRING, not `{ ar, en }`: a person has one name, not a
 * translation pair. This is the one place in the system where that differs from
 * every configuration entity.
 */
export interface EmployeeRef {
  _id: ObjectId;
  code: string;
  name: string;
}

// ----- departments ------------------------------------------------------------

/**
 * The factory's organisational units: production, maintenance, quality,
 * warehouse, administration.
 *
 * FLAT — there is no `parentId` and no tree endpoint. The org chart is exactly
 * two levels, Department then Section, and a fixed depth needs no cycle
 * detection and no recursive endpoint.
 */
export interface DepartmentRow extends SoftDeletable {
  /** Stored uppercase. Generated as `DEP-00001` if omitted. */
  code: string;
  name: LocalizedText;
  description?: string | null;
  /** An EMPLOYEE, not a user — a shift supervisor usually has no login. */
  managerId?: ObjectId | null;
  manager?: EmployeeRef | null;
  /** Free text; the accounting code this department books against. */
  costCenter?: string | null;
  isActive: boolean;
}

export interface DepartmentPayload {
  code?: string;
  name: LocalizedText;
  description?: string;
  managerId?: ObjectId | null;
  costCenter?: string;
  isActive?: boolean;
}

// ----- sections ---------------------------------------------------------------

/**
 * Subdivisions of a department — the pulping line and the paper machine inside
 * Production, mechanical and electrical inside Maintenance.
 *
 * `departmentId` is REQUIRED, unlike a position's: a section with no department
 * is not a subdivision of anything. Codes are unique across the installation,
 * not per department.
 */
export interface SectionRow extends SoftDeletable {
  /** Stored uppercase. Generated as `SEC-00001` if omitted. */
  code: string;
  name: LocalizedText;
  departmentId: ObjectId;
  department?: OrgUnitRef | null;
  description?: string | null;
  /** An EMPLOYEE, not a user. */
  managerId?: ObjectId | null;
  manager?: EmployeeRef | null;
  isActive: boolean;
}

export interface SectionPayload {
  code?: string;
  name: LocalizedText;
  departmentId: ObjectId;
  description?: string;
  managerId?: ObjectId | null;
  isActive?: boolean;
}

// ----- positions --------------------------------------------------------------

/**
 * The jobs the factory employs people to do.
 *
 * A position is WHAT someone does; a section is WHERE they do it. Keeping them
 * apart lets two people hold the same job in different sections without
 * duplicating the definition — which is why this replaced the free-text
 * `jobTitle` an employee used to carry.
 *
 * `departmentId` is OPTIONAL, and that is the interesting part:
 *
 *  - set   — the job exists only in that department ("Machine Operator");
 *  - unset — a COMPANY-WIDE job, holdable anywhere ("Driver", "Administrator").
 */
export interface PositionRow extends SoftDeletable {
  /** Stored uppercase. Generated as `POS-00001` if omitted. */
  code: string;
  name: LocalizedText;
  /** Unset means company-wide. */
  departmentId?: ObjectId | null;
  department?: OrgUnitRef | null;
  description?: string | null;
  isActive: boolean;
}

export interface PositionPayload {
  code?: string;
  name: LocalizedText;
  departmentId?: ObjectId | null;
  description?: string;
  isActive?: boolean;
}

/**
 * A lookup row for sections and positions.
 *
 * `departmentId` rides along because the employee form filters on it. Note the
 * two endpoints differ in what `?departmentId=` means: `/sections/lookup`
 * returns that department's sections, while `/positions/lookup` returns its
 * positions PLUS every company-wide one — i.e. exactly the jobs an employee
 * there may hold.
 */
export interface OrgLookup {
  _id: ObjectId;
  label: string;
  code: string;
  name: LocalizedText;
  departmentId?: ObjectId | null;
  /** Keeps the row assignable to the generic `LookupItem`, which has one too. */
  [key: string]: unknown;
}

// ----- employees --------------------------------------------------------------

export type Gender = 'male' | 'female';
export type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'seasonal' | 'daily_wage';
export type SalaryType = 'monthly' | 'daily' | 'hourly';

/**
 * Employment state — deliberately NOT the same field as `status`.
 *
 * `status` is the soft-delete column every record in this API carries. This is
 * whether the person still works here. There is no `isActive` on an employee:
 * this already answers the question, and two flags meaning almost the same
 * thing eventually disagree.
 */
export type EmploymentStatus = 'active' | 'on_leave' | 'suspended' | 'terminated';

/** `GET /employees/enums` — build every select from this, never from a literal. */
export interface EmployeeEnums {
  genders: Gender[];
  employmentTypes: EmploymentType[];
  employmentStatuses: EmploymentStatus[];
  salaryTypes: SalaryType[];
}

export interface EmergencyContact {
  name?: string | null;
  phone?: string | null;
  relation?: string | null;
}

/** The shift a person currently works, populated on the employee record. */
export interface EmployeeShiftRef {
  _id: ObjectId;
  code: string;
  name: LocalizedText;
  startTime?: string;
  endTime?: string;
}

export interface EmployeeRow extends SoftDeletable {
  /** Stored uppercase. Generated as `EMP-00001` if omitted. */
  code: string;
  /** A PLAIN STRING — a person has one name. Render one input, not a pair. */
  name: string;
  /** Unique, including against soft-deleted employees. */
  nationalId?: string | null;
  /**
   * The id the CAPTURE TERMINAL knows this person by — its "user 1", not
   * anything the ERP chose.
   *
   * An incoming punch is resolved `deviceUserId` → `code` → `nationalId`, so
   * this exists to avoid reprogramming hardware that has already allocated its
   * own ids. Unique (sparse); a clash is refused with a 422.
   */
  deviceUserId?: string | null;
  gender?: Gender | null;
  birthDate?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;

  /** Required. The section and position are validated against it as a set. */
  departmentId: ObjectId;
  department?: OrgUnitRef | null;
  /** Must belong to `departmentId`. */
  sectionId?: ObjectId | null;
  section?: OrgUnitRef | null;
  /** Either company-wide, or tied to `departmentId`. */
  positionId?: ObjectId | null;
  position?: OrgUnitRef | null;
  /** Their line manager — another employee, never themselves. */
  managerId?: ObjectId | null;

  /**
   * The CURRENT shift, maintained by the server. Setting it opens a dated
   * period on the shift timeline; the history lives at
   * `GET /shift-assignments/employee/:id`, not here.
   */
  shiftId?: ObjectId | null;
  shift?: EmployeeShiftRef | null;

  hireDate: string;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  terminationDate?: string | null;
  terminationReason?: string | null;

  salaryType: SalaryType;
  baseSalary?: number | null;
  bankName?: string | null;
  bankAccount?: string | null;
  emergencyContact?: EmergencyContact | null;

  /** The linked login, when there is one. Owned by THIS side of the relation. */
  userId?: ObjectId | null;
  notes?: string | null;
}

export interface EmployeePayload {
  code?: string;
  name: string;
  nationalId?: string;
  deviceUserId?: string | null;
  gender?: Gender | null;
  birthDate?: string | null;
  phone?: string;
  email?: string;
  address?: string;
  departmentId: ObjectId;
  sectionId?: ObjectId | null;
  positionId?: ObjectId | null;
  managerId?: ObjectId | null;
  shiftId?: ObjectId | null;
  hireDate: string;
  employmentType?: EmploymentType;
  employmentStatus?: EmploymentStatus;
  salaryType?: SalaryType;
  baseSalary?: number | null;
  bankName?: string;
  bankAccount?: string;
  emergencyContact?: EmergencyContact | null;
  /** Accepted on CREATE only; afterwards use `/link-user`. */
  userId?: ObjectId | null;
  notes?: string;
}

/** `PATCH /employees/:id/terminate`. */
export interface TerminatePayload {
  terminationDate: string;
  terminationReason?: string;
}

/**
 * An `/employees/lookup` row. Excludes terminated people; active, on-leave and
 * suspended are all returned, because they are all still on the payroll.
 *
 * `shiftId` rides along so an attendance form can tell in advance who has no
 * shift — without one, a `present` day is refused.
 */
export interface EmployeeLookup {
  _id: ObjectId;
  label: string;
  code: string;
  name: string;
  departmentId?: ObjectId | null;
  sectionId?: ObjectId | null;
  positionId?: ObjectId | null;
  shiftId?: ObjectId | null;
  employmentStatus?: EmploymentStatus;
  /** Keeps the row assignable to the generic `LookupItem`, which has one too. */
  [key: string]: unknown;
}

/** The `isActive` flag, as the value the shared status badge renders. */
export function usableValue(row: { isActive?: boolean } | null | undefined): string {
  return row?.isActive ? 'true' : 'false';
}

// ----- shifts -----------------------------------------------------------------

/**
 * A working pattern — "Morning 07:00–15:00", "Night 23:00–07:00".
 *
 * A shift is a TIME-OF-DAY PATTERN, not an instant: the morning shift starts at
 * 07:00 every day it is worked. Both times are `HH:mm` strings, 24-hour and
 * zero-padded; `"7:00"` and `"07:00:00"` are both rejected with a 422.
 *
 * It is also what attendance measures lateness and overtime AGAINST, so these
 * numbers decide everybody's scoring. Editing them does not rescore the past:
 * each attendance row keeps a snapshot of the shift it was scored against, so
 * changing the night shift next year cannot retroactively make last month's
 * crew late.
 */
export interface ShiftRow extends SoftDeletable {
  /** Stored uppercase. Generated as `SHF-00001` if omitted. */
  code: string;
  name: LocalizedText;
  /** `HH:mm`, 24-hour. */
  startTime: string;
  /** `HH:mm`. MAY be earlier than `startTime` — that is the night shift. */
  endTime: string;
  /**
   * Derived server-side from the two times — sending it is ignored. True when
   * `endTime` is earlier than `startTime`, which a continuously running mill
   * treats as normal rather than an error.
   */
  crossesMidnight?: boolean;
  /**
   * Derived server-side: the gross span MINUS `breakMinutes`. These are the
   * hours the shift owes, and the number overtime is measured against.
   */
  durationMinutes?: number;
  /** Unpaid, and subtracted from the span. Must stay below the shift length. */
  breakMinutes: number;
  /** How late an arrival may be before it counts as lateness. */
  graceInMinutes: number;
  /** How early a departure may be before it counts as leaving early. */
  graceOutMinutes: number;
  /**
   * JS day numbers, `0` = Sunday … `6` = Saturday. EMPTY by default: a
   * continuous mill runs every day, and a guessed weekend would mark real
   * working days as days off. Nothing schedules from it yet.
   */
  weekendDays: number[];
  notes?: string | null;
  isActive: boolean;
}

export interface ShiftPayload {
  code?: string;
  name: LocalizedText;
  startTime: string;
  endTime: string;
  breakMinutes?: number;
  graceInMinutes?: number;
  graceOutMinutes?: number;
  weekendDays?: number[];
  notes?: string;
  isActive?: boolean;
}

/**
 * A `/shifts/lookup` row. Active shifts only, and it carries the times so a
 * picker can show "Night · 23:00–07:00" without a second call.
 */
export interface ShiftLookup {
  _id: ObjectId;
  label: string;
  code: string;
  name: LocalizedText;
  startTime: string;
  endTime: string;
  durationMinutes?: number;
  crossesMidnight?: boolean;
  /** Keeps the row assignable to the generic `LookupItem`, which has one too. */
  [key: string]: unknown;
}

/**
 * "07:00 – 15:00" for display.
 *
 * The times are direction-neutral digits, so an Arabic paragraph would render
 * the pair reversed and silently claim the night shift starts at 07:00. Render
 * it inside `dir="ltr"` — every template that uses this does.
 */
export function shiftSpan(shift: { startTime?: string; endTime?: string }): string {
  if (!shift.startTime || !shift.endTime) return '—';
  return `${shift.startTime} – ${shift.endTime}`;
}

/**
 * `durationMinutes` split for display — the hours the shift owes, net of the
 * break.
 *
 * It returns the parts rather than a formatted string because the units are
 * screen copy: the template renders them through
 * `factory.shifts.durationValue`, which reads "7س 30د" in Arabic.
 */
export function shiftDuration(minutes: number | null | undefined): {
  hours: number;
  minutes: number;
} | null {
  if (minutes == null) return null;
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

// ----- shift assignments ------------------------------------------------------

/**
 * Which shift an employee worked, OVER TIME.
 *
 * A worker moves from mornings to nights in March, and February's attendance
 * must still be scored against mornings — lateness is meaningless without the
 * shift it was late against. `employee.shiftId` alone could not express that:
 * changing it would silently rewrite how every past day had been measured.
 *
 * THIS TIMELINE IS THE SOURCE OF TRUTH for which shift applied on a given date.
 * `EmployeeRow.shiftId` is a denormalised *current* shift the server maintains
 * so pickers do not have to walk the timeline; it is never written through this
 * module.
 */
export interface ShiftAssignmentRow extends SoftDeletable {
  employeeId: ObjectId;
  employee?: EmployeeRef | null;
  shiftId: ObjectId;
  shift?: EmployeeShiftRef | null;
  /** A DAY, normalised to midnight UTC, and inclusive. */
  effectiveFrom: string;
  /**
   * Inclusive. `null` or absent means OPEN-ENDED — the shift they are on now.
   * There is at most one of these per employee.
   */
  effectiveTo?: string | null;
  notes?: string | null;
}

/**
 * Omitting `effectiveTo` and supplying it are two different operations, and the
 * difference is the whole point of the module:
 *
 * - **Omitted — a succession.** The server automatically closes the running
 *   period the day before this one starts. "Move this person to nights from the
 *   1st" is one request; the old period ends by itself.
 * - **Supplied — an insertion** of a bounded period. It NEVER truncates
 *   anything: overlapping an existing period is rejected outright, because
 *   silently cutting the running period short would re-score every day inside
 *   it against the wrong shift — the exact failure this timeline prevents.
 */
export interface ShiftAssignmentPayload {
  employeeId: ObjectId;
  shiftId: ObjectId;
  effectiveFrom: string;
  effectiveTo?: string | null;
  notes?: string;
}

/**
 * `employeeId` is absent: moving a period to another person would rewrite whose
 * attendance a whole period explains, so the API refuses it. Delete and
 * re-create instead.
 */
export type ShiftAssignmentUpdate = Omit<ShiftAssignmentPayload, 'employeeId'>;

/** An open-ended period is the one the employee is on now. */
export function isCurrentPeriod(row: ShiftAssignmentRow): boolean {
  return !row.effectiveTo;
}

// ----- attendance -------------------------------------------------------------

/**
 * How a day counts. Note what is NOT here: there is no `late` and no
 * `early_leave`.
 *
 * Lateness is a PROPERTY OF A DAY THAT WAS WORKED, measured in minutes — not a
 * kind of day. One day can be both late and short, which a single enum value
 * cannot say, and a status sitting beside `lateMinutes` is two facts that will
 * eventually disagree. The badges come from the numbers instead.
 *
 * `off_day` rather than `weekend`: a continuously running mill's days off
 * rotate with the crew and land on no particular weekday.
 */
export type AttendanceStatus =
  | 'present'
  | 'absent'
  | 'half_day'
  | 'on_leave'
  | 'holiday'
  | 'off_day';

/** Where a row came from, so a disputed punch can be traced. */
export type AttendanceSource = 'device' | 'mobile' | 'manual' | 'import';

/**
 * The two statuses whose times and minutes are kept and scored. Switching a day
 * to any other status clears its check times and zeroes every minute count —
 * otherwise a day marked absent would keep the overtime it was booked with.
 */
export const WORKED_STATUSES: readonly AttendanceStatus[] = ['present', 'half_day'];

export function isWorkedStatus(status: AttendanceStatus | string | null | undefined): boolean {
  return WORKED_STATUSES.includes(status as AttendanceStatus);
}

/**
 * One employee, one day.
 *
 * `date` is a DAY KEY at midnight UTC — and for a night shift it is the day the
 * shift STARTS, so `checkOut` routinely falls on the next calendar day.
 *
 * The four minute counts are derived by the server and read-only. Sending them
 * is ignored; there is no way for a client to award its own overtime.
 */
export interface AttendanceRow extends SoftDeletable {
  employeeId: ObjectId;
  employee?: EmployeeRef | null;
  date: string;
  /**
   * A SNAPSHOT of the shift that applied on this date, resolved from the
   * employee's shift timeline rather than their current shift. It is why
   * editing a shift's hours later never re-scores a day already recorded.
   */
  shiftId?: ObjectId | null;
  shift?: EmployeeShiftRef | null;
  attendanceStatus: AttendanceStatus;
  /** Which kind of leave, when the status is `on_leave`. */
  leaveTypeId?: ObjectId | null;
  /** Real instants, not day keys — either may land on the next calendar day. */
  checkIn?: string | null;
  checkOut?: string | null;
  source?: AttendanceSource;
  /** Free text — whatever the terminal calls itself, not a device record. */
  deviceId?: string | null;
  /** Minutes past the shift start, beyond the shift's `graceInMinutes`. */
  lateMinutes?: number;
  /** Minutes before the shift end, beyond the shift's `graceOutMinutes`. */
  earlyLeaveMinutes?: number;
  /** `checkOut − checkIn`, minus the shift's unpaid break. */
  workedMinutes?: number;
  /** `workedMinutes − durationMinutes`, never below zero. */
  overtimeMinutes?: number;
  notes?: string | null;
}

/**
 * `shiftId` and the four minute counts are absent on purpose — all five are the
 * server's to decide.
 */
export interface AttendancePayload {
  employeeId: ObjectId;
  date: string;
  attendanceStatus?: AttendanceStatus;
  leaveTypeId?: ObjectId | null;
  checkIn?: string | null;
  checkOut?: string | null;
  notes?: string;
}

/**
 * `employeeId` and `date` are absent: together they are the record's identity
 * and the unique index is built on them. Correcting either means deleting the
 * row and re-entering it — which is also the only version of that change an
 * auditor can follow.
 */
export type AttendanceUpdate = Omit<AttendancePayload, 'employeeId' | 'date'>;

export interface AttendanceEnums {
  statuses: AttendanceStatus[];
  sources: AttendanceSource[];
  /** Registered capture drivers. Empty until one is written. */
  registeredSources: string[];
}

/** One employee's totals over a range — the attendance half of a payroll run. */
export interface AttendanceSummaryRow {
  employeeId: ObjectId;
  employeeCode: string;
  employeeName: string;
  days: number;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  /**
   * Counted SEPARATELY from `presentDays`: a half day is worked, but a
   * headcount that lumps it in with full days overstates the crew.
   */
  halfDays: number;
  workedMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
}

export interface AttendanceSummary {
  from: string;
  to: string;
  rows: AttendanceSummaryRow[];
}

/**
 * The badges a worked day earns, read off the numbers rather than a status.
 *
 * A day can carry several at once — late in, early out, and still over its
 * hours — which is exactly what no single enum value could have expressed.
 */
export function attendanceMarks(
  row: AttendanceRow,
): { key: 'late' | 'earlyLeave' | 'overtime'; minutes: number }[] {
  const marks: { key: 'late' | 'earlyLeave' | 'overtime'; minutes: number }[] = [];
  if ((row.lateMinutes ?? 0) > 0) marks.push({ key: 'late', minutes: row.lateMinutes as number });
  if ((row.earlyLeaveMinutes ?? 0) > 0)
    marks.push({ key: 'earlyLeave', minutes: row.earlyLeaveMinutes as number });
  if ((row.overtimeMinutes ?? 0) > 0)
    marks.push({ key: 'overtime', minutes: row.overtimeMinutes as number });
  return marks;
}

/** Minutes split into hours and minutes, for the shared `durationValue` copy. */
export function splitMinutes(minutes: number | null | undefined): {
  hours: number;
  minutes: number;
} | null {
  if (!minutes) return null;
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

// ----- the day sheet and the live punch --------------------------------------

/** One line a clerk fills in on the day sheet. The date is NOT here — see below. */
export interface DaySheetRecord {
  employeeId: ObjectId;
  attendanceStatus: AttendanceStatus;
  checkIn?: string | null;
  checkOut?: string | null;
  notes?: string;
}

/**
 * What became of one line.
 *
 * `message` is an i18n KEY from the `exceptions.*` namespace — unlike the error
 * envelope's `message`, which the server has already translated. Translate it
 * the way any other error key is translated.
 */
export interface DaySheetOutcome {
  index: number;
  employeeId: ObjectId;
  action: 'created' | 'updated' | 'failed';
  field?: string;
  message?: string;
}

/**
 * The day sheet is DELIBERATELY NOT ALL-OR-NOTHING: a sheet of eighty lines
 * must not lose seventy-nine because one person had no shift assigned. Every
 * line is scored on its own and reported here, so the clerk fixes the few that
 * failed and re-posts.
 *
 * Re-posting is safe and IS how a correction is made — a line for a day already
 * recorded comes back `updated`, not rejected.
 */
export interface DaySheetResult {
  date: string;
  created: number;
  updated: number;
  failed: number;
  results: DaySheetOutcome[];
}

/**
 * A live punch — a wall terminal, a phone app, or a clerk fixing a missed one.
 *
 * `at` defaults to now. Which DAY the punch lands on is the server's to decide:
 * for a shift crossing midnight the boundary is the midpoint of the off-shift
 * gap, so a 07:40 clock-out files against the day the night shift started
 * rather than the calendar day it happened on.
 */
export interface PunchPayload {
  employeeId: ObjectId;
  at?: string;
  source?: AttendanceSource;
  deviceId?: string;
  notes?: string;
}

/**
 * One raw punch, in the SAME SHAPE A CAPTURE DEVICE PRODUCES — which is why a
 * spreadsheet import and a future terminal go through one code path rather than
 * two implementations that drift.
 */
export interface ImportPunch {
  /**
   * A BADGE IDENTIFIER — the employee's `code` or their `nationalId`, never a
   * Mongo id. Terminals are programmed with one or the other.
   */
  employeeRef: string;
  at: string;
  /**
   * Optional. Devices that report it are believed; for the rest the server uses
   * the rule a human would — if a shift is open this punch closes it, otherwise
   * it opens one.
   */
  direction?: 'in' | 'out';
  deviceId?: string;
}

export interface ImportOutcome {
  index: number;
  employeeRef: string;
  at: string;
  /** `skipped` means already ingested — re-importing a window is safe. */
  action: 'checked_in' | 'checked_out' | 'skipped' | 'failed';
  /** An i18n key, on `skipped` and `failed`. */
  message?: string;
}

/**
 * Like the day sheet, NOT all-or-nothing: one unrecognised badge must not
 * discard a night's worth of punches.
 */
export interface ImportResult {
  total: number;
  checkedIn: number;
  checkedOut: number;
  skipped: number;
  failed: number;
  results: ImportOutcome[];
}

// ----- leave types ------------------------------------------------------------

/**
 * A kind of leave the factory offers — annual, sick, unpaid, hajj, bereavement.
 *
 * These are CONFIGURABLE DATA, NOT AN ENUM. That is why an attendance row has a
 * single `on_leave` status carrying a `leaveTypeId` rather than one status per
 * kind: adding "study leave" next year is a row here, not a code change.
 */
export interface LeaveTypeRow extends SoftDeletable {
  /** Stored uppercase. Generated as `LVT-00001` if omitted. */
  code: string;
  name: LocalizedText;
  description?: string | null;
  /**
   * NOTHING YET. Turning unpaid days into a deduction is a payroll decision and
   * that run does not exist. Captured now so the policy is already right when
   * it does.
   */
  paid: boolean;
  /**
   * The entitlement seeded into a new balance by `open-year`. An individual
   * balance can then be raised — entitlement is often negotiated per contract,
   * and changing this affects only balances opened AFTER the change.
   */
  defaultDays: number;
  /**
   * When false, a request of this type is `approved` the moment it is created —
   * the right model for a documented sick day a manager records after the fact
   * rather than grants in advance.
   */
  requiresApproval: boolean;
  /**
   * When false, no balance row is opened and NO LIMIT IS ENFORCED — the usual
   * setting for unpaid leave, which has no entitlement to run out of.
   */
  tracksBalance: boolean;
  /**
   * The "unless the type allows it" escape. Most factories let annual leave be
   * borrowed against next year, and refusing outright pushes that arrangement
   * into a notebook.
   */
  allowNegativeBalance: boolean;
  isActive: boolean;
}

export interface LeaveTypePayload {
  code?: string;
  name: LocalizedText;
  description?: string;
  paid?: boolean;
  defaultDays?: number;
  requiresApproval?: boolean;
  tracksBalance?: boolean;
  allowNegativeBalance?: boolean;
}

/**
 * A `/leave-types/lookup` row. Carries the flags a request form needs, so it can
 * warn "this type needs no approval" or "this one draws on no balance" BEFORE
 * the request is submitted.
 */
export interface LeaveTypeLookup {
  _id: ObjectId;
  label: string;
  code: string;
  name: LocalizedText;
  paid: boolean;
  requiresApproval: boolean;
  tracksBalance: boolean;
  defaultDays: number;
  [key: string]: unknown;
}

/** The populated type reference balances and requests carry. */
export interface LeaveTypeRef {
  _id: ObjectId;
  code: string;
  name: LocalizedText;
  paid?: boolean;
}

// ----- leave balances ---------------------------------------------------------

/**
 * One employee's entitlement to one kind of leave, for one year. Unique on the
 * three together.
 *
 * ONLY `entitledDays` IS EDITABLE. The other three counters are derived from the
 * leave requests, and a hand-edited `usedDays` would be a number that disagrees
 * with the requests it is meant to summarise. Entitlement is the one figure a
 * human genuinely grants, so it is the one figure the API accepts.
 */
export interface LeaveBalanceRow extends SoftDeletable {
  employeeId: ObjectId;
  employee?: EmployeeRef | null;
  leaveTypeId: ObjectId;
  leaveType?: LeaveTypeRef | null;
  year: number;
  entitledDays: number;
  /** Derived from approved requests — read-only. */
  usedDays: number;
  /** Derived from pending requests — read-only. */
  pendingDays: number;
  /** `entitled − used − pending` — read-only. */
  remainingDays: number;
  notes?: string | null;
}

export interface LeaveBalancePayload {
  employeeId: ObjectId;
  leaveTypeId: ObjectId;
  year: number;
  entitledDays: number;
  notes?: string;
}

/** `PATCH` accepts these and nothing else — see the note on the row. */
export interface LeaveBalanceUpdate {
  entitledDays?: number;
  notes?: string;
}

/** What `open-year` reports. `existing` rows are left exactly as they were. */
export interface OpenYearResult {
  created: number;
  existing: number;
}

// ----- leave requests ---------------------------------------------------------

/**
 * `requestStatus`, not `status` — `status` is the soft-delete column, and a
 * rejected request stored there would vanish from its own listing.
 */
export type LeaveRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

/** The two states that hold days against a balance, and so block overlapping dates. */
export const LIVE_REQUEST_STATUSES: readonly LeaveRequestStatus[] = ['pending', 'approved'];

export interface LeaveRequestRow extends SoftDeletable {
  code: string;
  employeeId: ObjectId;
  employee?: EmployeeRef | null;
  leaveTypeId: ObjectId;
  leaveType?: LeaveTypeRef | null;
  startDate: string;
  endDate: string;
  /**
   * DERIVED — the server counts WORKING days in the inclusive range, skipping
   * the employee's days off as recorded on the shift they held for each date.
   * A Mon–Sun request for someone whose Friday is off costs 6 days, not 7.
   *
   * Never sent by a client: this number is what the balance is charged, so
   * stating it would be stating your own cost.
   */
  numberOfDays: number;
  /** Derived from `startDate` — a request may not span two calendar years. */
  year: number;
  reason?: string | null;
  notes?: string | null;
  requestStatus: LeaveRequestStatus;
  /** The ERP user who decided, not an employee. */
  approvedBy?: ObjectId | null;
  approvedAt?: string | null;
  rejectionReason?: string | null;
}

export interface LeaveRequestPayload {
  employeeId: ObjectId;
  leaveTypeId: ObjectId;
  startDate: string;
  endDate: string;
  reason?: string;
  notes?: string;
}

/** `employeeId` cannot be changed at all, and edits are refused once decided. */
export type LeaveRequestUpdate = Omit<LeaveRequestPayload, 'employeeId'>;

/** Only a pending request can be decided; only pending or approved cancelled. */
export function canDecide(row: LeaveRequestRow): boolean {
  return row.requestStatus === 'pending';
}

export function canCancel(row: LeaveRequestRow): boolean {
  return row.requestStatus === 'pending' || row.requestStatus === 'approved';
}

/** Editing is refused once a decision exists — cancel and raise a new one. */
export function canEditRequest(row: LeaveRequestRow): boolean {
  return row.requestStatus === 'pending';
}

// ----- overtime ---------------------------------------------------------------

/**
 * A claim for extra hours worked, and the decision on it.
 *
 * SEPARATE FROM ATTENDANCE ON PURPOSE. Attendance already computes
 * `overtimeMinutes` — it knows exactly how long somebody stayed past their
 * shift. What it cannot know is whether the factory intends to PAY for it:
 * staying late to finish a job the supervisor asked for and staying late
 * because the bus was cancelled produce identical attendance rows. So overtime
 * is calculable from attendance but never automatically approved.
 */
export interface OvertimeRow extends SoftDeletable {
  code: string;
  employeeId: ObjectId;
  employee?: EmployeeRef | null;
  /** The attendance row it was measured from, when the claim came from one. */
  attendanceId?: ObjectId | null;
  date: string;
  /** Only set on a hand-entered claim; `HH:mm`, and may run past midnight. */
  startTime?: string | null;
  endTime?: string | null;
  minutes: number;
  /** Multiplier on the normal rate. */
  rate: number;
  /**
   * A SNAPSHOT frozen at approval, not a live read — approving in March and
   * paying in April must not change what was approved, and a salary rise in
   * between must not retroactively re-price a decision.
   *
   * Absent for a monthly-salaried employee: deriving an hourly rate from a
   * monthly salary needs a policy nobody has agreed, so the API declines to
   * invent one. The claim still records the approved HOURS.
   */
  hourlyRate?: number | null;
  /** `minutes/60 × rate × hourlyRate`, frozen at approval. Absent with no rate. */
  amount?: number | null;
  reason?: string | null;
  notes?: string | null;
  requestStatus: LeaveRequestStatus;
  approvedBy?: ObjectId | null;
  approvedAt?: string | null;
  rejectionReason?: string | null;
  /**
   * The payroll line approval booked, and the guard that stops approving twice
   * booking the money twice.
   */
  payrollInputId?: ObjectId | null;
}

/**
 * Two ways to raise a claim, and they are not interchangeable.
 *
 * With `attendanceId` the date and minutes come straight off that row's
 * measured overtime — the accurate one, offered wherever attendance shows
 * overtime. By hand is for overtime agreed in advance, where the times (or the
 * minutes directly) are stated.
 */
export interface OvertimePayload {
  employeeId: ObjectId;
  attendanceId?: ObjectId;
  date?: string;
  startTime?: string;
  endTime?: string;
  minutes?: number;
  rate?: number;
  /** Supply it to have an amount computed for a monthly-salaried employee. */
  hourlyRate?: number;
  reason?: string;
  notes?: string;
}

/**
 * `employeeId` and `attendanceId` cannot change, and `requestStatus`, `amount`,
 * `approvedBy` and `payrollInputId` are never accepted — a client that could set
 * `amount` could price its own overtime.
 */
export type OvertimeUpdate = Omit<OvertimePayload, 'employeeId' | 'attendanceId'>;

// ----- payroll inputs ---------------------------------------------------------

/**
 * What has to be added to or taken off someone's pay for a month.
 *
 * There is deliberately no generic `other` — it would be the one value the
 * direction mapping could not answer for.
 */
export type PayrollInputType =
  | 'bonus'
  | 'allowance'
  | 'overtime'
  | 'incentive'
  | 'reimbursement'
  | 'deduction'
  | 'penalty'
  | 'advance'
  | 'loan_installment'
  | 'absence'
  | 'social_insurance'
  | 'tax';

export type PayrollDirection = 'earning' | 'deduction';

/** The `type → direction` mapping, served so a form never hardcodes it. */
export interface PayrollInputTypeInfo {
  type: PayrollInputType;
  direction: PayrollDirection;
}

export interface PayrollInputRow extends SoftDeletable {
  employeeId: ObjectId;
  employee?: EmployeeRef | null;
  /** `YYYY-MM` — a factory pays by month, and a range invites overlapping rows. */
  period: string;
  type: PayrollInputType;
  /**
   * DERIVED from `type` and stored at write time — sending it is ignored, since
   * a client that could set it could book a penalty as a bonus. Storing it means
   * reclassifying a type later cannot rewrite the sign of periods already closed.
   */
  direction: PayrollDirection;
  /** ALWAYS POSITIVE. The sign lives in `direction`, never in the number. */
  amount: number;
  reason?: string | null;
  reference?: string | null;
  notes?: string | null;
}

export interface PayrollInputPayload {
  employeeId: ObjectId;
  period: string;
  type: PayrollInputType;
  amount: number;
  reason?: string;
  reference?: string;
  notes?: string;
}

export interface PayrollInputSummaryRow {
  employeeId: ObjectId;
  employeeCode: string;
  employeeName: string;
  lines: number;
  earnings: number;
  deductions: number;
  /** `earnings − deductions`. MAY BE NEGATIVE — a real outcome, not an error. */
  net: number;
}

export interface PayrollInputSummary {
  period: string;
  totals: { lines: number; earnings: number; deductions: number; net: number };
  rows: PayrollInputSummaryRow[];
}

// ----- payroll periods --------------------------------------------------------

/**
 * ```
 * draft ──process──▶ processing ──approve──▶ approved ──pay──▶ paid
 *   │                    │
 *   └────── cancel ──────┘
 * ```
 */
export type PayrollPeriodStatus = 'draft' | 'processing' | 'approved' | 'paid' | 'cancelled';

/**
 * How an absent day is priced. THERE IS NO DEFAULT POLICY because there is no
 * correct one: "a day of pay" is the salary over 30 days in some countries and
 * over the rostered days in others, and the difference is real money on every
 * payslip. It is frozen on the period so a past run keeps explaining itself.
 *
 * It applies to MONTHLY salaries only — a daily or hourly wage already pays
 * nothing for a day not worked, and deducting again would charge it twice.
 */
export type AbsenceBasis = 'none' | 'calendar_30' | 'working_days';

export interface PayrollPeriodRow extends SoftDeletable {
  name: string;
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  absenceDeductionBasis: AbsenceBasis;
  payrollStatus: PayrollPeriodStatus;
  employeeCount?: number;
  totalGross?: number;
  totalNet?: number;
  processedAt?: string | null;
  approvedAt?: string | null;
  paidAt?: string | null;
  notes?: string | null;

  /**
   * The accrual entry the approval booked, and the payment entry the payout
   * cleared it with.
   *
   * Both absent unless accounting's auto-posting was on at the time — which is
   * the normal state for a factory that keeps its books elsewhere, so treat
   * their absence as "not applicable" rather than as a failure.
   */
  journalEntryId?: ObjectId;
  paymentEntryId?: ObjectId;
}

export interface PayrollPeriodPayload {
  name: string;
  year: number;
  month: number;
  startDate?: string;
  endDate?: string;
  absenceDeductionBasis?: AbsenceBasis;
  notes?: string;
}

export interface PayrollPeriodEnums {
  statuses: PayrollPeriodStatus[];
  absenceBases: AbsenceBasis[];
}

/** Approved and paid runs are locked: process, edit and delete are all refused. */
export function isPayrollLocked(row: PayrollPeriodRow): boolean {
  return row.payrollStatus === 'approved' || row.payrollStatus === 'paid';
}

/** Re-runnable only while nothing is committed. */
export function canProcess(row: PayrollPeriodRow): boolean {
  return row.payrollStatus === 'draft' || row.payrollStatus === 'processing';
}

/** Signing off requires a run that has actually been computed. */
export function canApprovePeriod(row: PayrollPeriodRow): boolean {
  return row.payrollStatus === 'processing';
}

export function canPayPeriod(row: PayrollPeriodRow): boolean {
  return row.payrollStatus === 'approved';
}

/**
 * Cancelling an approved run would un-recover advances people have already been
 * paid against, so it stops being possible at approval.
 */
export function canCancelPeriod(row: PayrollPeriodRow): boolean {
  return row.payrollStatus === 'draft' || row.payrollStatus === 'processing';
}

// ----- payslips ---------------------------------------------------------------

/** One line behind the `advances` or `deductions` total on a payslip. */
export interface PayslipSourceLine {
  sourceId: ObjectId;
  code: string;
  amount: number;
  label?: string | null;
}

/**
 * A payslip. READ-ONLY BY DESIGN — produced by the run and replaced wholesale by
 * a re-run, so a hand-edited one would be a number disagreeing with the
 * calculation meant to explain it. To change it, change what it is computed from
 * and re-process, which only works while the period is unapproved.
 *
 * Everything about the employee here is a SNAPSHOT taken at processing time: a
 * raise in October does not change what September's payslip says.
 */
export interface EmployeePayrollRow extends EntityMeta {
  payrollPeriodId: ObjectId;
  period: string;
  employeeId: ObjectId;
  employeeCode: string;
  employeeName: string;
  departmentId?: ObjectId | null;
  positionId?: ObjectId | null;
  salaryType?: string;
  basicSalary: number;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  workedMinutes: number;
  overtimeMinutes: number;
  allowances: number;
  overtime: number;
  bonuses: number;
  deductions: number;
  advances: number;
  absenceDeduction: number;
  tax: number;
  grossSalary: number;
  /** MAY BE NEGATIVE — an advance instalment exceeding a short month of pay. */
  netSalary: number;
  advanceLines?: PayslipSourceLine[];
  deductionLines?: PayslipSourceLine[];
  notes?: string | null;
}

// ----- salary advances --------------------------------------------------------

export type AdvanceStatus = 'active' | 'settled' | 'suspended' | 'cancelled';

/**
 * Money paid ahead of payday and recovered in instalments.
 *
 * AN ADVANCE IS A SCHEDULE, NOT AN AMOUNT — which is why it is its own record
 * rather than a payroll input of type `advance`. An input belongs to one month;
 * an advance spans several, and something has to remember how much is left.
 */
export interface AdvanceRow extends SoftDeletable {
  code: string;
  employeeId: ObjectId;
  employee?: EmployeeRef | null;
  amount: number;
  date: string;
  installments: number;
  /** `amount / installments`, rounded to two decimals — derived. */
  installmentAmount: number;
  /** `YYYY-MM`. */
  startPeriod: string;
  /**
   * RECOMPUTED FROM COMMITTED PAYSLIPS, never decremented — a decrement applied
   * twice is silently wrong forever. "Committed" means an APPROVED or PAID
   * period: a run still processing is provisional, which is what makes
   * re-running a payroll safe. So this only drops at approval.
   */
  remainingAmount: number;
  advanceStatus: AdvanceStatus;
  reason?: string | null;
  notes?: string | null;
}

export interface AdvancePayload {
  employeeId: ObjectId;
  amount: number;
  date: string;
  installments?: number;
  startPeriod?: string;
  reason?: string;
  notes?: string;
}

/**
 * Terms freeze once any instalment has been recovered: amount, instalments and
 * start period are all refused from then on, and so is deleting. Those payslips
 * are frozen, and re-pricing the advance would leave the two disagreeing
 * permanently. To change the terms, cancel it and raise a new one for the rest.
 */
export function advanceTermsLocked(row: AdvanceRow): boolean {
  return row.remainingAmount < row.amount;
}

// ----- standing deductions ----------------------------------------------------

export type DeductionKind =
  | 'penalty'
  | 'recovery'
  | 'social_insurance'
  | 'subscription'
  | 'garnishment'
  | 'other';

export type DeductionStatus = 'active' | 'suspended' | 'completed' | 'cancelled';

/**
 * Money withheld from pay — once, or every month until told to stop.
 *
 * There is deliberately NO "number of occurrences": something recovered over a
 * fixed count with a running balance is an advance, which already has that
 * schedule.
 *
 * A one-off for THIS month goes in as a payroll input instead; this is for
 * anything recurring, or a one-off entered ahead of the month it belongs to.
 * Both are summed into the same figure on the payslip, so nothing is lost either
 * way — the rule of thumb is whether a clerk would otherwise re-type it monthly.
 */
export interface DeductionRow extends SoftDeletable {
  code: string;
  employeeId: ObjectId;
  employee?: EmployeeRef | null;
  kind: DeductionKind;
  /** Per period, and ALWAYS POSITIVE — the sign is in it being a deduction. */
  amount: number;
  date: string;
  startPeriod: string;
  /** `null` = open-ended. Periods compare as `YYYY-MM` strings, which sort. */
  endPeriod?: string | null;
  recurring: boolean;
  deductionStatus: DeductionStatus;
  reason?: string | null;
  notes?: string | null;
}

export interface DeductionPayload {
  employeeId: ObjectId;
  kind: DeductionKind;
  amount: number;
  date: string;
  startPeriod?: string;
  endPeriod?: string | null;
  recurring?: boolean;
  reason?: string;
  notes?: string;
}

// ----- employee documents -----------------------------------------------------

export type DocumentExpiryState = 'permanent' | 'valid' | 'expiring_soon' | 'expired';

/**
 * A paper held for an employee — id card, passport, residency, contract,
 * medical certificate, forklift licence — with expiry tracking.
 */
export interface EmployeeDocumentRow extends SoftDeletable {
  code: string;
  employeeId: ObjectId;
  employee?: EmployeeRef | null;
  documentType: string;
  documentNumber?: string | null;
  issueDate?: string | null;
  /** Absent for a document that never lapses — a birth certificate. */
  expiryDate?: string | null;
  issuedBy?: string | null;
  fileName?: string | null;
  fileMimeType?: string | null;
  fileSize?: number | null;
  /**
   * COMPUTED ON EVERY READ, never stored. A stored state would be correct the
   * moment it was written and silently wrong the next morning — something would
   * have to sweep the collection nightly, and the morning that job failed is the
   * morning an expired work permit reads as valid.
   */
  expiryState: DocumentExpiryState;
  /** Absent on a permanent document, negative once expired. */
  daysUntilExpiry?: number | null;
  hasFile: boolean;
  notes?: string | null;
}

export interface EmployeeDocumentPayload {
  employeeId: ObjectId;
  documentType: string;
  documentNumber?: string;
  issueDate?: string;
  /** Omit for a document that never expires. */
  expiryDate?: string | null;
  issuedBy?: string;
  notes?: string;
}

export interface EmployeeDocumentEnums {
  documentTypes: string[];
  expiryStates: DocumentExpiryState[];
  /** Which `FileStorage` driver is live — `local-disk` as shipped. */
  storageDriver?: string;
}

/** Expired AND expiring-soon in one call, most urgent first. */
export interface ExpiringDocuments {
  windowDays: number;
  expired: number;
  expiringSoon: number;
  rows: EmployeeDocumentRow[];
}

/** The tone an expiry state carries — only two of the four are a problem. */
export function expiryColor(
  state: DocumentExpiryState,
): 'success' | 'primary' | 'warning' | 'error' {
  if (state === 'expired') return 'error';
  if (state === 'expiring_soon') return 'warning';
  if (state === 'permanent') return 'primary';
  return 'success';
}

// ----- HR reports -------------------------------------------------------------

export interface HeadcountTotals {
  total: number;
  active: number;
  onLeave: number;
  suspended: number;
  terminated: number;
}

/**
 * TERMINATED PEOPLE ARE COUNTED in `total`, because "how many left this year" is
 * usually why this report is opened. Read `active` for the current crew.
 * Employees with no department appear under a null `departmentId`.
 */
export interface HeadcountRow extends HeadcountTotals {
  departmentId?: ObjectId | null;
  departmentName?: LocalizedText | null;
}

export interface HeadcountReport {
  totals: HeadcountTotals;
  rows: HeadcountRow[];
}

/**
 * Untaken leave — what an accountant asks for at year end, because unused
 * entitlement is something the factory still owes. `remainingDays` is the
 * liability.
 */
export interface LeaveLiabilityRow {
  employeeId?: ObjectId;
  /**
   * Both come from the populated balance, so both are null when the employee
   * behind a balance has since been deleted — a row worth showing rather than
   * dropping, because its days are still owed.
   */
  employeeCode?: string | null;
  employeeName?: string | null;
  /**
   * The type's localized name. The API sends it beside the code; this model
   * used to declare only the code, which is why the liability breakdown could
   * only ever have been labelled `ANNUAL` rather than «إجازة اعتيادية».
   */
  leaveType?: LocalizedText | null;
  leaveTypeCode?: string | null;
  entitledDays: number;
  usedDays: number;
  pendingDays: number;
  remainingDays: number;
}

export interface LeaveLiabilityReport {
  year: number;
  totals: {
    entitledDays: number;
    usedDays: number;
    pendingDays: number;
    remainingDays: number;
  };
  rows: LeaveLiabilityRow[];
}

/**
 * A month's payroll by cost centre, built from the PAYSLIPS rather than current
 * salaries — so it reports what was actually computed for that month, snapshots
 * and all. `deductions` is everything withheld together, because a cost-centre
 * view wants one figure rather than four.
 */
export interface PayrollByDepartmentRow {
  departmentId?: ObjectId | null;
  departmentName?: LocalizedText | null;
  employees: number;
  gross: number;
  net: number;
  deductions: number;
}

export interface PayrollByDepartmentReport {
  period: string;
  totals: { employees: number; gross: number; net: number; deductions: number };
  rows: PayrollByDepartmentRow[];
}

/** The HR landing screen, in one call. */
export interface HrDashboard {
  headcount: HeadcountTotals;
  documents: {
    expired: number;
    expiringSoon: number;
    /** The ten most pressing — everything not `valid`, soonest first. */
    urgent: EmployeeDocumentRow[];
  };
  leaveLiability: LeaveLiabilityReport['totals'];
  /** `null` when no period was asked for — the API does not guess at a month. */
  payroll: PayrollByDepartmentReport | null;
}

// ----- capture devices --------------------------------------------------------

/**
 * A terminal that pushes punches — a fingerprint reader, an RFID gate, a phone.
 *
 * This is the one part of the API a DEVICE talks to rather than a person, and
 * the device authenticates with a key rather than a JWT. That key grants exactly
 * one capability: pushing punches. It sets no principal and carries no
 * permissions, so a stolen key can write attendance and reach nothing else.
 */
export interface AttendanceDeviceRow extends SoftDeletable {
  /** What the terminal calls itself — the "device id" in its own setup. */
  deviceId: string;
  name: string;
  location?: string | null;
  notes?: string | null;
  isActive: boolean;
  /**
   * When the key was last ACCEPTED, which is not the same as when the device
   * last delivered anything — a terminal that authenticates and sends nothing is
   * a terminal with a problem, and the two fields are what make that visible.
   */
  lastSeenAt?: string | null;
  lastPunchAt?: string | null;

  /**
   * Where a ZKTeco terminal speaking iClock/ADMS got to, so it resumes rather
   * than resending its whole log after a server restart. Read-only.
   *
   * Its presence is what tells a wall terminal from a device registered against
   * the JSON gateway: only one that speaks ADMS has a stamp.
   */
  admsStamp?: string | null;

  /**
   * Which DIRECTION this device is.
   *
   * Set means the ERP fetches from it; absent means it pushes. The two are
   * mutually exclusive in practice and decide what the row may be offered —
   * *Pull* on a pushing terminal is a button that can only ever refuse.
   */
  pullProtocol?: AttendancePullProtocol | null;
  ipAddress?: string | null;
  port?: number | null;
  username?: string | null;
  /** When a pull last COMPLETED, which is not when it last brought anything. */
  lastPullAt?: string | null;
}

/**
 * The protocols the ERP can pull attendance over.
 *
 * One so far. It is an enum rather than a boolean because the second one is a
 * different vendor's HTTP, not a variation on this one.
 */
export type AttendancePullProtocol = 'hikvision_isapi';

/** What a terminal answers when asked what it is. `POST /:id/probe`. */
export interface AttendanceDeviceProbe {
  model?: string;
  serialNumber?: string;
  firmwareVersion?: string;
  /** The terminal's own wall clock, with no offset on it. */
  deviceTime?: string;
  deviceTimeZone?: string;
  /** Positive means the device is AHEAD of the server. */
  clockSkewMinutes?: number;
}

/**
 * The outcome of one pull.
 *
 * `events` and `total` are DIFFERENT NUMBERS and both belong on screen: the gap
 * is the attempts the reader rejected — fingers it did not recognise, which it
 * logs with no employee on them. Showing only `total` hides that people are
 * being turned away at the door.
 */
export interface AttendancePullResult {
  device: string;
  events: number;
  total: number;
  checkedIn: number;
  checkedOut: number;
  skipped: number;
  failed: number;
  clockSkewMinutes?: number;
  results: Array<{
    index: number;
    employeeRef: string;
    action: 'checked_in' | 'checked_out' | 'skipped' | 'failed';
    /** An i18n key, on `skipped` and `failed`. */
    message?: string;
  }>;
}

export interface AttendanceDevicePayload {
  deviceId: string;
  name: string;
  /**
   * OPTIONAL. Omit and the server mints 32 CSPRNG bytes and returns them once.
   * Supply it when the terminal already has a key that cannot be changed.
   */
  apiKey?: string;
  location?: string;
  notes?: string;

  // The pull side. Set on a terminal the ERP fetches from; left out on one
  // that pushes.
  pullProtocol?: AttendancePullProtocol;
  ipAddress?: string;
  port?: number;
  username?: string;
  /**
   * Write-only — no read ever returns it.
   *
   * **Sending an empty string means "unchanged"**, which is what makes the edit
   * form safe: it loads blank because the value cannot be read back, and a save
   * would otherwise erase a working credential every time somebody corrected a
   * typo in the name.
   */
  password?: string;
}

/**
 * `apiKey` is absent: rotating a credential is a decision, not a field edit, and
 * letting it ride along on an ordinary PATCH would mean a typo in the name could
 * silently change the key.
 */
export type AttendanceDeviceUpdate = Omit<AttendanceDevicePayload, 'apiKey'>;

/**
 * What create and rotate-key return.
 *
 * `apiKey` COMES BACK IN CLEAR EXACTLY ONCE — only its hash is stored, and it
 * never appears on any read. Whatever shows it has to be the thing that hands it
 * over, because there is no second chance to look it up.
 */
export interface AttendanceDeviceWithKey {
  device: AttendanceDeviceRow;
  apiKey: string;
}
