/** Lab identity — the letterhead on every receipt and printed report. */
import { Injectable, computed } from '@angular/core';

import { Stored } from './local-db';
import { DEFAULT_SETTINGS, LabSettings } from './models';

@Injectable({ providedIn: 'root' })
export class SettingsStore {
  private readonly stored = new Stored<LabSettings>('settings', DEFAULT_SETTINGS);

  /** Merged over the defaults so a backup from an older version stays valid. */
  readonly settings = computed<LabSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...(this.stored.value() ?? {}),
  }));

  readonly labName = computed(() => this.settings().labName);

  save(settings: LabSettings): void {
    this.stored.set({
      labName: settings.labName.trim() || DEFAULT_SETTINGS.labName,
      phone: settings.phone.trim(),
      address: settings.address.trim(),
      receiptNote: settings.receiptNote.trim(),
    });
  }
}
