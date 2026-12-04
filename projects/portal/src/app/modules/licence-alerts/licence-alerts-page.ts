import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Alert, Badge, Btn, ToastService } from '@space/ui';
import { ConfirmService } from '@space/ui-modal';

import { LicenceAlertCountsService } from '../../core/errors/licence-alert-counts.service';
import { PERM } from '../../core/permissions/perm-keys';
import { TenantsApi } from '../tenants/data-access/tenants.api';
import { CancelledAlert, CopyAlert, LicenceAlerts, LicenceAlertsApi } from './data-access/licence-alerts.api';

/**
 * Licence alerts (`/licence-alerts`, the owner, 2026-11-29): a laboratory that
 * CANCELLED its licence on its PC — the old PC is read-only for good, so its
 * key may be reset for the new one — and a licence's installation seen from
 * ANOTHER PC: a copy of the laboratory's server, refused a licence. See the
 * admin API's `modules/licences/FRONTEND.md`.
 */
@Component({
  selector: 'app-licence-alerts-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Alert, Badge, Btn, DatePipe, LocalizedPipe, RouterLink, HasPermDirective],
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-6" data-licence-alerts>
        <sa-alert color="primary">{{ t('portal.licenceAlerts.hint') }}</sa-alert>

        @if (failed()) {
          <sa-alert color="error">{{ t('portal.licenceAlerts.loadFailed') }}</sa-alert>
        } @else if (alerts(); as a) {
          <section class="grid gap-3">
            <h2 class="text-base font-bold text-ink">{{ t('portal.licenceAlerts.cancelled.title') }}</h2>
            @for (row of a.cancelled; track row.licenceId) {
              <div class="flex flex-wrap items-center gap-3 rounded-xl border border-edge bg-panel p-4" [attr.data-cancelled]="row.customer?.code">
                <div class="min-w-0 grow">
                  <a class="font-medium text-ink hover:underline" [routerLink]="['/tenants', row.tenantId]">{{ (row.customer?.name | localized) || row.customer?.code }}</a>
                  <span class="ms-2 text-xs text-ink-secondary" dir="ltr">{{ row.customer?.code }}</span>
                  <p class="text-sm text-ink-secondary">{{ t('portal.licenceAlerts.cancelled.line', { at: (row.releasedAt | date: 'yyyy-MM-dd HH:mm') }) }}</p>
                </div>
                <div *appHasPerm="PERM.licencesCreate" class="flex gap-2">
                  @if (row.canReset) {
                    <sa-btn variant="primary" icon="reload" (clicked)="reset(row)" data-cancelled-reset>{{ t('portal.licenceAlerts.cancelled.reset') }}</sa-btn>
                  }
                  <sa-btn (clicked)="seenCancellation(row)" data-cancelled-seen>{{ t('portal.licenceAlerts.seen') }}</sa-btn>
                </div>
              </div>
            } @empty {
              <p class="text-sm text-ink-secondary" data-cancelled-empty>{{ t('portal.licenceAlerts.cancelled.empty') }}</p>
            }
          </section>

          <section class="grid gap-3">
            <h2 class="text-base font-bold text-ink">{{ t('portal.licenceAlerts.copies.title') }}</h2>
            @for (row of a.copies; track row._id) {
              <div class="flex flex-wrap items-center gap-3 rounded-xl border border-error-200 bg-panel p-4 dark:border-error-500/30" [attr.data-copy]="row.customer?.code">
                <div class="min-w-0 grow">
                  <div class="flex items-center gap-2">
                    <a class="font-medium text-ink hover:underline" [routerLink]="['/tenants', row.tenantId]">{{ (row.customer?.name | localized) || row.customer?.code }}</a>
                    <sa-badge color="error" [full_rounded]="true">{{ t('portal.licenceAlerts.copies.badge', { count: row.count }) }}</sa-badge>
                  </div>
                  <p class="text-sm text-ink-secondary">
                    {{ t(row.olderServer ? 'portal.licenceAlerts.copies.olderServer' : 'portal.licenceAlerts.copies.line', { first: (row.firstAt | date: 'yyyy-MM-dd'), last: (row.lastAt | date: 'yyyy-MM-dd HH:mm') }) }}
                  </p>
                </div>
                <div *appHasPerm="PERM.licencesCreate">
                  <sa-btn (clicked)="seenCopy(row)" data-copy-seen>{{ t('portal.licenceAlerts.seen') }}</sa-btn>
                </div>
              </div>
            } @empty {
              <p class="text-sm text-ink-secondary" data-copies-empty>{{ t('portal.licenceAlerts.copies.empty') }}</p>
            }
          </section>
        } @else {
          <p class="py-10 text-center text-sm text-ink-secondary">{{ t('common.loading') }}</p>
        }
      </div>
    </ng-container>
  `,
})
export class LicenceAlertsPage {
  private readonly api = inject(LicenceAlertsApi);
  private readonly tenants = inject(TenantsApi);
  private readonly counts = inject(LicenceAlertCountsService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly PERM = PERM;

  protected readonly alerts = signal<LicenceAlerts | null>(null);
  protected readonly failed = signal(false);

  constructor() {
    this.load();
  }

  private load(): void {
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (alerts) => {
          this.alerts.set(alerts);
          this.failed.set(false);
        },
        error: () => this.failed.set(true),
      });
  }

  private changed(): void {
    this.load();
    this.counts.refresh();
  }

  /** The key, free for the laboratory's new PC: its old one is read-only for good. */
  protected reset(row: CancelledAlert): void {
    void this.confirm
      .ask({
        titleKey: 'portal.licenceAlerts.cancelled.resetTitle',
        messageKey: 'portal.licenceAlerts.cancelled.resetMessage',
        color: 'primary',
        action: () => this.tenants.resetActivation(row.tenantId),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'circle-check', message: this.transloco.translate('portal.licenceAlerts.cancelled.resetDone'), type: 'success' });
        this.changed();
      });
  }

  protected seenCancellation(row: CancelledAlert): void {
    this.api.seenCancellation(row.licenceId).subscribe({ next: () => this.changed(), error: () => undefined });
  }

  protected seenCopy(row: CopyAlert): void {
    this.api.seenCopy(row._id).subscribe({ next: () => this.changed(), error: () => undefined });
  }
}
