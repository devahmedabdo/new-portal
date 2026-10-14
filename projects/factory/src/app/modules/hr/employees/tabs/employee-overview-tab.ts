import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Alert, Card } from '@space/ui';

import { EmployeeRow } from '../../data-access/hr.models';

/**
 * Everything the employee record itself holds, read-only.
 *
 * It takes the record as an INPUT rather than fetching it: the shell has already
 * read it for the header, and a second call for the same document would be a
 * second answer that can differ from the one on screen.
 *
 * Salary sits here with no extra gate because the record carries it and the API
 * returns it to anyone holding `erp_employees:view` — which is precisely why a
 * factory grants that code to fewer people than the rest of HR. Hiding the
 * figure in the UI while the payload contains it would be theatre.
 */
@Component({
  selector: 'app-employee-overview-tab',
  templateUrl: './employee-overview-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, DecimalPipe, LocalizedPipe, Card, Alert],
})
export class EmployeeOverviewTab {
  readonly employee = input.required<EmployeeRow>();
  /** Read separately by the shell — the API does not populate `managerId`. */
  readonly manager = input<EmployeeRow | null>(null);
}
