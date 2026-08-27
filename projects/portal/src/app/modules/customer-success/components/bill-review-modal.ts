import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space-core-translate';
import { ModalShell } from '@space-ui/modal';
import { Alert, Badge, Btn, Color, Selection, ToastService, Uploader } from '@space-ui/ui';

import { CustomerSuccessApi } from '../data-access/customer-success.api';
import {
  CS_BILL_COLOR,
  CS_BILL_STATUS,
  CsBill,
  CsBillFeature,
} from '../data-access/customer-success.models';

export interface BillModalData {
  bill: CsBill;
}

/**
 * One invoice, and the decision it is waiting on.
 *
 * Only a bill sitting under review can be settled — the other two states are
 * final, so the modal is read-only for them rather than offering a control
 * that would be rejected.
 *
 * A receipt already on the bill is shown; a new one can be attached while the
 * bill is still settleable, and rides to our own API as multipart. The legacy
 * PUT it to BunnyCDN from the browser using a storage key compiled into the
 * client bundle, which is the one part of that flow not carried over.
 */
@Component({
  selector: 'app-bill-review-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, DatePipe, LocalizedPipe, ModalShell, Alert, Badge, Btn, Selection, Uploader],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('hd.cs.bills.reviewTitle')" size="lg" variant="top">
        <div class="grid gap-4">
          @if (bill.comment) {
            <sa-alert color="warning" icon="circle-warning">{{ bill.comment }}</sa-alert>
          }

          <dl class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt class="text-ink-secondary">{{ t('hd.cs.fields.plan') }}</dt>
              <dd class="text-base">{{ bill.plan?.name | localized }}</dd>
            </div>
            <div>
              <dt class="text-ink-secondary">{{ t('hd.cs.bills.from') }}</dt>
              <dd class="text-base">{{ bill.from ? (bill.from | date: 'yyyy-MM-dd') : '—' }}</dd>
            </div>
            <div>
              <dt class="text-ink-secondary">{{ t('hd.cs.bills.to') }}</dt>
              <dd class="text-base">{{ bill.to ? (bill.to | date: 'yyyy-MM-dd') : '—' }}</dd>
            </div>
            <div>
              <dt class="text-ink-secondary">{{ t('hd.cs.bills.total') }}</dt>
              <dd class="text-base font-semibold">{{ bill.total ?? 0 }} {{ t('hd.cs.bills.currency') }}</dd>
            </div>
            <div>
              <dt class="text-ink-secondary">{{ t('hd.cs.bills.status') }}</dt>
              <dd class="text-base">
                <sa-badge [color]="statusColor()" [full_rounded]="true">
                  {{ t('hd.cs.bills.state.' + bill.status) }}
                </sa-badge>
              </dd>
            </div>
            @if (bill.creator?.name) {
              <div>
                <dt class="text-ink-secondary">{{ t('hd.cs.bills.createdBy') }}</dt>
                <dd class="text-base">{{ bill.creator?.name }}</dd>
              </div>
            }
            @if (bill.updater?.name) {
              <div>
                <dt class="text-ink-secondary">{{ t('hd.cs.bills.updatedBy') }}</dt>
                <dd class="text-base">{{ bill.updater?.name }}</dd>
              </div>
            }
          </dl>

          @if (features().length) {
            <div class="overflow-x-auto">
              <span class="text-xs text-ink-secondary">{{ t('hd.cs.bills.features') }}</span>
              <table class="mt-1 w-full text-sm">
                <thead>
                  <tr class="border-b border-edge text-ink-secondary">
                    <th class="px-3 py-2 text-start font-medium">{{ t('hd.cs.bills.feature') }}</th>
                    <th class="px-3 py-2 text-start font-medium">{{ t('hd.cs.bills.unitPrice') }}</th>
                    <th class="px-3 py-2 text-start font-medium">{{ t('hd.cs.bills.count') }}</th>
                    <th class="px-3 py-2 text-start font-medium">{{ t('hd.cs.bills.lineTotal') }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (feature of features(); track $index) {
                    <tr class="border-b border-edge last:border-0">
                      <td class="px-3 py-2 text-ink">{{ feature.name | localized }}</td>
                      <td class="px-3 py-2 text-ink-secondary">{{ +(feature.price ?? 0) }}</td>
                      <td class="px-3 py-2 text-ink-secondary">
                        {{ feature.count === null ? t('hd.cs.bills.unlimited') : feature.count }}
                      </td>
                      <td class="px-3 py-2 text-ink-secondary">{{ lineTotal(feature) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          <div>
            <span class="text-xs text-ink-secondary">{{ t('hd.cs.bills.receipt') }}</span>
            @if (bill.receipt) {
              <a class="mt-1 block w-fit" target="_blank" rel="noopener noreferrer" [href]="bill.receipt">
                <img class="max-h-64 rounded-lg border border-edge object-contain" [src]="bill.receipt" alt="" />
              </a>
            } @else if (canReview) {
              <!-- Attaching is offered only while the bill is still settleable;
                   there is no endpoint that changes a receipt afterwards. -->
              <sa-uploader
                class="mt-1 block"
                accept="image/*,.pdf"
                [max_size]="5"
                [(ngModel)]="receipt"
                [ngModelOptions]="{ standalone: true }"
                [hint]="t('hd.cs.bills.receiptHint')"
              ></sa-uploader>
            } @else {
              <p class="mt-1 text-sm text-ink-muted">{{ t('hd.cs.bills.noReceipt') }}</p>
            }
          </div>

          @if (canReview) {
            <div class="flex flex-wrap items-center gap-4 rounded-lg border border-edge p-3">
              <span class="font-medium">{{ t('hd.cs.bills.decision') }}</span>
              <sa-selection type="radio" radio="paid" [(ngModel)]="decision" [checked]="decision === PAID">
                {{ t('hd.cs.bills.state.1') }}
              </sa-selection>
              <sa-selection type="radio" radio="unpaid" [(ngModel)]="decision" [checked]="decision === UNPAID">
                {{ t('hd.cs.bills.state.0') }}
              </sa-selection>
            </div>
          }
        </div>

        <div modalFooter class="flex justify-end">
          @if (canReview) {
            <sa-btn variant="primary" color="success" [loading]="saving()" (clicked)="submit()">
              {{ t('common.save') }}
            </sa-btn>
          }
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class BillReviewModal {
  protected readonly PAID = CS_BILL_STATUS.paid;
  protected readonly UNPAID = CS_BILL_STATUS.unpaid;

  protected readonly bill = inject<BillModalData>(DIALOG_DATA).bill;

  /** Settling is only possible from "under review". */
  protected readonly canReview = Number(this.bill.status) === CS_BILL_STATUS.underReview;

  /** Radio value. Paid is the common outcome, so it is the default. */
  protected decision: number = CS_BILL_STATUS.paid;

  /** Optional: settling a bill never required a receipt. */
  protected receipt: File | null = null;

  protected readonly saving = signal(false);

  protected readonly features = computed<CsBillFeature[]>(() => this.bill.features ?? []);

  protected readonly statusColor = computed<Color>(
    () => (CS_BILL_COLOR[Number(this.bill.status)] ?? 'neutral') as Color,
  );

  private readonly api = inject(CustomerSuccessApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /** An unlimited line still bills once, so the multiplier falls back to 1. */
  protected lineTotal(feature: CsBillFeature): number {
    return Number(feature.price ?? 0) * (feature.count ?? 1);
  }

  protected submit(): void {
    if (this.saving()) return;
    this.saving.set(true);

    this.api
      .reviewBill(this.bill.uuid, { status: this.decision, receipt: this.receipt })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.toaster.show({
            message: this.transloco.translate('hd.cs.bills.reviewed'),
            icon: 'circle-check',
            type: 'success',
          });
          this.dialogRef.close(true);
        },
        error: () => this.saving.set(false),
      });
  }
}
