import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { catchError, throwError } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Datepicker, SaControl, ToastService } from '@space/ui';

import { MaintenanceOrdersApi } from '../data-access/maintenance.api';
import { MaintenanceOrderRow } from '../data-access/maintenance.models';

interface CompleteModalData {
  order: MaintenanceOrderRow;
}

/**
 * "Now", in the shape the datepicker round-trips — see the stoppage form's copy.
 *
 * `toISOString()` carries a `Z` the picker will not parse, and it throws on
 * open rather than degrading.
 */
function localNow(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  );
}

/**
 * Completing a work order — the point at which spare parts leave the store.
 *
 * ## Its own dialog, because it is not an edit
 *
 * It issues a stock movement and, with auto-posting on, writes to the books. It
 * needs `approve` rather than `update`, and the ledger is the step that can
 * fail — so a failure here leaves the order still open and still completable
 * rather than marked done with nothing behind it. The server does the steps in
 * that order; this dialog just has to report the failure honestly instead of
 * closing as if it had worked.
 *
 * ## The costs are keyed HERE, not on the create form
 *
 * Labour hours and a contractor's invoice are figures nobody has until the job
 * is finished. Asking for them when the order is raised means either a guess or
 * an empty field somebody never comes back to.
 *
 * ## The parts are listed one last time
 *
 * This is the last moment anybody sees the list before the stock moves, and an
 * issue from the wrong warehouse is corrected afterwards only by a reversing
 * movement. Showing them costs nothing and catches the mis-key.
 */
@Component({
  selector: 'app-complete-maintenance-modal',
  templateUrl: './complete-maintenance-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Datepicker,
    Btn,
    Badge,
    Alert,
  ],
})
export class CompleteMaintenanceModal {
  private readonly dialogRef = inject(DialogRef);
  private readonly api = inject(MaintenanceOrdersApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly order = signal<MaintenanceOrderRow>(
    inject<CompleteModalData>(DIALOG_DATA).order,
  );

  protected readonly busy = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected completedAt = signal<string | null>(localNow());
  protected labourHours = signal<number>(0);
  protected labourRate = signal<number>(0);
  protected externalCost = signal<number>(0);
  protected workPerformed = signal<string>('');

  constructor() {
    const order = this.order();
    this.labourHours.set(Number(order.labourHours ?? 0));
    this.labourRate.set(Number(order.labourRate ?? 0));
    this.externalCost.set(Number(order.externalCost ?? 0));
    this.workPerformed.set(order.workPerformed ?? '');
  }

  /** Whether anything will actually move. Most maintenance is time alone. */
  protected readonly hasParts = computed(() => (this.order().parts ?? []).length > 0);

  /**
   * Labour, previewed.
   *
   * The parts cost is deliberately absent from this preview: it comes from the
   * ledger at the moment of issue and is not knowable until then. Showing a
   * guess beside two real figures would be the "projection in a column of facts"
   * mistake.
   */
  protected readonly labourCost = computed(
    () =>
      Math.round(Number(this.labourHours()) * Number(this.labourRate()) * 100) / 100,
  );

  protected confirm(): void {
    this.busy.set(true);
    this.serverError.set(null);

    this.api
      .complete(this.order()._id, {
        ...(this.completedAt() ? { completedAt: this.completedAt()! } : {}),
        workPerformed: this.workPerformed().trim(),
        labourHours: Number(this.labourHours()) || 0,
        labourRate: Number(this.labourRate()) || 0,
        externalCost: Number(this.externalCost()) || 0,
      })
      .pipe(
        catchError((error: ApiError) => {
          this.busy.set(false);
          // Shown rather than swallowed: "insufficient stock" and "the
          // maintenance expense account is not mapped" are both answers
          // somebody can act on, and a closed dialog with a red toast loses
          // which line was the problem.
          this.serverError.set(
            error?.message ??
              this.transloco.translate('factory.maintenanceOrders.completeFailed'),
          );
          return throwError(() => error);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.busy.set(false);
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.maintenanceOrders.completed'),
          type: 'success',
        });
        this.dialogRef.close(true);
      });
  }

  protected close(): void {
    this.dialogRef.close(false);
  }
}
