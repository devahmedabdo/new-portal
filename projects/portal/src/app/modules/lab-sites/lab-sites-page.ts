import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Alert, Badge, Btn, ToastService } from '@space/ui';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';

import { SiteCountsService } from '../../core/errors/site-counts.service';
import { PERM } from '../../core/permissions/perm-keys';
import { LabSiteRow, LabSitesApi, LabSiteState } from './data-access/lab-sites.api';
import { LabSiteUntilData, LabSiteUntilModal } from './lab-site-until-modal';

const TONE: Record<LabSiteState, 'error' | 'warning' | 'success' | 'neutral'> = {
  due: 'error',
  soon: 'warning',
  live: 'success',
  held: 'neutral',
};

/**
 * Lab websites (`/lab-sites`): every laboratory page at `<code>.spacea.dev`, the
 * day its free first year ends — the pages past it first — and stopping a page
 * (kept, not deleted) or running it again. The owner, 2026-11-29. See the admin
 * API's `modules/lab-sites/FRONTEND.md`.
 */
@Component({
  selector: 'app-lab-sites-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Badge, Btn, Alert, DatePipe, LocalizedPipe, HasPermDirective],
  providers: [...provideModal()],
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4" data-lab-sites>
        <sa-alert color="primary">
          <strong class="block">{{ t('portal.labSites.freeYearTitle') }}</strong>
          <span class="text-sm">{{ t('portal.labSites.freeYearHint') }}</span>
        </sa-alert>

        @if (failed()) {
          <sa-alert color="error">{{ t('portal.labSites.loadFailed') }}</sa-alert>
        } @else if (loading() && !rows().length) {
          <p class="py-10 text-center text-sm text-ink-secondary">{{ t('common.loading') }}</p>
        } @else if (!rows().length) {
          <p class="rounded-xl border border-dashed border-line py-10 text-center text-sm text-ink-secondary" data-lab-sites-empty>{{ t('portal.labSites.empty') }}</p>
        } @else {
          <p class="text-sm text-ink-secondary">{{ t('portal.labSites.counts', { all: rows().length, due: due() }) }}</p>
          <div class="overflow-x-auto rounded-xl border border-line bg-surface">
            <table class="w-full text-sm">
              <thead class="border-b border-line text-start text-xs text-ink-secondary">
                <tr>
                  <th class="px-4 py-3 text-start font-medium">{{ t('portal.labSites.fields.lab') }}</th>
                  <th class="px-4 py-3 text-start font-medium">{{ t('portal.labSites.fields.page') }}</th>
                  <th class="px-4 py-3 text-start font-medium">{{ t('portal.labSites.fields.joinedAt') }}</th>
                  <th class="px-4 py-3 text-start font-medium">{{ t('portal.labSites.fields.until') }}</th>
                  <th class="px-4 py-3 text-start font-medium">{{ t('portal.labSites.fields.state') }}</th>
                  <th class="w-px px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                @for (row of rows(); track row.tenantId) {
                  <tr class="border-b border-line last:border-0" [attr.data-lab-site-row]="row.code">
                    <td class="px-4 py-3">
                      <span class="block font-medium text-ink">{{ (row.name | localized) || row.code }}</span>
                      <span class="flex items-center gap-2 text-xs text-ink-secondary">
                        <span dir="ltr">{{ row.code }}</span>
                        <sa-badge [color]="row.hosting === 'offline' ? 'primary' : 'neutral'" [full_rounded]="true">{{ t('portal.labSites.hosting.' + row.hosting) }}</sa-badge>
                      </span>
                    </td>
                    <td class="px-4 py-3">
                      @if (row.url && row.state !== 'held' && row.siteState === 'published') {
                        <a class="text-primary-600 hover:underline dark:text-primary-400" dir="ltr" [href]="row.url" target="_blank" rel="noopener">{{ host(row.url) }}</a>
                      } @else {
                        <span class="text-xs text-ink-secondary" dir="ltr">{{ row.url ? host(row.url) : '—' }}</span>
                      }
                    </td>
                    <td class="px-4 py-3 text-xs text-ink-secondary">{{ row.joinedAt ? (row.joinedAt | date: 'yyyy-MM-dd') : '—' }}</td>
                    <td class="px-4 py-3">
                      <span class="block">{{ row.until ? (row.until | date: 'yyyy-MM-dd') : '—' }}</span>
                      <span class="block text-xs text-ink-secondary">{{ t(row.untilSet ? 'portal.labSites.untilSet' : 'portal.labSites.untilFree') }}</span>
                    </td>
                    <td class="px-4 py-3">
                      <sa-badge [color]="tone(row.state)" [full_rounded]="true" [attr.data-lab-site-state]="row.state">{{ t('portal.labSites.states.' + row.state) }}</sa-badge>
                      <span class="mt-1 block text-xs text-ink-secondary">{{ stateLine(row) }}</span>
                    </td>
                    <td class="px-4 py-3">
                      <div *appHasPerm="PERM.tenantsUpdate" class="flex items-center justify-end gap-1">
                        <sa-btn variant="" icon="calendar" (clicked)="changeUntil(row)" data-lab-site-until-open>{{ t('portal.labSites.changeUntil') }}</sa-btn>
                        @if (row.state === 'held') {
                          <sa-btn variant="" color="success" icon="play" (clicked)="resume(row)" data-lab-site-resume>{{ t('portal.labSites.resume') }}</sa-btn>
                        } @else if (row.siteState === 'published') {
                          <sa-btn variant="" color="error" icon="pause" (clicked)="stop(row)" data-lab-site-stop>{{ t('portal.labSites.stop') }}</sa-btn>
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    </ng-container>
  `,
})
export class LabSitesPage {
  private readonly api = inject(LabSitesApi);
  private readonly counts = inject(SiteCountsService);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly PERM = PERM;

  protected readonly rows = signal<LabSiteRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly due = computed(() => this.rows().filter((r) => r.state === 'due').length);

  constructor() {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.rows.set(rows ?? []);
          this.failed.set(false);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  private changed(): void {
    this.load();
    this.counts.refresh();
  }

  protected tone(state: LabSiteState) {
    return TONE[state] ?? 'neutral';
  }

  protected host(url: string): string {
    return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  }

  /** Days left, days over, or who stopped it and when. */
  protected stateLine(row: LabSiteRow): string {
    const tr = (key: string, params?: Record<string, unknown>) => this.transloco.translate(key, params);
    if (row.state === 'held') return tr('portal.labSites.heldLine', { who: row.heldBy || '—', at: row.heldAt ? row.heldAt.slice(0, 10) : '' });
    if (row.daysLeft === null) return '';
    return row.daysLeft <= 0 ? tr('portal.labSites.daysOver', { days: -row.daysLeft }) : tr('portal.labSites.daysLeft', { days: row.daysLeft });
  }

  protected changeUntil(row: LabSiteRow): void {
    const ref = this.modals.open(LabSiteUntilModal, { data: { site: row } satisfies LabSiteUntilData }, 'top');
    ref.closed.subscribe((changed) => {
      if (changed) this.changed();
    });
  }

  protected stop(row: LabSiteRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.labSites.stopTitle',
        messageKey: 'portal.labSites.stopMessage',
        color: 'error',
        action: () => this.api.stop(row.tenantId),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'pause', message: this.transloco.translate('portal.labSites.stopped'), type: 'warning' });
        this.changed();
      });
  }

  protected resume(row: LabSiteRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.labSites.resumeTitle',
        messageKey: 'portal.labSites.resumeMessage',
        color: 'success',
        action: () => this.api.resume(row.tenantId),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'play', message: this.transloco.translate('portal.labSites.resumed'), type: 'success' });
        this.changed();
      });
  }
}
