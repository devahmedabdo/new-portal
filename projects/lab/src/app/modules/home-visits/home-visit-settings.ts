import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Alert, Btn, Loading, SaControl, Selection, ToastService } from '@space/ui';

import { PERM } from '../../core/permissions/perm-keys';
import { copyText } from '../patient-access/shared/copy-text';
import { HomeVisitsApi } from './data-access/home-visits.api';
import { HomeVisitSettings, HomeVisitSettingsPatch } from './data-access/home-visits.models';

/**
 * The laboratory's home visits, on its *Patients' results online* page: whether
 * patients may book one on its page, the visit's charge (or "on the phone"),
 * and a note shown above the form — the areas covered, the hours, fasting.
 *
 * The switch saves as it is flipped; the charge and the note on their own
 * Save, since they are typed.
 */
@Component({
  selector: 'app-home-visit-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, ReactiveFormsModule, RouterLink, LocalizedPipe, Alert, Btn, Loading, SaControl, Selection],
  template: `
    <ng-container *transloco="let t">
      <section class="flex flex-col gap-4 rounded-2xl border border-edge bg-panel p-4" data-home-visit-settings>
        <div>
          <h2 class="font-semibold text-ink">{{ t('lis.homeVisits.settings.title') }}</h2>
          <p class="text-sm text-ink-secondary">{{ t('lis.homeVisits.settings.intro') }}</p>
          <p class="mt-1 text-xs text-ink-secondary">{{ t('lis.homeVisits.settings.photosKept') }}</p>
        </div>

        @if (loading()) {
          <sa-loading classes="h-20"></sa-loading>
        } @else if (settings(); as s) {
          @if (!s.available) {
            <sa-alert color="warning">{{ t('lis.homeVisits.settings.unavailable') }}</sa-alert>
          } @else {
            <sa-selection type="switch" [ngModel]="s.enabled" (ngModelChange)="toggle($event)" [disabled]="!canEdit"
              [loading]="saving() === 'enabled'" data-home-visit-enabled>
              {{ t('lis.homeVisits.settings.enabled') }}
              <span selection-helper class="block text-xs font-normal text-ink-secondary">{{ t('lis.homeVisits.settings.enabledHint') }}</span>
            </sa-selection>

            @if (s.enabled) {
              <div class="grid gap-4 sm:grid-cols-[12rem_1fr]">
                <sa-control [formControl]="fee" type="number" [min]="0" [readonly]="!canEdit"
                  [label]="t('lis.homeVisits.settings.fee', { money: (s.money | localized) })"
                  [hint]="t('lis.homeVisits.settings.feeHint')" data-home-visit-fee-field></sa-control>
                <sa-control [formControl]="note" type="textarea" [rows]="2" [readonly]="!canEdit"
                  [label]="t('lis.homeVisits.settings.note')" [placeholder]="t('lis.homeVisits.settings.notePlaceholder')"></sa-control>
              </div>
              @if (canEdit) {
                <div>
                  <sa-btn variant="primary" [loading]="saving() === 'details'" (clicked)="saveDetails()" data-home-visit-settings-save>
                    {{ t('common.save') }}
                  </sa-btn>
                </div>
              }

              @if (s.bookingUrl; as url) {
                <div class="flex flex-col gap-1">
                  <p class="text-sm text-ink-secondary">{{ t('lis.homeVisits.settings.bookingUrl') }}</p>
                  <div class="flex flex-wrap items-center gap-2">
                    <bdi class="min-w-0 grow break-all rounded bg-panel-active px-2 py-1 font-mono text-sm select-all" dir="ltr" data-home-visit-booking-url>{{ url }}</bdi>
                    <sa-btn icon="copy" (clicked)="copy(url)">{{ t('common.copy') }}</sa-btn>
                  </div>
                </div>
              }
              <a routerLink="/home-visits" class="text-sm font-medium text-primary-700 hover:underline dark:text-primary-300">{{ t('lis.homeVisits.settings.openList') }}</a>
            }
          }
        }
      </section>
    </ng-container>
  `,
})
export class HomeVisitSettingsCard {
  private readonly api = inject(HomeVisitsApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected readonly canEdit = inject(PermissionsService).has(PERM.labProfileUpdate);
  protected readonly settings = signal<HomeVisitSettings | null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal<'enabled' | 'details' | null>(null);

  protected readonly fee = new FormControl<number | null>(null);
  protected readonly note = new FormControl('', { nonNullable: true });

  constructor() {
    this.api.settings().subscribe({
      next: (settings) => this.adopt(settings),
      error: () => this.loading.set(false),
    });
  }

  protected toggle(enabled: boolean): void {
    this.patch({ enabled }, 'enabled');
  }

  protected saveDetails(): void {
    const raw = this.fee.value as number | string | null;
    const fee = raw === null || raw === '' ? null : Number(raw);
    this.patch({ fee: fee !== null && Number.isFinite(fee) && fee >= 0 ? fee : null, note: this.note.value.trim() }, 'details');
  }

  protected async copy(url: string): Promise<void> {
    const done = await copyText(url);
    this.toaster.show({
      message: this.transloco.translate(done ? 'lis.onlineResults.copied' : 'lis.onlineResults.copyFailed'),
      icon: done ? 'circle-check' : 'circle-error',
      type: done ? 'success' : 'error',
    });
  }

  private patch(patch: HomeVisitSettingsPatch, what: 'enabled' | 'details'): void {
    const before = this.settings();
    if (!before || this.saving()) return;
    this.settings.set({ ...before, ...patch });
    this.saving.set(what);
    this.api.saveSettings(patch).subscribe({
      next: (settings) => {
        this.saving.set(null);
        this.adopt(settings);
        this.toaster.show({ message: this.transloco.translate('lis.onlineResults.saved'), icon: 'circle-check', type: 'success' });
      },
      error: () => {
        this.saving.set(null);
        this.settings.set(before);
      },
    });
  }

  private adopt(settings: HomeVisitSettings): void {
    this.settings.set(settings);
    this.fee.setValue(settings.fee);
    this.note.setValue(settings.note);
    this.loading.set(false);
  }
}
