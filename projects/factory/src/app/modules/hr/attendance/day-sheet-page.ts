import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormGroup, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Observable, forkJoin, map, of, switchMap } from 'rxjs';
import { Paginated } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import {
  Alert,
  Badge,
  Btn,
  Datepicker,
  Icon,
  Kpi,
  Option,
  SaControl,
  Select,
  ToastService,
} from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { FilterPanel } from '../../../shared/filter-panel/filter-panel';
import { AttendanceApi, EmployeesApi } from '../data-access/hr.api';
import {
  AttendanceEnums,
  AttendanceStatus,
  DaySheetOutcome,
  DaySheetRecord,
  EmployeeRow,
  isWorkedStatus,
} from '../data-access/hr.models';

/** The endpoint takes 1–500 lines; the crew is loaded up to that same ceiling. */
const MAX_ROWS = 500;
/** The API's own per-request ceiling — `MAX_LIMIT` in the shared repository. */
const PAGE_SIZE = 100;

/** A date as `yyyy-MM-dd`, in local time — the shape the date field carries. */
function iso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

/**
 * The two days a sheet is nearly always for. Offered as chips rather than as a
 * default value: a sheet that arrives with today already filled in is a sheet
 * that can be posted to the wrong day without anybody having chosen one, which
 * is the single thing this screen exists to prevent.
 */
const DAY_SHORTCUTS = ['today', 'yesterday'] as const;

type DayShortcut = (typeof DAY_SHORTCUTS)[number];

function shortcutDate(shortcut: DayShortcut): string {
  const date = new Date();
  if (shortcut === 'yesterday') date.setDate(date.getDate() - 1);
  return iso(date);
}

interface RowState {
  employee: EmployeeRow;
  outcome?: DaySheetOutcome;
}

/**
 * The day sheet (`/hr/attendance/day-sheet`) — one date, the whole crew, one
 * submission.
 *
 * This is how a clerk actually works, and it is a different screen from the
 * attendance list on purpose: the list is for reading and correcting single
 * days, this is for entering a shift's worth of them at once. The DATE IS
 * ENTERED ONCE, at the top — that is what makes it a day sheet rather than a
 * batch of unrelated rows, and it is why no line can land on the wrong day.
 *
 * IT IS NOT ALL-OR-NOTHING, and the screen is built around that. A sheet of
 * eighty lines must not lose seventy-nine because one person had no shift
 * assigned, so the server scores each line on its own and reports the failures
 * per row. Those rows keep their values and are marked in place; the clerk
 * fixes them and posts the sheet again. RE-POSTING IS SAFE — a line for a day
 * already recorded comes back `updated`, which is the same operation from the
 * clerk's point of view.
 */
