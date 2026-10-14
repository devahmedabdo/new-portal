import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ModalService, provideModal } from '@space/ui-modal';
import { Alert, Badge, Btn, Card, Loading } from '@space/ui';

import { ObjectId } from '../../../../core/models/erp.models';
import { PERM } from '../../../../core/permissions/perm-keys';
import { ShiftAssignmentsApi } from '../../data-access/hr.api';
import { ShiftAssignmentRow } from '../../data-access/hr.models';
import { ShiftAssignmentFormModal } from '../../shift-assignments/shift-assignment-form-modal';

/**
 * Which shift this person worked, and when — the dated timeline.
 *
 * This is the answer to "why was February scored against mornings when he is on
 * nights now". `ErpEmployee.shiftId` is only the CURRENT shift, kept for pickers;
 * the timeline is the source of truth for which pattern applied on any given
 * day, and attendance resolves each row through it.
 *
 * Read whole and unpaginated, newest period first, because a timeline with a
 * page two is a timeline nobody can read. The open-ended period — the one with
 * no `effectiveTo` — is the shift they are on now and is marked as such.
 */
@Component({
  selector: 'app-employee-shifts-tab',
  templateUrl: './employee-shifts-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    LocalizedPipe,
    Card,
    Btn,
    Badge,
    Alert,
    Loading,
    HasPermDirective,
  ],
  providers: [...provideModal()],
})
export class EmployeeShiftsTab implements OnInit {
  readonly employeeId = input.required<ObjectId>();

  protected readonly PERM = PERM;
  protected readonly rows = signal<ShiftAssignmentRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly api = inject(ShiftAssignmentsApi);
  private readonly modalService = inject(ModalService);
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
      .timeline(this.employeeId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.rows.set(rows);
          this.loading.set(false);
          this.loadFailed.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  /**
   * Move this person to another shift, or correct a period.
   *
   * A new period with no end date is a SUCCESSION and closes the running one
   * automatically; one with an end date is an insertion and truncates nothing.
   * The service enforces both, which is why this opens the same modal the
   * timeline page uses rather than editing anything itself.
   */
  protected add(): void {
    this.openForm('new');
  }

  protected edit(row: ShiftAssignmentRow): void {
    this.openForm(String(row._id));
  }

  private openForm(value: string): void {
    const ref = this.modalService.open(
      ShiftAssignmentFormModal,
      { data: { value, employeeId: this.employeeId() } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (saved) this.load();
    });
  }
}
