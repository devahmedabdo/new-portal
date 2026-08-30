import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space-core-http';

import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import {
  DepartmentPayload,
  DepartmentRow,
  EmployeeEnums,
  EmployeeLookup,
  EmployeePayload,
  EmployeeRow,
  OrgLookup,
  PositionPayload,
  PositionRow,
  SectionPayload,
  SectionRow,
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
}
