import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService, ModalService, provideModal } from '@space-ui/modal';
import { Badge, Btn, Icon, Loading, MenuItem, Popup, ToastService, Tone } from '@space-ui/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { PlansApi } from '../data-access/settings.api';
import { PlanRow } from '../data-access/settings.models';
import { PlanFeaturesModal } from './plan-features-modal';
import { PlanFormModal } from './plan-form-modal';

/**
 * Settings › Plans (`/settings/plans`).
 *
 * A grid of pricing cards rather than a table, because a plan is read as an
 * offer — name, price, what it includes — and that is what the card shows. The
 * legacy called this screen "budget"; it has only ever been الباقات.
 *
 * The add-ons are edited in their own modal, not in the plan form: the API
 * attaches them through a separate call (`plans/attach`) that replaces the set
 * wholesale, and mixing the two into one save would mean a half-applied plan
 * whenever the second call failed.
 */
@Component({
  selector: 'app-plans-page',
  templateUrl: './plans-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    LocalizedPipe,
    HasPermDirective,
    Btn,
    Icon,
    Badge,
    Loading,
    Popup,
    MenuItem,
    Tone,
  ],
  providers: [...provideModal()],
})
export class PlansPage {
  protected readonly PERM = PERM;

  protected readonly plans = signal<PlanRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly api = inject(PlansApi);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);

    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (plans) => {
          this.plans.set(plans ?? []);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  protected add(): void {
    this.open(null);
  }

  protected edit(plan: PlanRow): void {
    this.open(plan);
  }

  /** The add-ons, which are a separate call and so a separate modal. */
  protected features(plan: PlanRow): void {
    this.modals
      .open(PlanFeaturesModal, { data: { plan } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.load();
      });
  }

  protected remove(plan: PlanRow): void {
    void this.confirm
      .ask({
        titleKey: 'hd.settings.plans.deleteTitle',
        messageKey: 'hd.settings.plans.deleteMessage',
        color: 'error',
        action: () => this.api.remove(plan.uuid),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('hd.settings.plans.deleted'),
          icon: 'circle-check',
          type: 'success',
        });
        this.load();
      });
  }

  /** `null` opens an empty form; a plan opens it filled. */
  private open(plan: PlanRow | null): void {
    this.modals
      .open(PlanFormModal, { data: { value: plan ?? 'new' } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.load();
      });
  }
}
