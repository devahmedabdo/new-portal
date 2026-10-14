import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { tap } from 'rxjs';
import { ConfirmService, ModalShell } from '@space/ui-modal';
import {
  Alert,
  Btn,
  Icon,
  ToastService,
  TooltipDirective,
  Uploader,
} from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { ExpensesApi } from '../data-access/expenses.api';
import {
  canAttach,
  EXPENSE_ATTACHMENT_ACCEPT,
  EXPENSE_ATTACHMENT_MAX_MB,
  ExpenseAttachment,
  ExpenseRow,
  isPreviewable,
} from '../data-access/expenses.models';

export interface ExpenseAttachmentsModalData {
  expense: ExpenseRow;
}

/**
 * The scans of a bill: attach, preview, download, remove.
 *
 * ## Why this is not part of the form modal
 *
 * The form reaches drafts only, and the paper arrives **after** the expense is
 * posted — an expense is recorded on the day it is incurred and the invoice
 * turns up in the post next week. Putting the uploader in the form would have
 * made it unreachable in precisely the case it exists for, so this is its own
 * modal, opened from any voucher that is not cancelled.
 *
 * ## Several files, not one
 *
 * Unlike an employee document, a bill routinely arrives as a photograph of the
 * meter, the invoice itself and a delivery note. So uploading does not REPLACE
 * anything — every file adds a row, and removing one is its own action.
 *
 * ## Previews are blobs, never a link to the endpoint
 *
 * The server serves every attachment as `Content-Disposition: attachment` and
 * never inline, because rendering an uploaded file in the app's own origin is
 * how a stored-XSS lands. So an image is fetched as a blob and shown in an
 * `<img>`, where nothing can execute whatever the bytes turn out to be — and
 * SVG is refused server-side anyway, being markup rather than a picture.
 *
 * Object URLs are a document-lifetime resource, so every one taken here is
 * released on destroy. Without that each open leaks a preview for as long as
 * the tab lives.
 */
@Component({
  selector: 'app-expense-attachments-modal',
  templateUrl: './expense-attachments-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    ReactiveFormsModule,
    ModalShell,
    Uploader,
    Btn,
    Alert,
    Icon,
    TooltipDirective,
  ],
})
export class ExpenseAttachmentsModal {
  protected readonly PERM = PERM;
  protected readonly accept = EXPENSE_ATTACHMENT_ACCEPT;
  protected readonly maxMb = EXPENSE_ATTACHMENT_MAX_MB;
  protected readonly previewable = isPreviewable;

  protected readonly expense = signal(
    inject<ExpenseAttachmentsModalData>(DIALOG_DATA).expense,
  );

  /** The uploader's value — a `File`, ready to hand to `FormData`. */
  protected readonly file = new FormControl<File | null>(null);

  protected readonly chosen = signal<File | null>(null);
  protected readonly busy = signal(false);
  protected readonly problem = signal('');

  /** Blob URLs for the image attachments, keyed by attachment id. */
  private readonly previews = signal<Record<string, string>>({});

  /** Set once anything was written, so the list only re-reads when it must. */
  private readonly changed = signal(false);

