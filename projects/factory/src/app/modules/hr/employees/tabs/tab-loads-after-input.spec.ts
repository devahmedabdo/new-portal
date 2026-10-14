import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import { EMPTY } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import {
  AttendanceApi,
  EmployeeDocumentsApi,
  EmployeePayrollsApi,
  LeaveBalancesApi,
  LeaveRequestsApi,
  ShiftAssignmentsApi,
} from '../../data-access/hr.api';
import { EmployeeAttendanceTab } from './employee-attendance-tab';
import { EmployeeDocumentsTab } from './employee-documents-tab';
import { EmployeeLeaveTab } from './employee-leave-tab';
import { EmployeePayrollTab } from './employee-payroll-tab';
import { EmployeeShiftsTab } from './employee-shifts-tab';

/**
 * Every profile tab reads `employeeId` — an `input.required` — to fetch its own
 * data, and each one first did it in its constructor, where a required input is
 * not yet readable. That is NG0950: the tab threw on open and the panel stayed
 * blank. The same mistake is pinned for the portal's renew form, which read a
 * signal input in a constructor and silently never prefilled.
 *
 * So what is asserted is narrow and is the thing that broke: each tab asks its
 * endpoint for the employee it was given. Every stub returns `EMPTY`, so no tab
 * leaves its loading state and the templates collapse to a spinner — this stays
 * a spec about lifecycle, not about markup.
 */
const EMPLOYEE_ID = '6a95ea17d7568dc0127e69a7';

interface TabCase {
  name: string;
  component: Type<unknown>;
  /** The API each tab calls, and the method the employee id must reach. */
  provide: unknown;
  method: string;
  /** A second API the tab also reads, held open so nothing resolves. */
  extra?: { provide: unknown; stub: Record<string, () => typeof EMPTY> };
}

const CASES: TabCase[] = [
  {
    name: 'documents',
    component: EmployeeDocumentsTab,
    provide: EmployeeDocumentsApi,
    method: 'forEmployee',
  },
  {
    name: 'shifts',
    component: EmployeeShiftsTab,
    provide: ShiftAssignmentsApi,
    method: 'timeline',
  },
  {
    name: 'attendance',
    component: EmployeeAttendanceTab,
    provide: AttendanceApi,
    method: 'byEmployee',
  },
  {
    name: 'leave',
    component: EmployeeLeaveTab,
    provide: LeaveBalancesApi,
    method: 'card',
    extra: { provide: LeaveRequestsApi, stub: { list: () => EMPTY } },
  },
  {
    name: 'payroll',
    component: EmployeePayrollTab,
    provide: EmployeePayrollsApi,
    method: 'forEmployee',
  },
];

describe('employee profile tabs', () => {
  for (const testCase of CASES) {
    it(`${testCase.name}: fetches for the employee once the input is bound`, () => {
      const calledWith: unknown[] = [];
      const stub = {
        [testCase.method]: (id: unknown) => {
          calledWith.push(id);
          return EMPTY;
        },
      };

      TestBed.configureTestingModule({
        imports: [
          testCase.component,
          TranslocoTestingModule.forRoot({ langs: { ar: {} } }),
        ],
        providers: [
          provideSpaceUiTesting(),
          { provide: testCase.provide, useValue: stub },
          { provide: ToastService, useValue: { show: () => undefined } },
          ...(testCase.extra
            ? [{ provide: testCase.extra.provide, useValue: testCase.extra.stub }]
            : []),
        ],
      });

      const fixture = TestBed.createComponent(testCase.component);
      fixture.componentRef.setInput('employeeId', EMPLOYEE_ID);
      fixture.detectChanges();

      expect(calledWith[0]).toBe(EMPLOYEE_ID);
    });
  }
});
