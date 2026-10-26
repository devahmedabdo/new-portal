import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, SaControl, Selection } from '@space/ui';
import { merge } from 'rxjs';

import { DesktopProfile } from '../../core/desktop/desktop';
import { ThisPcState } from './this-pc.state';

/** Pairing refusals worded in `lis.thisPc.settings.pairFailed.*`; anything else is "unreachable: why". */
const PAIR_REFUSALS = new Set(['wrong-code', 'no-code', 'host-not-proved', 'device-limit', 'too-many-attempts', 'https-required', 'cancelled']);

/**
 * What this PC is to the laboratory — online at an address, the laboratory's
 * server (on its own, or for its network), or a PC of a laboratory whose server
 * is on the network — and how the desktop app starts.
 *
 * Changing what this PC is asks first, in the shell's own dialog, because
 * afterwards the window shows another place's records; then the window opens
 * the new one and this page goes with it. Installing the server is not here:
 * the shell's settings window does it, before there is a laboratory to open.
 */
@Component({
  selector: 'app-this-pc-settings',
  imports: [TranslocoDirective, ReactiveFormsModule, Alert, Btn, Card, SaControl, Selection],
  templateUrl: './settings-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsTab {
  protected readonly state = inject(ThisPcState);
  private readonly transloco = inject(TranslocoService);

  private readonly loaded = this.state.settings();
  protected readonly form = new FormGroup({
    profile: new FormControl<DesktopProfile>(this.loaded?.profile ?? 'online', { nonNullable: true }),
    cloudUrl: new FormControl(this.loaded?.cloudUrl ?? '', { nonNullable: true }),
    hostUrl: new FormControl(this.loaded?.host?.url ?? '', { nonNullable: true }),
    code: new FormControl('', { nonNullable: true }),
  });
  protected readonly openAtLogin = new FormControl(this.loaded?.openAtLogin ?? false, { nonNullable: true });
  protected readonly startHidden = new FormControl(this.loaded?.startHidden ?? false, { nonNullable: true });

  protected readonly chosen = toSignal(this.form.controls.profile.valueChanges, { initialValue: this.form.controls.profile.value });
  protected readonly saving = signal(false);
  protected readonly message = signal('');

  constructor() {
    // A preference is saved as it is switched: there is nothing to confirm.
    merge(this.openAtLogin.valueChanges, this.startHidden.valueChanges)
      .pipe(takeUntilDestroyed())
      .subscribe(() => void this.savePreferences());
  }

  protected async save(): Promise<void> {
    const { profile, cloudUrl, hostUrl, code } = this.form.getRawValue();
    this.saving.set(true);
    this.message.set(profile === 'client' ? this.transloco.translate('lis.thisPc.settings.pairing') : '');
    try {
      if (profile === 'client') {
        const result = await this.state.bridge.pair(hostUrl, code);
        this.form.controls.code.setValue('');
        if (result.ok) {
          this.state.adopt(result.settings);
          this.message.set(this.transloco.translate('lis.thisPc.settings.paired', { url: result.settings?.host.url ?? hostUrl }));
        } else {
          const reason = result.reason && PAIR_REFUSALS.has(result.reason) ? result.reason : 'unreachable';
          this.message.set(this.transloco.translate(`lis.thisPc.settings.pairFailed.${reason}`, { why: result.message ?? result.reason ?? '' }));
        }
        return;
      }
      const result = await this.state.bridge.changeDeployment({ profile, cloudUrl });
      if (result.ok) {
        this.state.adopt(result.settings);
        this.message.set(this.transloco.translate('lis.thisPc.saved'));
      } else if (result.reason === 'cancelled') {
        this.message.set(this.transloco.translate('lis.thisPc.settings.deploymentCancelled'));
      } else if (result.reason === 'not-installed') {
        this.message.set(this.transloco.translate('lis.thisPc.settings.notInstalled'));
      } else if (result.problems?.length) {
        this.message.set(result.problems.map((problem) => this.state.describe(problem)).join(' · '));
      } else {
        this.message.set(this.transloco.translate('lis.thisPc.settings.failed', { why: result.reason ?? '' }));
      }
    } finally {
      this.saving.set(false);
    }
  }

  /** The shell's settings window, where the laboratory server is installed. */
  protected installServer(): void {
    void this.state.bridge.openSettings();
  }

  private async savePreferences(): Promise<void> {
    const result = await this.state.bridge.savePreferences({ openAtLogin: this.openAtLogin.value, startHidden: this.startHidden.value });
    this.state.adopt(result);
  }
}
