import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, ToastService } from '@space/ui';

import { saveBlobAs } from '../../../shared/files/save-blob';
import { EmployeeDocumentsApi } from '../data-access/hr.api';
import { EmployeeDocumentRow } from '../data-access/hr.models';

export interface DocumentViewerModalData {
  document: EmployeeDocumentRow;
}

/** What this viewer will render inline. Everything else is download-only. */
const IMAGE = /^image\//i;
const PDF = /^application\/pdf$/i;

/**
 * Look at a document's scan without saving it first.
 *
 * WHY THIS IS NOT A LINK. The ERP serves these with
 * `Content-Disposition: attachment` and never `inline`, deliberately: they are
 * files staff upload, and handing one the app's own origin is how a stored-XSS
 * lands. So the bytes are fetched with the bearer token, held as an object URL,
 * and shown here — which is the "sandboxed viewer" the API client's comment has
 * always pointed at.
 *
 * TWO THINGS KEEP IT SAFE, and both matter:
 *
 *  - **Only images and PDFs render.** The type comes from the stored
 *    `fileMimeType`, so an HTML file uploaded as `image/png` reaches an `<img>`,
 *    which cannot execute it, and one uploaded as anything else is not rendered
 *    at all — just offered for download.
 *  - **The PDF frame is sandboxed** with no `allow-same-origin`, so even a file
 *    that lied about its type runs in an opaque origin and cannot touch this
 *    app's storage, cookies or DOM. A browser that refuses to render a PDF under
 *    that restriction leaves the Download button, which is the honest fallback.
 *
 * The object URL is revoked when the dialog closes. Without that, every preview
 * holds its file in memory for the life of the tab.
 */
@Component({
  selector: 'app-document-viewer-modal',
  templateUrl: './document-viewer-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, Alert],
})
export class DocumentViewerModal implements OnInit {
  protected readonly document = signal(
    inject<DocumentViewerModalData>(DIALOG_DATA).document,
  );

  protected readonly loading = signal(true);
  protected readonly problem = signal('');

  /** The fetched bytes, as an object URL. Revoked on close. */
  private readonly objectUrl = signal<string | null>(null);
  protected readonly imageUrl = signal<string | null>(null);
  protected readonly frameUrl = signal<SafeResourceUrl | null>(null);

  private blob: Blob | null = null;
  private downloadName = '';

  protected readonly mimeType = computed(
    () => this.document().fileMimeType ?? '',
  );
  protected readonly isImage = computed(() => IMAGE.test(this.mimeType()));
  protected readonly isPdf = computed(() => PDF.test(this.mimeType()));
  /** Neither — shown as a note, with the download still offered. */
  protected readonly isOther = computed(() => !this.isImage() && !this.isPdf());

  private readonly api = inject(EmployeeDocumentsApi);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.destroyRef.onDestroy(() => this.release());
  }

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.problem.set('');

    this.api
      .downloadFile(this.document()._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.loading.set(false);
          const body = response.body;
          if (!body) {
            this.problem.set(this.transloco.translate('factory.documents.noFile'));
            return;
          }

          this.blob = body;
          this.downloadName = this.document().fileName ?? this.document().code;
          this.release();

          const url = URL.createObjectURL(body);
          this.objectUrl.set(url);

          // An `<img>` takes the raw url — Angular allows `blob:` there, and an
          // image cannot execute whatever it actually contains. A frame needs
          // the sanitizer's blessing, and gets the sandbox in the template.
          if (this.isImage()) this.imageUrl.set(url);
          else if (this.isPdf()) {
            this.frameUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(url));
          }
        },
        error: () => {
          this.loading.set(false);
          this.problem.set(this.transloco.translate('factory.documents.noFile'));
        },
      });
  }

  /** Save the copy already in memory rather than asking the server twice. */
  protected download(): void {
    if (!this.blob) {
      this.toaster.show({
        icon: 'circle-error',
        message: this.transloco.translate('factory.documents.noFile'),
        type: 'warning',
      });
      return;
    }

    saveBlobAs(this.blob, this.downloadName || 'document');
  }

  protected close(): void {
    this.dialogRef.close();
  }

  private release(): void {
    const url = this.objectUrl();
    if (!url) return;
    URL.revokeObjectURL(url);
    this.objectUrl.set(null);
    this.imageUrl.set(null);
    this.frameUrl.set(null);
  }
}

