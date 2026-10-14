import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HasPermDirective } from '@space/core-permissions';
import { Alert, Btn, Card, Loading, Selection, ToastService } from '@space/ui';
import { FormsModule } from '@angular/forms';

import { PERM } from '../../../core/permissions/perm-keys';
import { ViewField } from '../../../shared/view-field/view-field';
import { QualitySettingsApi } from '../data-access/quality.api';
import { QualitySetting } from '../data-access/quality.models';

/**
 * The factory's quality policy (`/quality/settings`) — one screen, two flags.
 *
 * ## The gate is off until the factory says otherwise, and the screen explains why
 *
 * Blocking delivery of an uninspected lot is right for a mill selling to a
 * specification and wrong for one selling trim by the skip — and wrong on the
 * day a system goes live with two years of stock nobody will retrospectively
 * inspect. A factory that cannot ship will ship anyway, outside the system,
 * which is worse than shipping inside it.
 *
 * So the screen states the consequence beside the switch rather than presenting
 * it as a neutral preference: somebody turning this on is committing the mill's
 * despatch bay to the laboratory's pace.
 *
 * ## The second flag only means anything with the first on
 *
 * A mill may well stop a *rejected* reel leaving while still letting an
 * uninspected one out to a customer who asks for no certificate. Shown nested
 * and disabled while the gate is off, because an enabled control that governs
 * nothing is a control that will be set and then wondered about.
 */
@Component({
  selector: 'app-quality-settings-page',
  templateUrl: './quality-settings-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Card,
    ViewField,
    FormsModule,
    TranslocoDirective,
    Selection,
    Btn,
    Alert,
    Loading,
    HasPermDirective,
  ],
})
export class QualitySettingsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(QualitySettingsApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);

  protected readonly blockUnapprovedDelivery = signal(false);
  protected readonly blockPendingDelivery = signal(true);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .current()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (settings) => this.apply(settings),
        error: () => this.loading.set(false),
      });
  }

  protected save(): void {
    this.saving.set(true);
    this.api
      .save({
        blockUnapprovedDelivery: this.blockUnapprovedDelivery(),
        blockPendingDelivery: this.blockPendingDelivery(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (settings) => {
          this.apply(settings);
          this.saving.set(false);
          this.toaster.show({
            icon: 'check-mark',
            message: this.transloco.translate('factory.common.saved'),
            type: 'success',
          });
        },
        error: () => this.saving.set(false),
      });
  }

  private apply(settings: QualitySetting): void {
    this.blockUnapprovedDelivery.set(Boolean(settings?.blockUnapprovedDelivery));
    this.blockPendingDelivery.set(Boolean(settings?.blockPendingDelivery));
    this.loading.set(false);
  }
}
