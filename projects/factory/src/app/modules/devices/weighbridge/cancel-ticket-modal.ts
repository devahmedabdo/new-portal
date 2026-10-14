import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, SaControl } from '@space/ui';

import { WeighingTicketsApi } from '../data-access/devices.api';
import { WeighingTicketRow } from '../data-access/devices.models';

interface CancelModalData {
  ticket: WeighingTicketRow;
}

/**
 * Call a weighing off — with a reason, which is the whole point of this modal.
 *
 * ## A confirm dialog would not do
 *
 * `ConfirmOptions` has no input field, and the server REQUIRES a reason. Wiring
 * a confirm to it would mean sending a placeholder to satisfy the check, which
 * defeats the reason it exists: a gate log full of "cancelled" with no why is
 * one nobody can audit.
 *
 * ## Cancelling is not deleting, and this says so
 *
 * The ticket stays. It is a record that a truck arrived and something went
 * wrong — a driver who left without the second weighing, a load refused at the
 * gate — and that record is the useful part. A cancelled ticket drops out of
 * every total, which is the source-document rule; deleting it would hide the
 * visit ever happened.
 */
@Component({
  selector: 'app-cancel-ticket-modal',
  templateUrl: './cancel-ticket-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, ModalShell, SaControl, Alert, Btn],
})
export class CancelTicketModal {
  private readonly data = inject<CancelModalData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly api = inject(WeighingTicketsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly ticket = this.data.ticket;

  protected reason = '';
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected submit(): void {
    const reason = this.reason.trim();
    // Guarded here as well as server-side: the button is disabled without one,
    // and a blank must never reach the API to be refused.
    if (!reason || this.saving()) return;

    this.saving.set(true);
    this.serverError.set(null);

    this.api
      .cancel(this.ticket._id, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.dialogRef.close(true);
        },
        error: (error: any) => {
          this.saving.set(false);
          /*
           * The server's message, verbatim.
           *
           * A ticket already consumed by a goods receipt or a despatch cannot
           * be cancelled — the figure has reached the ledger and the correction
           * belongs there — and that is a different instruction from "it is
           * already cancelled". A generic failure notice loses the difference.
           */
          this.serverError.set(error?.error?.message ?? null);
        },
      });
  }

  protected close(): void {
    this.dialogRef.close(false);
  }
}
