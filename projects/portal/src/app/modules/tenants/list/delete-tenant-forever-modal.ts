import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, SaControl, ToastService } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { TenantsApi } from '../data-access/tenants.api';
import { DeleteForeverPreview } from '../data-access/tenants.models';

export interface DeleteTenantForeverData {
  tenantId: ObjectId;
  code: string;
  name: LocalizedText;
}

/**
 * Deletes a customer in the deleted list for good — its data, its account, its
 * billing, its licences and its page — and frees its code for another customer.
 *
 * It opens on what the delete would take (`GET /tenants/:id/delete-forever`):
 * the records by collection, and what deserves a second look — invoices the
 * customer PAID, a licence still in use on a PC, a page on the internet. Then,
 * as for a purge, the operator types the customer's code and the server checks
 * it again, so a stale tab cannot delete another customer.
 *
 * Closes with `true` once the customer is gone, so the list behind reloads.
 */
@Component({
  selector: 'app-delete-tenant-forever-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, SaControl, Alert, Btn, LocalizedPipe, DatePipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('portal.tenants.forever.title')" size="md" variant="center">
        <div class="grid gap-4">
          <sa-alert color="error">
            {{ t('portal.tenants.forever.warning', { name: (data.name | localized) || data.code }) }}
          </sa-alert>

          @if (failed()) {
            <sa-alert color="error" data-preview-failed>{{ t('portal.tenants.forever.previewFailed') }}</sa-alert>
          } @else if (preview(); as p) {
            <div class="grid gap-2 text-sm" data-preview>
              <p class="text-ink">
                {{ p.total ? t('portal.tenants.forever.records', { total: p.total }) : t('portal.tenants.forever.noRecords') }}
              </p>
              @if (collections().length) {
                <ul class="grid max-h-40 gap-1 overflow-y-auto rounded-lg border border-line px-3 py-2 font-mono text-xs text-ink-secondary">
                  @for (row of collections(); track row.name) {
                    <li class="flex justify-between gap-4"><span>{{ row.name }}</span><span>{{ row.count }}</span></li>
                  }
                </ul>
              }
            </div>

            @if (p.paidInvoices) {
              <sa-alert color="warning" data-paid>{{ t('portal.tenants.forever.paidInvoices', { count: p.paidInvoices }) }}</sa-alert>
            }
            @if (p.licencesInUse) {
              <sa-alert color="warning" data-licence>
                {{ p.lastSeenAt
                  ? t('portal.tenants.forever.licenceSeen', { count: p.licencesInUse, date: (p.lastSeenAt | date: 'mediumDate') })
                  : t('portal.tenants.forever.licence', { count: p.licencesInUse }) }}
              </sa-alert>
            }
            @if (p.sitePublished) {
              <sa-alert color="warning" data-site>{{ t('portal.tenants.forever.site', { code: p.code }) }}</sa-alert>
            }
            <p class="text-sm text-ink-secondary">{{ t('portal.tenants.forever.codeFreed', { code: p.code }) }}</p>
          } @else {
            <p class="text-sm text-ink-secondary">{{ t('portal.tenants.forever.reading') }}</p>
          }

          <sa-control
            [formControl]="confirmCode"
            autocomplete="off"
            [required]="true"
            [label]="t('portal.tenants.purge.typeCode', { code: data.code })"
          ></sa-control>
        </div>

        <div modalFooter class="flex items-center justify-end gap-2">
          <sa-btn [disabled]="busy()" (clicked)="dialogRef.close(false)">{{ t('common.cancel') }}</sa-btn>
          <sa-btn
            variant="primary"
            color="error"
            icon="delete"
            [disabled]="!ready()"
            [loading]="busy()"
            (clicked)="remove()"
          >
            {{ t('portal.tenants.forever.confirm') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class DeleteTenantForeverModal {
  protected readonly data = inject<DeleteTenantForeverData>(DIALOG_DATA);
  protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);

  private readonly api = inject(TenantsApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly preview = signal<DeleteForeverPreview | null>(null);
  protected readonly failed = signal(false);
  protected readonly busy = signal(false);

  /** Largest first: what the customer mostly held is what the operator should see. */
  protected readonly collections = computed(() =>
    Object.entries(this.preview()?.records ?? {})
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
  );

  protected readonly confirmCode = new FormControl('', { nonNullable: true });
  private readonly typed = toSignal(this.confirmCode.valueChanges, { initialValue: '' });

  /** Codes are stored lower-cased; the server lower-cases the typed one the same way. */
  protected readonly matches = computed(() => this.typed().trim().toLowerCase() === this.data.code.toLowerCase());

  /** Armed once the operator has seen what goes, and typed the code. */
  protected readonly ready = computed(() => !!this.preview() && this.matches() && !this.busy());

  constructor() {
    this.api
      .deleteForeverPreview(this.data.tenantId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (preview) => this.preview.set(preview),
        error: () => this.failed.set(true),
      });
  }

  protected remove(): void {
    if (!this.ready()) return;
    this.busy.set(true);
    this.api
      .deleteForever(this.data.tenantId, this.confirmCode.value.trim())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ code }) => {
          this.toaster.show({
            icon: 'delete',
            message: this.transloco.translate('portal.tenants.forever.done', { code }),
            type: 'success',
          });
          this.dialogRef.close(true);
        },
        // The error interceptor has already toasted the server's message.
        error: () => this.busy.set(false),
      });
  }
}
