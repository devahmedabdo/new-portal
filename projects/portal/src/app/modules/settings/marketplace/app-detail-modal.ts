import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { ModalShell } from '@space-ui/modal';
import { Alert, Btn, Loading } from '@space-ui/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { MarketplaceApi } from '../data-access/settings.api';
import {
  MARKETPLACE_STATUS,
  MarketplaceAppDetail,
} from '../data-access/settings.models';
import { MarketplaceStatusBadge } from './marketplace-status-badge';

export interface AppDetailData {
  uuid: string;
}

/** One external link on the detail sheet. */
interface AppLink {
  labelKey: string;
  url: string;
}

/**
 * Everything a reviewer needs to judge a third-party app, read-only.
 *
 * The one write is the shortcut in the footer: an app sitting in review can be
 * accepted from here without going back to the list. Every other transition
 * goes through the status form, because those either need a reason or are not
 * the obvious next step.
 */
@Component({
  selector: 'app-app-detail-modal',
  templateUrl: './app-detail-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    ModalShell,
    Alert,
    Btn,
    Loading,
    HasPermDirective,
    MarketplaceStatusBadge,
  ],
})
export class AppDetailModal {
  protected readonly PERM = PERM;
  protected readonly CANCELLED = MARKETPLACE_STATUS.cancelled;

  private readonly api = inject(MarketplaceApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly uuid = inject<AppDetailData>(DIALOG_DATA).uuid;

  protected readonly app = signal<MarketplaceAppDetail | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly accepting = signal(false);

  /** Under review is the only state with an obvious one-click next step. */
  protected readonly canAccept = computed(
    () => this.app()?.status === MARKETPLACE_STATUS.underReview,
  );

  /**
   * The four marketing links, collapsed to the ones the developer supplied.
   * Rendering them as a list rather than four `@if` blocks keeps the template
   * from repeating the same anchor four times.
   */
  protected readonly links = computed<AppLink[]>(() => {
    const app = this.app();
    if (!app) return [];
    const candidates: AppLink[] = [
      { labelKey: 'hd.settings.marketplace.links.website', url: app.website_url ?? '' },
      { labelKey: 'hd.settings.marketplace.links.terms', url: app.terms_url ?? '' },
      { labelKey: 'hd.settings.marketplace.links.privacy', url: app.private_url ?? '' },
      { labelKey: 'hd.settings.marketplace.links.pricing', url: app.pricing_url ?? '' },
    ];
    return candidates.filter((link) => !!link.url);
  });

  constructor() {
    this.load();
  }

  /** Accept straight from the sheet, then hand the list a reason to refresh. */
  protected accept(): void {
    const app = this.app();
    if (!app || this.accepting()) return;

    this.accepting.set(true);
    this.api
      .setStatus(app.uuid, { status: MARKETPLACE_STATUS.accepted })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.accepting.set(false);
          this.dialogRef.close(true);
        },
        error: () => this.accepting.set(false),
      });
  }

  private load(): void {
    this.api
      .get(this.uuid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (app) => {
          this.app.set(app);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }
}
