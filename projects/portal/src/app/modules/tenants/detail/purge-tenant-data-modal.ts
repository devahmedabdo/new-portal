import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, SaControl, ToastService } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { TenantsApi } from '../data-access/tenants.api';

export interface PurgeTenantDataData {
  tenantId: ObjectId;
  code: string;
  name: LocalizedText;
}

/**
 * Wipe everything a customer has entered, keeping the account itself.
 *
 * Nothing undoes this, so it is not a yes/no confirm: the operator types the
 * customer's code, and the button stays disabled until it matches. The server
 * checks the same code again, which is what stops a stale tab or a copied URL
 * wiping a different customer than the one on screen.
 *
 * Closes with `true` once data was removed, so the page behind reloads its counts.
 */
@Component({
  selector: 'app-purge-tenant-data-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, SaControl, Alert, Btn, LocalizedPipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('portal.tenants.purge.title')" size="md" variant="center">
        <div class="grid gap-4">
          <sa-alert color="error">
            {{ t('portal.tenants.purge.warning', { name: (data.name | localized) || data.code }) }}
          </sa-alert>

          <div class="grid gap-2 text-sm">
            <p class="text-ink">{{ t('portal.tenants.purge.removes') }}</p>
            <p class="text-ink-secondary">{{ t('portal.tenants.purge.keeps') }}</p>
          </div>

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
            [disabled]="!matches()"
            [loading]="busy()"
            (clicked)="purge()"
          >
            {{ t('portal.tenants.purge.confirm') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class PurgeTenantDataModal {
  protected readonly data = inject<PurgeTenantDataData>(DIALOG_DATA);
  protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);

  private readonly api = inject(TenantsApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly confirmCode = new FormControl('', { nonNullable: true });
  private readonly typed = toSignal(this.confirmCode.valueChanges, { initialValue: '' });

  /** Codes are stored lower-cased; the server lower-cases the typed one the same way. */
  protected readonly matches = computed(
    () => this.typed().trim().toLowerCase() === this.data.code.toLowerCase(),
  );
  protected readonly busy = signal(false);

  protected purge(): void {
    if (!this.matches() || this.busy()) return;
    this.busy.set(true);
    this.api
      .purgeData(this.data.tenantId, { code: this.confirmCode.value.trim() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ total }) => {
          this.toaster.show({
            icon: 'delete',
            message: this.transloco.translate('portal.tenants.purge.done', { total }),
            type: 'success',
          });
          this.dialogRef.close(true);
        },
        // The error interceptor has already toasted the server's message.
        error: () => this.busy.set(false),
      });
  }
}