  private readonly api = inject(ExpensesApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly attachments = computed(
    () => this.expense().attachments ?? [],
  );

  /**
   * Whether scans may be added or removed at all.
   *
   * Deliberately not "is it a draft": a posted voucher is frozen in every other
   * respect and still takes a scan. Only a cancelled one refuses, having
   * nothing left to evidence.
   */
  protected readonly editable = computed(() => canAttach(this.expense()));

  constructor() {
    this.file.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((file) => {
        this.problem.set('');
        this.chosen.set(file ?? null);
      });

    this.destroyRef.onDestroy(() => {
      for (const url of Object.values(this.previews())) {
        URL.revokeObjectURL(url);
      }
    });

    this.loadPreviews();
  }

  protected previewOf(attachment: ExpenseAttachment): string | undefined {
    return this.previews()[String(attachment._id)];
  }

  protected sizeLabel(bytes: number): string {
    const mb = bytes / (1024 * 1024);
    return mb >= 0.1
      ? `${mb.toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  protected upload(): void {
    const file = this.chosen();
    if (!file) return;

    this.busy.set(true);
    this.problem.set('');
    // Disabled rather than merely ignored while the bytes are in flight: the
    // drop zone stays visible, and a second file dropped mid-upload would be
    // silently lost against the request already running.
    this.file.disable({ emitEvent: false });

    this.api
      .uploadAttachment(this.expense()._id, file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.busy.set(false);
          this.file.enable({ emitEvent: false });
          // Cleared so the zone offers a NEW file rather than still holding the
          // one just sent — uploading again would attach a second copy.
          this.file.reset(null, { emitEvent: false });
          this.chosen.set(null);
          this.expense.set(row);
          this.changed.set(true);
          this.loadPreviews();
          this.toaster.show({
            icon: 'check-mark',
            message: this.transloco.translate('factory.expenses.fileAttached'),
            type: 'success',
          });
        },
        error: (error: unknown) => {
          this.busy.set(false);
          // Re-enabled, and the file kept: a failed upload is usually worth
          // retrying with the same scan.
          this.file.enable({ emitEvent: false });
          this.problem.set(
            error instanceof ApiValidationError && error.message
              ? error.message
              : this.transloco.translate('common.error'),
          );
        },
      });
  }

  /** Saves one scan to disk, from the blob the API hands back. */
  protected download(attachment: ExpenseAttachment): void {
    this.api
      .downloadAttachment(this.expense()._id, attachment._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const blob = response.body;
          if (!blob) return;
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = attachment.fileName || 'attachment';
          link.click();
          // Released immediately: the download has already been handed to the
          // browser, and holding it would leak for the life of the tab.
          URL.revokeObjectURL(url);
        },
        error: () =>
          this.problem.set(this.transloco.translate('common.error')),
      });
  }

  protected remove(attachment: ExpenseAttachment): void {
    let stripped: ExpenseRow | null = null;

    void this.confirm
      .ask({
        titleKey: 'factory.expenses.removeFileTitle',
        messageKey: 'factory.expenses.removeFileMessage',
        color: 'error',
        action: () =>
          this.api
            .deleteAttachment(this.expense()._id, attachment._id)
            .pipe(
              tap((row) => (stripped = row)),
              takeUntilDestroyed(this.destroyRef),
            ),
      })
      .then((done) => {
        if (!done || !stripped) return;
        this.releasePreview(String(attachment._id));
        this.expense.set(stripped);
        this.changed.set(true);
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.expenses.fileRemoved'),
          type: 'error',
        });
      });
  }

  protected close(): void {
    this.dialogRef.close(this.changed());
  }

  /**
   * Fetches a blob for each image so it can be shown as a picture.
   *
   * Only images, and only ones not already held: a PDF gets an icon and a
   * download button, and re-fetching a preview on every upload would pull the
   * whole set back for one new file.
   */
  private loadPreviews(): void {
    for (const attachment of this.attachments()) {
      const id = String(attachment._id);
      if (!isPreviewable(attachment) || this.previews()[id]) continue;

      this.api
        .downloadAttachment(this.expense()._id, attachment._id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (response) => {
            if (!response.body) return;
            const url = URL.createObjectURL(response.body);
            this.previews.update((current) => ({ ...current, [id]: url }));
          },
          // A preview that will not load is not worth an error: the row still
          // renders with its name, its size and a download button.
          error: () => undefined,
        });
    }
  }

  private releasePreview(id: ObjectId): void {
    const url = this.previews()[String(id)];
    if (!url) return;
    URL.revokeObjectURL(url);
    this.previews.update((current) => {
      const next = { ...current };
      delete next[String(id)];
      return next;
    });
  }
}
