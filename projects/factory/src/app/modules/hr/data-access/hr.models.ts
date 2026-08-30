import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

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
