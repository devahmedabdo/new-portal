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
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Paginated } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ModalService, provideModal } from '@space/ui-modal';
import { Alert, Badge, Btn, Card, Loading, ToastService, TooltipDirective } from '@space/ui';

import { ObjectId } from '../../../../core/models/erp.models';
import { PERM } from '../../../../core/permissions/perm-keys';
import { LeaveBalancesApi, LeaveRequestsApi } from '../../data-access/hr.api';
import { LeaveBalanceRow, LeaveRequestRow, LeaveRequestStatus } from '../../data-access/hr.models';
import { LeaveRequestFormModal } from '../../leaves/leave-request-form-modal';

/**
 * The leave card: what this person is owed this year, and every request behind
 * it.
 *
 * Two reads, because they answer two questions. `GET /leave-balances/employee/:id/:year`
 * is the card — one row per leave type, with entitled, used, pending and
 * remaining — and the requests are the list those figures are derived FROM.
 * Showing them together is what makes the card auditable: a remaining figure
 * nobody can trace is a number staff argue with.
 *
 * `usedDays` and `pendingDays` are derived server-side from the requests, never
 * typed. `recalculate` rebuilds them — offered as a plain refresh because it is
 * deterministic and does nothing when everything already agrees. It exists
 * because this installation runs without MongoDB transactions, so an approval
 * that failed half-way can leave the counters disagreeing with the requests.
 */
@Component({
  selector: 'app-employee-leave-tab',
  templateUrl: './employee-leave-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    RouterLink,
    LocalizedPipe,
    Card,
    Btn,
    Badge,
    Alert,
    Loading,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [...provideModal()],
})
export class EmployeeLeaveTab implements OnInit {
  readonly employeeId = input.required<ObjectId>();

  protected readonly PERM = PERM;
  protected readonly year = signal(new Date().getFullYear());

  protected readonly balances = signal<LeaveBalanceRow[]>([]);
  protected readonly requests = signal<Paginated<LeaveRequestRow> | null>(null);
  protected readonly loading = signal(true);
  protected readonly recalculating = signal<string | null>(null);

  private readonly balancesApi = inject(LeaveBalancesApi);
  private readonly requestsApi = inject(LeaveRequestsApi);
  private readonly modalService = inject(ModalService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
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

    this.balancesApi
      .card(this.employeeId(), this.year())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.balances.set(rows);
          this.loading.set(false);
        },
        error: () => {
          this.balances.set([]);
          this.loading.set(false);
        },
      });

    // Separate permission from balances, so it is a separate read that is
    // allowed to come back empty on its own.
    this.requestsApi
      .list({
        limit: 20,
        sort: { key: 'startDate', type: 'desc' },
        columns: { employeeId: this.employeeId() },
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => this.requests.set(page),
        error: () => this.requests.set(null),
      });
  }

  protected changeYear(delta: number): void {
    this.year.update((year) => year + delta);
    this.load();
  }

  /** Raise a request for this person — the picker arrives already answered. */
  protected addRequest(): void {
    const ref = this.modalService.open(
      LeaveRequestFormModal,
      { data: { value: 'new', employeeId: this.employeeId() } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (saved) this.load();
    });
  }

  /** Rebuild used and pending days from the requests. Idempotent. */
  protected recalculate(row: LeaveBalanceRow): void {
    this.recalculating.set(String(row._id));
    this.balancesApi
      .recalculate(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.recalculating.set(null);
          this.toaster.show({
            icon: 'reload',
            message: this.transloco.translate('factory.leaveBalances.recalculated'),
            type: 'success',
          });
          this.load();
        },
        error: () => this.recalculating.set(null),
      });
  }

  /** Matches the leave-requests page. */
  protected statusColor(status: LeaveRequestStatus): 'success' | 'primary' | 'warning' | 'neutral' {
    if (status === 'approved') return 'success';
    if (status === 'pending') return 'primary';
    if (status === 'rejected') return 'warning';
    return 'neutral';
  }
}
