import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { Alert, Badge, Btn, Card, Kpi, SaControl, Selection } from '@space/ui';

import { ConnectorState, DesktopProfile, LAB_CLOUD_URL } from '../../core/desktop/desktop';
import { InstallPanel } from './install-panel';
import { SetupBranch } from './setup-branch';
import { SetupContinued } from './setup-continued';
import { SetupDone } from './setup-done';
import { SetupState } from './setup.state';

type Tone = 'success' | 'warning' | 'error' | 'neutral';
const STATE_TONE: Partial<Record<ConnectorState, Tone>> = { online: 'success', offline: 'warning', unauthorized: 'error', unpaid: 'error', 'not-configured': 'warning' };

/** Pairing refusals worded in `lis.setup.pairFailed.*`; anything else is "unreachable: why". */
const PAIR_REFUSALS = new Set(['wrong-code', 'no-code', 'host-not-proved', 'device-limit', 'too-many-attempts', 'https-required', 'cancelled']);

/**
 * `/setup` — setting up this PC, in the shell's settings window (D22): the
 * first run, installing the laboratory server, pairing with one, and pointing
 * at another laboratory when the one set cannot be reached — whatever has to
 * work before, or without, a laboratory page. Plus a summary of the connector
 * and the server; the rest of this PC is the laboratory page's *This PC* (D21).
 *
 * Three modes (D24). The first run on a PC with no server is ACTIVATION: the
 * key and the owner's account, with the two other answers (a PC on the
 * laboratory's network, a laboratory online) offered beneath — choosing one
 * leads to the settings. Once the server is in, DONE: the result and the
 * recovery sheet, alone — or, when a laboratory found on a drive was carried on
 * with (D39), CONTINUED: it and its licence — or, for a BRANCH SERVER (D40), its
 * passphrase and its steps until it holds the laboratory. Otherwise the
 * SETTINGS, as before.
 *
 * The shell shows this app's OWN bundled build here, from its own scheme, and
 * answers this window's bridge for that page alone: the screen exists only
 * there (`setupGuard`).
 */
