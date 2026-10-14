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
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';
import { Alert, Badge, Btn, Card, Loading, ToastService, TooltipDirective } from '@space/ui';

import { PERM } from '../../../../core/permissions/perm-keys';
import { saveBlob } from '../../../../shared/files/save-blob';
import { ObjectId } from '../../../../core/models/erp.models';
import { EmployeeDocumentsApi } from '../../data-access/hr.api';
import { EmployeeDocumentRow, expiryColor } from '../../data-access/hr.models';
import { DocumentFileModal } from '../../documents/document-file-modal';
import { DocumentFormModal } from '../../documents/document-form-modal';
import { DocumentViewerModal } from '../../documents/document-viewer-modal';

/**
 * One person's papers — and the place a scan is actually attached.
 *
 * `GET /employee-documents/employee/:id` returns the whole file unpaginated,
 * because a person's documents are read whole: a clerk holding a passport wants
 * to see the passport row, not page two of a factory-wide list.
 *
 * THE UPLOAD LIVES HERE, not only on `/hr/documents`. The module list is where
 * an auditor works ("show me every expiring permit"); this is where a clerk
 * works ("this man is standing at the desk with his renewed permit"). Both open
 * the same `DocumentFileModal` — one upload path, two ways in.
 *
 * A record with no file is NORMAL. The number and the expiry date are what the
 * reports run on, so the record exists before anybody finds a scanner; the
 * button says "attach" or "replace" accordingly, because uploading again deletes
 * the previous file.
 */
@Component({
  selector: 'app-employee-documents-tab',
  templateUrl: './employee-documents-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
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
export class EmployeeDocumentsTab implements OnInit {
  readonly employeeId = input.required<ObjectId>();
  /** Shown in the empty state, so it reads as this person's file. */
  readonly employeeName = input<string>('');

  protected readonly PERM = PERM;
  protected readonly expiryColor = expiryColor;

  protected readonly rows = signal<EmployeeDocumentRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly api = inject(EmployeeDocumentsApi);
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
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
    this.api
      .forEmployee(this.employeeId())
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

  /** New record for THIS employee — the picker arrives already answered. */
  protected add(): void {
    this.openForm('new');
  }

  protected edit(row: EmployeeDocumentRow): void {
    this.openForm(String(row._id));
  }

  private openForm(value: string): void {
    const ref = this.modalService.open(
      DocumentFormModal,
      { data: { value, employeeId: this.employeeId() } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (saved) this.load();
    });
  }

  /**
   * Look at the scan without saving it first.
   *
   * The same viewer the documents list opens: the bytes are served as an
   * attachment and never inline, so they are fetched and rendered in a sandbox
   * rather than linked to.
   */
  protected view(row: EmployeeDocumentRow): void {
    this.modalService.open(DocumentViewerModal, { data: { document: row } }, 'top');
  }

  /** Attach, replace or remove the scan. Uploading again replaces it. */
  protected manageFile(row: EmployeeDocumentRow): void {
    const ref = this.modalService.open(DocumentFileModal, { data: { document: row } }, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((changed) => {
      if (changed) this.load();
    });
  }

  /**
   * Saved to disk rather than opened: the ERP serves these as `attachment` and
   * never `inline`, because rendering a staff-uploaded scan in the app's own
   * origin is how a stored-XSS lands.
   */
  protected download(row: EmployeeDocumentRow): void {
    this.api
      .downloadFile(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => saveBlob(response, row.fileName ?? row.code),
        error: () =>
          this.toaster.show({
            icon: 'circle-error',
            message: this.transloco.translate('factory.documents.noFile'),
            type: 'warning',
          }),
      });
  }

  protected remove(row: EmployeeDocumentRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.documents.deleteTitle',
        messageKey: 'factory.documents.deleteMessage',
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
          message: this.transloco.translate('factory.documents.deleted'),
          type: 'error',
        });
        this.load();
      });
  }

  /** Bytes as something readable; the API reports the raw size. */
  protected sizeLabel(bytes?: number | null): string {
    if (!bytes) return '';
    const mb = bytes / (1024 * 1024);
    return mb >= 0.1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
}