@Component({
  selector: 'app-day-sheet-page',
  templateUrl: './day-sheet-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    Datepicker,
    Select,
    Option,
    SaControl,
    Btn,
    Badge,
    Alert,
    Icon,
    Kpi,
    HasPermDirective,
    FilterPanel,
  ],
})
export class DaySheetPage {
  protected readonly PERM = PERM;
  protected readonly worked = isWorkedStatus;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(AttendanceApi);
  private readonly employees = inject(EmployeesApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<AttendanceEnums>({
    statuses: [],
    sources: [],
    registeredSources: [],
  });

  /** The sheet's header: the one date every line lands on, plus how to narrow the crew. */
  protected readonly header = this.fb.group({
    date: this.fb.control(''),
    departmentId: this.fb.control<ObjectId | null>(null),
    shiftId: this.fb.control<ObjectId | null>(null),
  });

  protected readonly shortcuts = DAY_SHORTCUTS;

  /**
   * The header values as a signal. A reactive form is not one, and the panel's
   * count, the chosen day chip and the disabled Reset all read from it.
   */
  private readonly headerValue = signal(this.header.getRawValue());

  /** The day chip to show as chosen, when the date happens to be one of them. */
  protected readonly activeShortcut = computed<DayShortcut | null>(() => {
    const date = String(this.headerValue().date ?? '').slice(0, 10);
    return DAY_SHORTCUTS.find((shortcut) => shortcutDate(shortcut) === date) ?? null;
  });

  /**
   * How much the crew is narrowed by. THE DATE IS NOT COUNTED — it is what the
   * sheet is, not a filter on it.
   */
  protected readonly applied = computed(() => {
    const { departmentId, shiftId } = this.headerValue();
    return (departmentId ? 1 : 0) + (shiftId ? 1 : 0);
  });

  protected readonly rows = this.fb.array<FormGroup>([]);

  protected readonly state = signal<RowState[]>([]);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  /** Set when the crew is larger than one sheet can carry — see `loadCrew`. */
  protected readonly truncated = signal(false);
  protected readonly result = signal<{ created: number; updated: number; failed: number } | null>(
    null,
  );

  protected readonly canSubmit = computed(
    () => this.state().length > 0 && !!this.header.controls.date.value && !this.saving(),
  );

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.header.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.headerValue.set(this.header.getRawValue()));
  }

  protected pickDay(shortcut: DayShortcut): void {
    this.header.patchValue({ date: shortcutDate(shortcut) });
  }

  /**
   * The row's own classes, built here rather than as `[class.…]` bindings: the
   * refused tint needs a `dark:` sibling, and a class name with a colon in it
   * is not something a class binding can name.
   */
  protected rowClasses(row: { outcome?: DaySheetOutcome }): string {
    const base = 'border-t border-edge align-top';
    return row.outcome?.action === 'failed' ? `${base} bg-error-50 dark:bg-error-950` : base;
  }

  /** Widen the sheet back to the whole crew. The date is left alone. */
  protected resetScope(): void {
    this.header.patchValue({ departmentId: null, shiftId: null });
  }

  /**
   * Pull the crew for the chosen scope.
   *
   * Paged rather than fetched in one call: the API caps a page at 100 rows, so
   * a department of 180 would otherwise arrive silently truncated — a day sheet
   * missing sixty people looks exactly like a day sheet, which is the worst
   * possible failure here. Past `MAX_ROWS` the sheet says so instead of
   * pretending, because that is the endpoint's own ceiling.
   */
  protected loadCrew(): void {
    this.loading.set(true);
    this.result.set(null);
    this.truncated.set(false);

    const columns: Record<string, string> = {};
    const { departmentId, shiftId } = this.header.getRawValue();
    if (departmentId) columns['departmentId'] = departmentId;
    if (shiftId) columns['shiftId'] = shiftId;

    const page = (n: number): Observable<Paginated<EmployeeRow>> =>
      this.employees.list({ page: n, limit: PAGE_SIZE, columns });

    page(1)
      .pipe(
        switchMap((first) => {
          const total =
            first.pagination?.mode === 'full' ? first.pagination.total : first.items.length;
          const wanted = Math.min(total, MAX_ROWS);
          this.truncated.set(total > MAX_ROWS);

          const pages = Math.ceil(wanted / PAGE_SIZE);
          if (pages <= 1) return of(first.items.slice(0, wanted));

          const rest = Array.from({ length: pages - 1 }, (_, i) => page(i + 2));
          return forkJoin(rest).pipe(
            map((more) =>
              [first.items, ...more.map((p) => p.items)].flat().slice(0, wanted),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (crew) => {
          this.buildRows(crew);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  private buildRows(crew: EmployeeRow[]): void {
    this.rows.clear();
    for (const _ of crew) {
      this.rows.push(
        this.fb.group({
          // `present` is the default because it is the answer for most of the
          // crew on most days; the clerk marks the exceptions.
          attendanceStatus: this.fb.control<AttendanceStatus>('present'),
          checkIn: this.fb.control(''),
          checkOut: this.fb.control(''),
          notes: this.fb.control(''),
        }),
      );
    }
    this.state.set(crew.map((employee) => ({ employee })));
  }

  /** Set every line to one status — the common opener for a normal shift. */
  protected markAll(status: AttendanceStatus): void {
    for (const group of this.rows.controls) {
      group.get('attendanceStatus')?.setValue(status);
      if (!isWorkedStatus(status)) {
        group.get('checkIn')?.setValue('');
        group.get('checkOut')?.setValue('');
      }
    }
  }

  /** Clear a line's times when it stops being a worked day — the server would anyway. */
  protected onStatusChange(index: number): void {
    const group = this.rows.at(index);
    if (isWorkedStatus(group.get('attendanceStatus')?.value as AttendanceStatus)) return;
    group.get('checkIn')?.setValue('');
    group.get('checkOut')?.setValue('');
  }

  protected submit(): void {
    const date = String(this.header.controls.date.value ?? '').slice(0, 10);
    if (!date || !this.state().length) return;

    const records: DaySheetRecord[] = this.state().map((row, index) => {
      const value = this.rows.at(index).getRawValue() as {
        attendanceStatus: AttendanceStatus;
        checkIn: string;
        checkOut: string;
        notes: string;
      };
      const keepsTimes = isWorkedStatus(value.attendanceStatus);
      return {
        employeeId: row.employee._id,
        attendanceStatus: value.attendanceStatus,
        checkIn: keepsTimes ? value.checkIn.trim() || null : null,
        checkOut: keepsTimes ? value.checkOut.trim() || null : null,
        notes: value.notes.trim(),
      };
    });

    this.saving.set(true);
    this.api
      .recordDay(date, records)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          this.result.set({ created: res.created, updated: res.updated, failed: res.failed });

          // Outcomes are attached by index, so a failed line keeps the values
          // the clerk typed and is marked where it sits.
          const byIndex = new Map(res.results.map((r) => [r.index, r]));
          this.state.update((rows) =>
            rows.map((row, index) => ({ ...row, outcome: byIndex.get(index) })),
          );

          this.toaster.show({
            icon: res.failed ? 'circle-error' : 'check-mark',
            message: this.transloco.translate(
              res.failed ? 'factory.daySheet.savedWithFailures' : 'factory.daySheet.saved',
              { created: res.created, updated: res.updated, failed: res.failed },
            ),
            type: res.failed ? 'warning' : 'success',
          });
        },
        error: () => this.saving.set(false),
      });
  }

  /**
   * A failed line's reason.
   *
   * `message` is an i18n key rather than translated text — unlike the error
   * envelope's — so it goes through transloco. An unrecognised key falls back
   * to a generic reason instead of printing `exceptions.somethingNew` at a
   * clerk.
   */
  protected reason(outcome: DaySheetOutcome | undefined): string {
    if (!outcome?.message) return '';
    const translated = this.transloco.translate(outcome.message);
    return translated === outcome.message
      ? this.transloco.translate('factory.daySheet.unknownReason')
      : translated;
  }
}
