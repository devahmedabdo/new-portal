import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space-core-http';
import { LocalizedPipe } from '@space-core-translate';
import { ModalShell } from '@space-ui/modal';
import { Btn, SaControl, ToastService } from '@space-ui/ui';

import { VisitsApi } from './data-access/visits.api';
import { VisitItem } from './data-access/visits.models';

interface CollectModalData {
  item: VisitItem;
}

/**
 * Record sample collection for one visit item (API guide section 5.5).
 *
 * Valid only while the item is `pending`; a second attempt is rejected with
 * `400 sample already collected`, which is surfaced inline rather than as a
 * toast so the barcode stays on screen.
 */
@Component({
  selector: 'app-collect-sample-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, SaControl, Btn, LocalizedPipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.visits.collect')" [subtitle]="item.test.name | localized"
        size="sm" variant="top" [busy]="saving()">
        <form [formGroup]="form" class="grid gap-4">
          <sa-control formControlName="barcode" [required]="true" autocomplete="off"
            [label]="t('lis.visits.fields.barcode')"
            [hint]="t('lis.visits.barcodeHint')"
            [error]="serverError() ?? ''"></sa-control>

          <sa-control type="textarea" [rows]="2" formControlName="notes"
            [label]="t('lis.visits.fields.notes')"></sa-control>
        </form>

        <div modalFooter class="flex gap-2">
          <sa-btn (clicked)="close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" color="success" [loading]="saving()"
            [disabled]="form.invalid" (clicked)="submit()">
            {{ t('lis.visits.collect') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class CollectSampleModal {
  private readonly api = inject(VisitsApi);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly item = inject<CollectModalData>(DIALOG_DATA).item;
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly form = this.fb.group({
    barcode: this.fb.control('', Validators.required),
    notes: this.fb.control<string | null>(null),
  });

  protected submit(): void {
    if (this.form.invalid || this.saving()) return;
    const { barcode, notes } = this.form.getRawValue();

    this.saving.set(true);
    this.serverError.set(null);

    this.api.collect(this.item._id, { barcode, notes: notes || null }).subscribe({
      next: () => {
        this.toaster.show({
          message: this.transloco.translate('lis.visits.collected'),
          icon: 'circle-check',
          type: 'success',
        });
        this.dialogRef.close(true);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.serverError.set(
          error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
        );
      },
    });
  }

  protected close(): void {
    this.dialogRef.close(false);
  }
}
