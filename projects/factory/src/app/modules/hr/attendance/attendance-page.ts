import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { FilterRange } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Badge,
  Btn,
  Option,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import {
  DataTable,
  DateRangeFilter,
  presetRange,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { AttendanceApi } from '../data-access/hr.api';
import {
  AttendanceEnums,
  AttendanceRow,
  attendanceMarks,
  isWorkedStatus,
  splitMinutes,
} from '../data-access/hr.models';
import { AttendanceFormModal } from './attendance-form-modal';
import { PunchModal } from './punch-modal';

/**
 * An attendance list without a date range is unbounded, so the page RESTS on
 * the current month: this table is read a payroll period at a time, and the
 * alternative is a first page that means nothing and a count that grows
 * forever.
 *
 * ## It is the PRESET's range, not a month computed here
 *
 * `presetRange('thisMonth')` is what the funnel's own "this month" pill emits,
 * so the resting value and the pill are the same value — the pill shows as
 * active on open, and picking it is correctly recognised as "back to where the
 * list rests" rather than as a period somebody chose. A locally computed
 * `yyyy-MM-dd` pair would differ from it in both precision and end bound, and
 * the two would disagree while looking identical on screen.
 *
 * ## It is declared, not bolted onto the request
 *
 * `setFilterDefault` + a commit on a clean open — see the constructor. It used
 * to be added inside `fetch()`, after the store had built the query, which put
 * the range on the wire without the store knowing, and that is three visible
 * bugs at once:
 *
 * - the date field in the funnel menu sat **empty** while the list was in fact
 *   restricted to this month, so the screen and the data disagreed;
 * - clearing the date changed nothing — the next fetch put it straight back,
 *   with the control still blank, which reads as a filter that does not work;
 * - `hasAnyFilter()` saw no filter, so a month with no rows showed the "no
 *   attendance recorded yet, add one" empty state instead of "nothing matches",
 *   inviting somebody to create a row that already exists in another month.
 */
function monthDefault(): FilterRange {
  return presetRange('thisMonth');
}

/**
 * Attendance (`/hr/attendance`) — who turned up, when, and how that scored.
 *
 * The four minute counts are the server's: lateness, early leaving, worked and
 * overtime minutes are all derived against the shift that applied on the date,
 * and there is no way for this screen to award its own. It shows them and lets
 * a clerk correct the facts underneath — the status and the two times.
 *
 * LATENESS IS NOT A STATUS. The badges on a row are read off the numbers, so a
 * day can be late, short AND over its hours at once — which is exactly what a
 * single enum value could never have said.
 */
@Component({
  selector: 'app-attendance-page',
  templateUrl: './attendance-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    DateRangeFilter,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<AttendanceRow>({
      fetch: (query) => inject(AttendanceApi).list(query),

      headerKeys: [
        { key: 'date', labelKey: 'factory.attendance.fields.date', fixed: true },
        { key: 'employee', labelKey: 'factory.hr.fields.employee' },
        { key: 'attendanceStatus', labelKey: 'factory.attendance.fields.status' },
        { key: 'checkIn', labelKey: 'factory.attendance.fields.checkIn' },
        { key: 'checkOut', labelKey: 'factory.attendance.fields.checkOut' },
        { key: 'worked', labelKey: 'factory.attendance.fields.worked' },
        { key: 'marks', labelKey: 'factory.attendance.fields.marks' },
        { key: 'shift', labelKey: 'factory.hr.fields.shift', hideable: true },
        { key: 'source', labelKey: 'factory.attendance.fields.source', hideable: true },
        { key: 'notes', labelKey: 'factory.common.fields.notes', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // The endpoint searches `notes` only — saying so stops somebody typing a
      // name into it and concluding the list is broken.
      search: { placeholder: 'factory.attendance.searchPlaceholder' },
      filter: { active: true, columns: ['employeeId', 'attendanceStatus', 'shiftId', 'date'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.attendance.emptyTitle',
          descriptionKey: 'factory.attendance.emptyHint',
          actions: [
            {
              labelKey: 'factory.attendance.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.attendanceCreate,
              run: () => inject(ModalRouteService).openParam('attendance', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.attendance.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class AttendancePage {
  protected readonly PERM = PERM;
  protected readonly marks = attendanceMarks;
  protected readonly worked = isWorkedStatus;
  protected readonly split = splitMinutes;

  protected readonly enums = signal<AttendanceEnums>({
    statuses: [],
    sources: [],
    registeredSources: [],
  });

  private readonly api = inject(AttendanceApi);
  private readonly store = injectDataTable<AttendanceRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly attendanceRoute = injectModalHost().bind({
    param: 'attendance',
    open: (value: unknown) => {
      const ref = this.modalService.open(AttendanceFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    /*
     * The month the list RESTS on. Declared, so the store owns it: the picker
     * shows it, the URL carries it, Reset returns to it, and the funnel badge
     * stays clear until somebody chooses a different period.
     *
     * Declared BEFORE the check below, so reopening the URL this default wrote
     * is read as the resting state rather than as a period somebody picked.
     */
    const month = monthDefault();
    this.store.setFilterDefault('date', 'range-date', month);

    /*
     * Applied only on a clean open. A link that already carries a period,
     * another filter or a search is left exactly as it was shared — narrowing
     * it to this month would drop the very rows the link was sent for.
     */
    if (!this.store.filtered()) {
      this.store.setFilter('date', 'range-date', month);
      this.store.commitFilters();
    }
  }

  /**
   * The live path — a clerk fixing a missed punch, or standing in for the wall
   * terminal that has not been installed yet.
   *
   * The list is re-read on success because the punch may not have landed on the
   * day it was made: a night shift's clock-out files against the day the shift
   * started, so guessing which row changed would be wrong exactly when it
   * matters.
   */
  protected punch(direction: 'in' | 'out'): void {
    const ref = this.modalService.open(PunchModal, { data: { direction } }, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((recorded) => {
      if (recorded) this.store.revalidate();
    });
  }

  /** The tone a day's status carries — worked days read as good news. */
  protected statusColor(status: string): 'success' | 'primary' | 'warning' | 'neutral' {
    if (status === 'present') return 'success';
    if (status === 'half_day') return 'primary';
    if (status === 'absent') return 'warning';
    return 'neutral';
  }

  protected remove(row: AttendanceRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.attendance.deleteTitle',
        messageKey: 'factory.attendance.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.attendance.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
