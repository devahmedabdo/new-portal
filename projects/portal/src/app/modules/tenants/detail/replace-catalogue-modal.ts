import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Loading, SaControl, ToastService } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/admin.models';
import { TenantsApi } from '../data-access/tenants.api';
import { CatalogueReplacePreview } from '../data-access/tenants.models';

export interface ReplaceCatalogueData {
  tenantId: ObjectId;
  code: string;
  name: LocalizedText;
}

/** How many of the customer's own analyses each list shows before "and N more". */
const LISTED = 12;

/**
 * Replace a CLOUD customer's catalogue with the platform's.
 *
 * For a customer whose catalogue should simply be the platform's, as the
 * platform improves it: every analysis it took from the platform takes the
 * platform's version again, in place — ids, prices, visits and results kept —
 * the ones it lacks are imported, and its OWN analyses go (deleted when never
 * ordered, switched off when they were).
 *
 * The preview comes first and says exactly that, naming the analyses of its own
 * that will go. Then the operator types the customer's code — compared again on
 * the server, as for a purge — because this rewrites the catalogue a laboratory
 * works from. The rows are backed up on the server first.
 *
 * Closes with `true` once replaced.
 */
@Component({
  selector: 'app-replace-catalogue-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, SaControl, Alert, Btn, Loading, LocalizedPipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('portal.tenants.replaceCatalogue.title')"
        [subtitle]="(data.name | localized) || data.code" size="md" variant="center" [busy]="busy()">
        @if (preview(); as plan) {
          <div class="grid gap-4">
            <sa-alert color="warning">{{ t('portal.tenants.replaceCatalogue.warning') }}</sa-alert>

            <ul class="grid gap-1.5 text-sm text-ink" data-replace-plan>
              <li data-replace-update>{{ t('portal.tenants.replaceCatalogue.update', { count: plan.update }) }}
                @if (plan.revive) {
                  <span class="text-ink-secondary">— {{ t('portal.tenants.replaceCatalogue.revive', { count: plan.revive }) }}</span>
                }
              </li>
              <li data-replace-add>{{ t('portal.tenants.replaceCatalogue.add', { count: plan.add }) }}</li>
              <li data-replace-remove>{{ t('portal.tenants.replaceCatalogue.remove', { count: plan.remove.length }) }}</li>
              <li data-replace-deactivate>{{ t('portal.tenants.replaceCatalogue.deactivate', { count: plan.deactivate.length }) }}</li>
            </ul>

            @if (plan.remove.length) {
              <div class="text-xs">
                <p class="mb-1 font-medium text-ink">{{ t('portal.tenants.replaceCatalogue.removeList') }}</p>
                <p class="text-ink-secondary" data-replace-remove-list>{{ listed(plan.remove) }}</p>
              </div>
            }
            @if (plan.deactivate.length) {
              <div class="text-xs">
                <p class="mb-1 font-medium text-ink">{{ t('portal.tenants.replaceCatalogue.deactivateList') }}</p>
                <p class="text-ink-secondary" data-replace-deactivate-list>{{ listed(plan.deactivate) }}</p>
              </div>
            }

            <p class="text-xs text-ink-secondary">{{ t('portal.tenants.replaceCatalogue.keeps') }}</p>

            <sa-control [formControl]="confirmCode" autocomplete="off" [required]="true"
              [label]="t('portal.tenants.replaceCatalogue.typeCode', { code: data.code })" data-replace-code></sa-control>
          </div>
        } @else if (failed()) {
          <sa-alert color="error">{{ t('portal.tenants.replaceCatalogue.previewFailed') }}</sa-alert>
        } @else {
          <sa-loading></sa-loading>
        }

        <div modalFooter class="flex items-center justify-end gap-2">
          <sa-btn [disabled]="busy()" (clicked)="dialogRef.close(false)">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" color="warning" icon="reload"
            [disabled]="!preview() || !matches()" [loading]="busy()" (clicked)="replace()" data-replace-confirm>
            {{ t('portal.tenants.replaceCatalogue.confirm') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class ReplaceCatalogueModal {
  protected readonly data = inject<ReplaceCatalogueData>(DIALOG_DATA);
  protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);

  private readonly api = inject(TenantsApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly preview = signal<CatalogueReplacePreview | null>(null);
  protected readonly failed = signal(false);
  protected readonly busy = signal(false);

  protected readonly confirmCode = new FormControl('', { nonNullable: true });
  private readonly typed = toSignal(this.confirmCode.valueChanges, { initialValue: '' });

  /** Codes are stored lower-cased; the server lower-cases the typed one the same way. */
  protected readonly matches = computed(
    () => this.typed().trim().toLowerCase() === this.data.code.toLowerCase(),
  );

  constructor() {
    this.api
      .catalogueReplacePreview(this.data.tenantId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (plan) => this.preview.set(plan),
        // The error interceptor has toasted the server's reason (a customer on its own server, say).
        error: () => this.failed.set(true),
      });
  }

  /** "CBC2, GLU-X, … and 14 more" — the codes, so an operator recognises them. */
  protected listed(rows: { code: string }[]): string {
    const shown = rows.slice(0, LISTED).map((row) => row.code).join('، ');
    const more = rows.length - LISTED;
    return more > 0 ? `${shown} ${this.transloco.translate('portal.tenants.replaceCatalogue.more', { count: more })}` : shown;
  }

  protected replace(): void {
    if (!this.matches() || this.busy()) return;
    this.busy.set(true);
    this.api
      .replaceCatalogue(this.data.tenantId, this.confirmCode.value.trim())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summary) => {
          this.toaster.show({
            icon: 'circle-check',
            type: 'success',
            message: this.transloco.translate('portal.tenants.replaceCatalogue.done', {
              updated: summary.tests.updated,
              added: summary.tests.added,
              removed: summary.tests.deleted + summary.tests.deactivated,
            }),
          });
          this.dialogRef.close(true);
        },
        error: () => this.busy.set(false),
      });
  }
}
