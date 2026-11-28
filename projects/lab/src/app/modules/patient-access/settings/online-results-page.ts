import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { Alert, Btn, Loading, Selection, ToastService } from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { PatientAccessSettingsApi } from '../data-access/patient-access.api';
import { PatientAccessSettings, PatientAccessSettingsPatch } from '../data-access/patient-access.models';
import { copyText } from '../shared/copy-text';
import { HomeVisitSettingsCard } from '../../home-visits/home-visit-settings';

/**
 * `/online-results` — whether the laboratory's patients can read their results
 * online, and how: the QR on every report, holding back what is unpaid, and
 * the address its patients sign in on.
 *
 * Each switch saves as it is flipped: three independent choices, none of which
 * needs the others to make sense, and a Save button under three switches is a
 * step somebody forgets.
 */
@Component({
  selector: 'app-online-results-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, RouterLink, Alert, Btn, Loading, Selection, HomeVisitSettingsCard],
  templateUrl: './online-results-page.html',
})
export class OnlineResultsPage {
  private readonly api = inject(PatientAccessSettingsApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected readonly canEdit = inject(PermissionsService).has(PERM.labProfileUpdate);
  protected readonly settings = signal<PatientAccessSettings | null>(null);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly saving = signal<keyof PatientAccessSettingsPatch | null>(null);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api.settings().subscribe({
      next: (settings) => {
        this.settings.set(settings);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.failed.set(true);
      },
    });
  }

  protected save(key: keyof PatientAccessSettingsPatch, value: boolean): void {
    const before = this.settings();
    if (!before || before[key] === value) return;
    // Shown at once; put back if the server refuses (the error toast says why).
    this.settings.set({ ...before, [key]: value });
    this.saving.set(key);
    this.api.save({ [key]: value }).subscribe({
      next: (settings) => {
        this.settings.set(settings);
        this.saving.set(null);
        this.toaster.show({ message: this.transloco.translate('lis.onlineResults.saved'), icon: 'circle-check', type: 'success' });
      },
      error: () => {
        this.settings.set(before);
        this.saving.set(null);
      },
    });
  }

  protected async copy(url: string): Promise<void> {
    const done = await copyText(url);
    this.toaster.show({
      message: this.transloco.translate(done ? 'lis.onlineResults.copied' : 'lis.onlineResults.copyFailed'),
      icon: done ? 'circle-check' : 'circle-error',
      type: done ? 'success' : 'error',
    });
  }
}