@Component({
  selector: 'app-setup-page',
  imports: [TranslocoDirective, ReactiveFormsModule, Alert, Badge, Btn, Card, Kpi, SaControl, Selection, InstallPanel, SetupBranch, SetupContinued, SetupDone],
  templateUrl: './setup-page.html',
  providers: [SetupState],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupPage {
  protected readonly state = inject(SetupState);
  private readonly transloco = inject(TranslocoService);
  private readonly lang = inject(LangService);

  protected readonly form = new FormGroup({
    profile: new FormControl<DesktopProfile>('online', { nonNullable: true }),
    cloudUrl: new FormControl('', { nonNullable: true }),
    hostUrl: new FormControl('', { nonNullable: true }),
    code: new FormControl('', { nonNullable: true }),
  });
  protected readonly chosen = toSignal(this.form.controls.profile.valueChanges, { initialValue: this.form.controls.profile.value });
  protected readonly saving = signal(false);
  protected readonly pairing = signal(false);
  protected readonly message = signal('');
  protected readonly pairMessage = signal('');
  /** The first run's other answers were chosen: the settings, not the activation. */
  private readonly otherWay = signal(false);

  protected readonly mode = computed<'loading' | 'activate' | 'done' | 'continued' | 'branch' | 'settings'>(() => {
    if (this.state.finished()) return 'done';
    if (this.state.continued()) return 'continued';
    if (this.state.branchFinished()) return 'branch';
    const info = this.state.installInfo();
    if (!this.state.settings() || !info) return 'loading';
    // A branch server that does not hold the laboratory yet (D40): its steps first — nobody can sign in before.
    const branch = this.state.branch();
    if (branch?.installed && branch.view && !branch.view.firstSyncedAt) return 'branch';
    return this.state.firstRun() && !info.installed && !this.otherWay() ? 'activate' : 'settings';
  });

  protected readonly status = this.state.status;
  protected readonly stateTone = computed<Tone>(() => STATE_TONE[this.status()?.state ?? 'stopped'] ?? 'neutral');
  /** Why the connector is not online, when it is not. */
  protected readonly stateDetail = computed(() => {
    const status = this.status();
    if (!status || status.state === 'online') return '';
    return status.state === 'not-configured' ? this.transloco.translate('lis.setup.notConfigured') : status.error;
  });
  protected readonly connectionLabel = computed(() => {
    const connection = this.state.connection();
    if (!connection) return '—';
    return this.lang.lang() === 'en' ? connection.label.en : connection.label.ar;
  });
  protected readonly connectionTrouble = computed(() => {
    const state = this.state.connection()?.state;
    return !!state && state !== 'connected' && state !== 'not-set-up';
  });
  /** A server is chosen, and there is none on this PC: installing it comes first. */
  protected readonly offerInstall = computed(() => {
    const chosen = this.chosen();
    const info = this.state.installInfo();
    return (chosen === 'standalone' || chosen === 'host') && !!info && !info.installed;
  });
  protected readonly notices = computed(() => {
    const settings = this.state.settings();
    if (!settings) return [];
    const lines = settings.recovery ? [this.transloco.translate(`lis.setup.recovery.${settings.recovery}`)] : [];
    return [...lines, ...settings.problems.map((problem) => this.state.describe(problem))];
  });

  constructor() {
    // The form starts from what is saved — once, when the shell first answers.
    let filled = false;
    effect(() => {
      const settings = this.state.settings();
      if (!settings || filled) return;
      filled = true;
      untracked(() => {
        this.form.patchValue({ profile: settings.profile ?? 'online', cloudUrl: settings.cloudUrl || LAB_CLOUD_URL, hostUrl: settings.host?.url ?? '' });
        // The tray and the menus speak the shell's language; this window follows it.
        if (settings.language !== this.lang.lang()) this.lang.set(settings.language);
      });
    });
  }

  /** The first run's other answers: this PC is not the laboratory's server. */
  protected choose(choice: 'online' | 'client'): void {
    this.form.controls.profile.setValue(choice);
    if (choice === 'online' && !this.form.controls.cloudUrl.value) this.form.controls.cloudUrl.setValue(LAB_CLOUD_URL);
    this.otherWay.set(true);
    const target = choice === 'online' ? '[data-cloud-url]' : '[data-client]';
    setTimeout(() => document.querySelector(target)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' }));
  }

  /** What this PC is, and the language — the shell asks first before what the window opens changes. */
  protected async save(): Promise<void> {
    const { profile, cloudUrl } = this.form.getRawValue();
    this.saving.set(true);
    this.message.set('');
    try {
      const result = await this.state.bridge.saveSettings({ profile, cloudUrl, language: this.lang.lang() === 'en' ? 'en' : 'ar' });
      this.state.adopt(result);
      // What was kept, not what was typed: a refused address stays in the notice.
      this.form.controls.cloudUrl.setValue(result.cloudUrl ?? '');
      const lines = result.saveProblems.length ? result.saveProblems.map((problem) => this.state.describe(problem)) : [this.transloco.translate('lis.setup.saved')];
      if (result.deployment === 'cancelled') lines.push(this.transloco.translate('lis.setup.deploymentCancelled'));
      this.message.set(lines.join(' · '));
    } finally {
      this.saving.set(false);
    }
  }

  /** Pairs with the laboratory server on the network; the shell asks first when this PC already shows a laboratory. */
  protected async pair(): Promise<void> {
    const { hostUrl, code } = this.form.getRawValue();
    this.pairing.set(true);
    this.pairMessage.set(this.transloco.translate('lis.setup.pairing'));
    try {
      const result = await this.state.bridge.pair(hostUrl, code);
      this.form.controls.code.setValue('');
      if (result.ok) {
        this.state.adopt(result.settings);
        this.pairMessage.set(this.transloco.translate('lis.setup.paired', { url: result.settings?.host.url ?? hostUrl }));
        return;
      }
      const reason = result.reason && PAIR_REFUSALS.has(result.reason) ? result.reason : 'unreachable';
      this.pairMessage.set(this.transloco.translate(`lis.setup.pairFailed.${reason}`, { why: result.message ?? result.reason ?? '' }));
    } finally {
      this.pairing.set(false);
    }
  }

  /**
   * The window's language, and the tray's with it. Saved to the shell FIRST:
   * the lab app changes language by reloading the page, and a save after it
   * would never run.
   */
  protected async toggleLanguage(): Promise<void> {
    const next = this.lang.lang() === 'ar' ? 'en' : 'ar';
    this.state.adopt(await this.state.bridge.saveSettings({ language: next }));
    this.lang.set(next);
  }

  protected openLab(): void {
    void this.state.bridge.openLab();
  }

  protected openLogs(): void {
    void this.state.bridge.openLogs();
  }
}
