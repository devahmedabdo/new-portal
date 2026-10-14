import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, Datepicker, Kpi, Option, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { FilterPanel } from '../../../shared/filter-panel/filter-panel';
import { AttendanceApi } from '../data-access/hr.api';
import { AttendanceSummaryRow, splitMinutes } from '../data-access/hr.models';

/** A date as `yyyy-MM-dd`, in local time — the shape both the field and the API take. */
function iso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

/**
 * The ranges worth one click. A month is the payroll period, and the two rolling
 * windows are what a supervisor checks between runs — typing four dates to see
 * last week is the kind of friction that stops anybody looking.
 */
export type RangePreset = 'thisMonth' | 'lastMonth' | 'last7' | 'last30';

const PRESETS: readonly RangePreset[] = ['thisMonth', 'lastMonth', 'last7', 'last30'];

function range(preset: RangePreset): { from: string; to: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  switch (preset) {
    case 'thisMonth':
      return { from: iso(new Date(year, month, 1)), to: iso(new Date(year, month + 1, 0)) };
    case 'lastMonth':
      return { from: iso(new Date(year, month - 1, 1)), to: iso(new Date(year, month, 0)) };
    // Inclusive of today, so "last 7 days" is seven days of attendance and not
    // eight — the API counts both ends of the range.
    case 'last7':
      return { from: iso(new Date(year, month, now.getDate() - 6)), to: iso(now) };
    case 'last30':
      return { from: iso(new Date(year, month, now.getDate() - 29)), to: iso(now) };
  }
}

/** The first and last day of the current month, as `yyyy-MM-dd`. */
function thisMonth(): { from: string; to: string } {
  return range('thisMonth');
}

/**
 * Attendance summary (`/hr/attendance/summary`) — per-employee totals over a
 * range. This is the ATTENDANCE HALF of a payroll run; the money half lives in
 * payroll inputs.
 *
 * `from` and `to` are required and inclusive, which is why this is a report
 * screen with an explicit Run rather than a list that loads on open: without a
 * range the question has no answer.
 *
 * AN EMPLOYEE WITH NO RECORDS IN THE RANGE DOES NOT APPEAR AT ALL. The rows
 * come from the attendance that exists, not from the headcount — so a short
 * table means days are missing, not that nobody worked. The screen says so,
 * because reading it the other way is how somebody gets paid for nothing or
 * not at all.
 */
@Component({
  selector: 'app-attendance-summary-page',
  templateUrl: './attendance-summary-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    Datepicker,
    Select,
    Option,
    Btn,
    Alert,
    Kpi,
    FilterPanel,
  ],
})
export class AttendanceSummaryPage {
  protected readonly split = splitMinutes;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(AttendanceApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(false);
  protected readonly rows = signal<AttendanceSummaryRow[] | null>(null);

  protected readonly filters = this.fb.group({
    from: this.fb.control(thisMonth().from),
    to: this.fb.control(thisMonth().to),
    // What the one picker carries. `from`/`to` remain the query's fields and
    // the presets' comparison; this control writes them.
    range: this.fb.control<{ from: string; to: string }>(thisMonth()),
    departmentId: this.fb.control<ObjectId | null>(null),
    employeeId: this.fb.control<ObjectId | null>(null),
  });

  protected readonly presets = PRESETS;

  /**
   * The filter values as a signal. A reactive form is not one, and the panel's
   * count, the highlighted preset and the disabled Reset all read from it —
   * none of which the template can derive from the form itself under OnPush.
   */
  private readonly value = signal(this.filters.getRawValue());

  /** The preset the current range happens to be, so one chip can read as chosen. */
  protected readonly activePreset = computed<RangePreset | null>(() => {
    const { from, to } = this.value();
    return (
      this.presets.find((preset) => {
        const dates = range(preset);
        return dates.from === from?.slice(0, 10) && dates.to === to?.slice(0, 10);
      }) ?? null
    );
  });

  /**
   * How many filters are set to something other than their default. A report
   * that comes back short has to say whether that is the data or the filters.
   */
  protected readonly applied = computed(() => {
    const { departmentId, employeeId } = this.value();
    let count = 0;
    if (this.activePreset() !== 'thisMonth') count += 1;
    if (departmentId) count += 1;
    if (employeeId) count += 1;
    return count;
  });

  constructor() {
    this.filters.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.value.set(this.filters.getRawValue()));

    /*
     * The picker's value, spread onto the two fields the report is run with.
     * `emitEvent: false` because this is the same change arriving a second
     * time — without it the form would loop through its own valueChanges.
     */
    this.filters
      .get('range')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value: any) => {
        if (!value?.from || !value?.to) return;
        this.filters.patchValue(
          { from: value.from, to: value.to },
          { emitEvent: false },
        );
        this.value.set(this.filters.getRawValue());
      });
  }

  protected applyPreset(preset: RangePreset): void {
    const dates = range(preset);
    this.filters.patchValue({ ...dates, range: dates });
  }

  /** Back to this month, everybody, every department. */
  protected reset(): void {
    this.filters.reset({
      ...thisMonth(),
      range: thisMonth(),
      departmentId: null,
      employeeId: null,
    });
  }

  /** Column totals — what a payroll clerk actually reconciles against. */
  protected readonly totals = computed(() => {
    const rows = this.rows() ?? [];
    return rows.reduce(
      (sum, row) => ({
        days: sum.days + row.days,
        presentDays: sum.presentDays + row.presentDays,
        halfDays: sum.halfDays + row.halfDays,
        absentDays: sum.absentDays + row.absentDays,
        leaveDays: sum.leaveDays + row.leaveDays,
        workedMinutes: sum.workedMinutes + row.workedMinutes,
        overtimeMinutes: sum.overtimeMinutes + row.overtimeMinutes,
        lateMinutes: sum.lateMinutes + row.lateMinutes,
        earlyLeaveMinutes: sum.earlyLeaveMinutes + row.earlyLeaveMinutes,
      }),
      {
        days: 0,
        presentDays: 0,
        halfDays: 0,
        absentDays: 0,
        leaveDays: 0,
        workedMinutes: 0,
        overtimeMinutes: 0,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
      },
    );
  });

  protected run(): void {
    const { from, to, departmentId, employeeId } = this.filters.getRawValue();
    if (!from || !to) return;

    this.loading.set(true);
    this.api
      // `employeeId` wins if both are set — the server's rule, and the client
      // sends only one so the request says exactly one thing.
      .summary(from.slice(0, 10), to.slice(0, 10), {
        employeeId: employeeId ?? undefined,
        departmentId: departmentId ?? undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summary) => {
          this.rows.set(summary.rows ?? []);
          this.loading.set(false);
        },
        error: () => {
          this.rows.set([]);
          this.loading.set(false);
        },
      });
  }
}
