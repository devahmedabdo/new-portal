import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { saveBlob } from '../../../shared/files/save-blob';
import { EmployeeDocumentsApi } from '../data-access/hr.api';
import {
  EmployeeDocumentEnums,
  EmployeeDocumentRow,
  expiryColor,
} from '../data-access/hr.models';
import { DocumentFormModal } from './document-form-modal';
import { DocumentFileModal } from './document-file-modal';
import { DocumentViewerModal } from './document-viewer-modal';

/**
 * Employee documents (`/hr/documents`) — papers held for an employee, with
 * expiry tracking.
 *
 * EXPIRY IS COMPUTED ON EVERY READ, never stored. A stored state would be
 * correct the moment it was written and silently wrong the next morning; the
 * morning a nightly sweep failed would be the morning an expired work permit
 * read as valid. So the badge here is whatever the server just worked out, and
 * there is nothing to refresh.
 *
 * THE RECORD AND THE FILE ARE TWO STEPS. A document is a real thing before
 * anybody scans it, and its number and expiry date are what the reports run on —
 * so the form records those, and attaching a scan is a separate action on the
 * row. A record without a file is normal, not incomplete.
 */
@Component({
  selector: 'app-documents-page',
  templateUrl: './documents-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<EmployeeDocumentRow>({
      fetch: (query) => inject(EmployeeDocumentsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'employee', labelKey: 'factory.hr.fields.employee' },
        { key: 'documentType', labelKey: 'factory.documents.fields.type' },
        { key: 'documentNumber', labelKey: 'factory.documents.fields.number' },
        { key: 'expiry', labelKey: 'factory.documents.fields.expiry' },
        { key: 'file', labelKey: 'factory.documents.fields.file' },
        { key: 'issuedBy', labelKey: 'factory.documents.fields.issuedBy', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.documents.searchPlaceholder' },
      filter: { active: true, columns: ['employeeId', 'documentType'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.documents.emptyTitle',
          descriptionKey: 'factory.documents.emptyHint',
          actions: [
            {
              labelKey: 'factory.documents.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.employeeDocumentsCreate,
              run: () => inject(ModalRouteService).openParam('document', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.documents.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DocumentsPage {
  protected readonly PERM = PERM;
  protected readonly expiryColor = expiryColor;
  protected readonly enums = signal<EmployeeDocumentEnums>({
    documentTypes: [],
    expiryStates: [],
  });

  private readonly api = inject(EmployeeDocumentsApi);
  private readonly store = injectDataTable<EmployeeDocumentRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly documentRoute = injectModalHost().bind({
    param: 'document',
    open: (value: unknown) => {
      const ref = this.modalService.open(DocumentFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));
  }

  /**
   * Look at the scan without saving it first.
   *
   * The bytes are served as an attachment and never inline, so this fetches them
   * and renders them in a sandboxed viewer rather than pointing a link at the
   * endpoint — see the modal.
   */
  protected view(row: EmployeeDocumentRow): void {
    this.modalService.open(DocumentViewerModal, { data: { document: row } }, 'top');
  }

  /** Attach or replace the scan — uploading again replaces what was there. */
  protected manageFile(row: EmployeeDocumentRow): void {
    const ref = this.modalService.open(DocumentFileModal, { data: { document: row } }, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((changed) => {
      if (changed) this.store.revalidate();
    });
  }

  /**
   * Save the bytes to disk.
   *
   * Downloaded rather than opened: the ERP serves these as `attachment` and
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
        this.store.revalidate();
      });
  }
}
