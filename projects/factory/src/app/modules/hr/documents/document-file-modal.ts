import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { tap } from 'rxjs';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { ConfirmService, ModalShell } from '@space/ui-modal';
import { Alert, Btn, ToastService, Uploader } from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { EmployeeDocumentsApi } from '../data-access/hr.api';
import { EmployeeDocumentRow } from '../data-access/hr.models';

export interface DocumentFileModalData {
  document: EmployeeDocumentRow;
}

/** `ERP_MAX_UPLOAD_BYTES` — the server refuses anything larger with a 422. */
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Attach, replace or remove a document's scan.
 *
 * UPLOADING AGAIN REPLACES the file and deletes the previous one, so there is no
 * separate "change" action — and the button says "replace" rather than "attach"
 * when something is already there, because the difference is destructive.
 *
 * The picker is the shared `<sa-uploader>`: a drop zone with a thumbnail, the
 * same control the portal uses for a payment receipt. It replaced a bare
 * `<input type="file">`, which worked but read as nothing on screen — the whole
 * upload path was here and people could not find it. The uploader holds `File`
 * objects and never transports them; the endpoint, the field name and the error
 * handling stay in `EmployeeDocumentsApi`.
 *
 * `max_size` and `accept` are enforced client-side by that control, which is not
 * a claim that the server can be trusted less: uploading ten megabytes over a
 * factory connection only to be told it was too big is a bad way to find out.
 * The server checks both again against `ERP_MAX_UPLOAD_BYTES`.
 */
@Component({
  selector: 'app-document-file-modal',
  templateUrl: './document-file-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ReactiveFormsModule, ModalShell, Btn, Alert, Uploader],
})
export class DocumentFileModal {
  protected readonly PERM = PERM;
  protected readonly document = signal(inject<DocumentFileModalData>(DIALOG_DATA).document);
  protected readonly maxMb = Math.round(MAX_BYTES / (1024 * 1024));

  /**
   * A scan, in the formats a scanner or a phone actually produces. The server
   * accepts any type — it only limits size — so this narrows the picker to what
   * a document is, rather than enforcing a rule the API has.
   */
  protected readonly accept = 'image/*,.pdf';

  /** The uploader's value. `File | null`, ready to hand to `FormData`. */
  protected readonly file = new FormControl<File | null>(null);

  protected readonly chosen = signal<File | null>(null);
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  /** Set once anything was written, so the list only re-reads when it must. */
  private readonly changed = signal(false);

  private readonly api = inject(EmployeeDocumentsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    // Mirrored into a signal so the template's OnPush checks and the footer's
    // disabled state read one value rather than a control's mutable state.
    this.file.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((file) => {
      this.problem.set('');
      this.chosen.set(file ?? null);
    });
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
      .uploadFile(this.document()._id, file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.busy.set(false);
          this.file.enable({ emitEvent: false });
          // Cleared so the zone shows the newly attached file below rather than
          // still offering to upload the one just sent.
          this.file.reset(null, { emitEvent: false });
          this.document.set(row);
          this.chosen.set(null);
          this.changed.set(true);
          this.toaster.show({
            icon: 'check-mark',
            message: this.transloco.translate('factory.documents.fileUploaded'),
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

  /** Removes the attachment and keeps the record, its number and its dates. */
  protected removeFile(): void {
    let stripped: EmployeeDocumentRow | null = null;

    void this.confirm
      .ask({
        titleKey: 'factory.documents.removeFileTitle',
        messageKey: 'factory.documents.removeFileMessage',
        color: 'error',
        // The dialog spins and reports its own refusal now, so `busy` is no
        // longer this action's concern — only the record it hands back is.
        action: () =>
          this.api
            .deleteFile(this.document()._id)
            .pipe(
              tap((row) => (stripped = row)),
              takeUntilDestroyed(this.destroyRef),
            ),
      })
      .then((done) => {
        if (!done || !stripped) return;
        this.document.set(stripped);
        this.changed.set(true);
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.documents.fileRemoved'),
          type: 'error',
        });
      });
  }

  protected close(): void {
    this.dialogRef.close(this.changed());
  }
}
