import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, ModalService, ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Loading, ToastService } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { JournalEntriesApi } from '../data-access/accounting.api';
import { JournalEntryRow, canReverseByHand } from '../data-access/accounting.models';
import { ReverseEntryModal } from './reverse-entry-modal';

interface VoucherData {
  id: ObjectId;
}

/**
 * One entry, as a voucher (read-only).
 *
 * Its own modal rather than the editor in a disabled state, because a posted
 * entry is not a form nobody may touch — it is a **document**: a date, a
 * reference, two columns that match, and each line's account named. That is what
 * gets printed and filed, and what an auditor reads.
 *
 * `GET /journal-entries/:id` is the only read that resolves each line's account,
 * which is why this fetches by id rather than taking the register's row.
 *
 * The two actions it carries are the two a posted entry has: *Post* while it is
 * still a draft, and *Reverse* once it is in the books. Both are gated on
 * `journalEntriesPost` — writing a voucher and committing it are different acts
 * of authority.
 */
@Component({
  selector: 'app-journal-entry-modal',
  templateUrl: './journal-entry-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    DecimalPipe,
    LocalizedPipe,
    HasPermDirective,
    ModalShell,
    Btn,
    Badge,
    Alert,
    Loading,
    StatusBadge,
  ],
})
export class JournalEntryModal {
  protected readonly PERM = PERM;
  /** Posted and typed by a person — see `canReverseByHand`. */
  protected readonly reversibleByHand = canReverseByHand;

  protected readonly entry = signal<JournalEntryRow | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly busy = signal(false);

  private readonly id = inject<VoucherData>(DIALOG_DATA).id;
  private readonly api = inject(JournalEntriesApi);
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** Set once anything here changed the books, so the register refetches. */
  private changed = false;

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .get(this.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (entry) => {
          this.entry.set(entry);
          this.loadFailed.set(false);
          this.loading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }

  protected close(): void {
    this.dialogRef.close(this.changed);
  }

  protected post(): void {
    const entry = this.entry();
    if (!entry) return;

    void this.confirm
      .ask({
        titleKey: 'factory.journal.postTitle',
        messageKey: 'factory.journal.postMessage',
        color: 'success',
        confirmKey: 'factory.journal.post',
        // The dialog spins and keeps a refusal on screen, so the old `error`
        // arm — which only cleared this page's own spinner — is gone with it.
        action: () => this.api.post(entry._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.changed = true;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.journal.posted', {
            code: entry.code,
          }),
          type: 'success',
        });
        this.load();
      });
  }

  /**
   * Reverse it. Two documents change — this one and the new reversal — so the
   * voucher is reloaded rather than patched, and the register is told to refetch.
   */
  protected reverse(): void {
    const entry = this.entry();
    if (!entry) return;

    const ref = this.modalService.open(
      ReverseEntryModal,
      { data: { entry } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (!done) return;
      this.changed = true;
      this.load();
    });
  }
}
