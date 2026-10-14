import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Paginated } from '@space/core-http';
import { Alert, Badge, Btn, Card, Loading } from '@space/ui';

import { ObjectId } from '../../../../core/models/erp.models';
import { PERM } from '../../../../core/permissions/perm-keys';
import { AttendanceApi } from '../../data-access/hr.api';
import { AttendanceRow } from '../../data-access/hr.models';

/** Minutes as `1h 25m`, which is how a supervisor reads a shift. */
function hoursLabel(minutes?: number): string {
  const value = Math.max(0, Math.round(minutes ?? 0));
  if (!value) return '—';
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  return hours ? `${hours}h${rest ? ` ${rest}m` : ''}` : `${rest}m`;
}

/**
 * This person's recent days.
 *
 * The list endpoint filtered by employee rather than a screen of its own: the
 * module's own page owns the day sheet, the punch import and the corrections,
 * and duplicating those here would be a second attendance editor to keep in
 * step. What a profile needs is the record — was he here, was he late, did he
 * stay over — with a link out to the module for anything that changes it.
 *
 * NOTE `late` AND `early_leave` ARE NOT STATUSES. Lateness is minutes on a day
 * that was worked; a day can be both late and short, which one enum value could
 * not say. The badge here is the status, and the minutes are their own columns.
 */
@Component({
  selector: 'app-employee-attendance-tab',
  templateUrl: './employee-attendance-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, RouterLink, Card, Btn, Badge, Alert, Loading],
})
export class EmployeeAttendanceTab implements OnInit {
  readonly employeeId = input.required<ObjectId>();

  protected readonly PERM = PERM;
  protected readonly hoursLabel = hoursLabel;

  protected readonly page = signal<Paginated<AttendanceRow> | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  /** What the month adds up to, from the rows actually on screen. */
  protected readonly totals = computed(() => {
    const rows = this.page()?.items ?? [];
    return rows.reduce(
      (acc, row) => ({
        present: acc.present + (row.attendanceStatus === 'present' ? 1 : 0),
        absent: acc.absent + (row.attendanceStatus === 'absent' ? 1 : 0),
        onLeave: acc.onLeave + (row.attendanceStatus === 'on_leave' ? 1 : 0),
        late: acc.late + (row.lateMinutes ?? 0),
        overtime: acc.overtime + (row.overtimeMinutes ?? 0),
      }),
      { present: 0, absent: 0, onLeave: 0, late: 0, overtime: 0 },
    );
  });

  private readonly api = inject(AttendanceApi);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Loaded here rather than in the constructor: `employeeId` is an
   * `input.required`, and a required input is not readable while the component
   * is being constructed (NG0950). `ngOnInit` is the first hook that runs with
   * the inputs bound.
   *
   * Runs once per opening: `render_if_active` builds a tab's body when it is
   * opened and discards it when another tab is, so reopening this one fetches
   * again — which is what makes the panel show current data rather than
   * whatever it held when the profile was first loaded.
   */
  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      // A month's worth, newest first. The documented query is sent as-is; the
      // server owns the paging.
      .byEmployee(this.employeeId(), { limit: 31, sort: { key: 'date', type: 'desc' } })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.page.set(page);
          this.loading.set(false);
          this.loadFailed.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  /** Matches the attendance page, so a status reads the same on both screens. */
  protected statusColor(status: string): 'success' | 'primary' | 'warning' | 'neutral' {
    if (status === 'present') return 'success';
    if (status === 'half_day') return 'primary';
    if (status === 'absent') return 'warning';
    return 'neutral';
  }
}
