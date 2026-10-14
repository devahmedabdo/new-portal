import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import {
  Alert,
  Btn,
  Datepicker,
  SaControl,
  ToastService,
} from '@space/ui';

import { JournalEntriesApi } from '../data-access/accounting.api';
import { JournalEntryRow, ReversePayload } from '../data-access/accounting.models';

interface ReverseData {
  entry: JournalEntryRow;
}

/**
 * Reverse a posted entry.
 *
 * ## Why this is a form and not a confirmation
 *
 * Two things about a reversal are decisions, not defaults.
 *
 * **The date.** It defaults to **today**, not to the original's date: the mistake
 * was found today, and back-dating a correction into a month that has already
 * been reported changes a figure that has gone out of the building. A user may
 * still set one — and it goes through the same period lock as any other entry,
 * so a date inside a closed month is refused.
 *
 * **The description.** The server writes `Reversal of JV-000xx` when none is
 * given, which is accurate and says nothing. *Why* it was reversed is the part
 * an auditor reads, so the field is offered with the reason prompt in its hint.
 *
 * The modal also states what will happen, because it is not undo: **both rows
 * stay in the books**. That is the point — an accounting record is what was
 * reported, and "this was wrong, here is the correction" is the honest version.
 */
@Component({
  selector: 'app-reverse-entry-modal',
  templateUrl: './reverse-entry-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LocalizedPipe,
    ReactiveFormsModule,
    TranslocoDirective,
    DecimalPipe,
    ModalShell,
    SaControl,
    Datepicker,
    Btn,
    Alert,
  ],
})
export class ReverseEntryModal {
  protected readonly entry = inject<ReverseData>(DIALOG_DATA).entry;
  protected readonly busy = signal(false);

  private readonly api = inject(JournalEntriesApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = inject(NonNullableFormBuilder).group({
    // Today, not the original's date — see the class note.
    date: new Date().toISOString().slice(0, 10),
    description: '',
  });

  protected submit(): void {
    if (this.busy()) return;
    this.busy.set(true);

    const value = this.form.getRawValue();
    const payload: ReversePayload = {};
    if (value.date) payload.date = value.date;
    if (value.description?.trim()) payload.description = value.description.trim();

    this.api
      .reverse(this.entry._id, payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (reversal) => {
          this.busy.set(false);
          this.toaster.show({
            icon: 'reload',
            message: this.transloco.translate('factory.journal.reversed', {
              code: reversal.code,
            }),
            type: 'success',
          });
          this.dialogRef.close(true);
        },
        // The interceptor has shown the translated reason — a closed period is
        // the usual one. The modal stays open so the date can be changed.
        error: () => this.busy.set(false),
      });
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
