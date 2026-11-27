import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, Icon, Option, Select } from '@space/ui';

import {
  AnalyserNetworkCheck,
  AnalyserNetworkInput,
  AnalyserNetworkOutcome,
  ConnectorStatus,
  DesktopService,
  canSetUpNetwork,
} from '../../../core/desktop/desktop';
import { NetworkSettings, checkable, networkProblems } from './network-settings';

/** One line of "set this on the analyser". */
interface AnalyserRow {
  key: 'deviceIp' | 'mask' | 'gateway' | 'lisIp' | 'lisPort' | 'listenPort' | 'protocol';
  value: string;
}

/**
 * An analyser's network, on its form's connection tab (D33): what to type into
 * the analyser, and — in the desktop app, on the PC that holds it — whether
 * this PC is ready for it, with one button that makes it so.
 *
 * Connecting an analyser by TCP fails silently in three places: the PC has no
 * address on the analyser's network, Windows Firewall keeps the analyser out
 * (its network has no internet, so Windows calls it Public, and the "allow
 * this app" prompt's rule is usually for Private only), or the connector is
 * not listening. Each is shown here as a line with a tick or a warning, read
 * from the PC itself by the shell — never assumed from what was typed.
 *
 * In a browser, or on a shell from before, the first half still shows: the
 * settings to type into the analyser are the same wherever they are read.
 */
@Component({
  selector: 'app-analyser-network-panel',
  templateUrl: './analyser-network-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, Alert, Btn, Icon, Option, Select],
})
export class AnalyserNetworkPanel {
  readonly settings = input.required<NetworkSettings>();
  /** The saved analyser — how this PC's connector names its line. Null on a new one. */
  readonly instrumentId = input<string | null>(null);
  readonly name = input('');
  /** "Use this address": the PC is already on the analyser's network under another one. */
  readonly useLisIp = output<string>();

  private readonly desktop = inject(DesktopService);
  /** In the desktop app at all — a browser shows where the checks are. */
  protected readonly inDesktop = this.desktop.present;
  /** A shell that can check and set up this PC; one from before shows only what to set. */
  private readonly bridge = canSetUpNetwork(this.desktop.bridge) ? this.desktop.bridge : null;
  protected readonly canCheckPc = this.bridge !== null;

  protected readonly problems = computed(() =>
    Object.entries(networkProblems(this.settings())).map(([field, code]) => ({ field, code: code as string })),
  );
  protected readonly ready = computed(() => checkable(this.settings()));

  /** What to type into the analyser, in the order its own screens ask. */
  protected readonly analyserRows = computed<AnalyserRow[]>(() => {
    const s = this.settings();
    const protocol = `${(s.protocol || '').toUpperCase()} · TCP`;
    const port = s.port === null ? '' : String(s.port);
    return s.role === 'server'
      ? [
          { key: 'deviceIp', value: s.deviceIp },
          { key: 'mask', value: s.mask },
          { key: 'gateway', value: s.gateway },
          { key: 'lisIp', value: s.lisIp },
          { key: 'lisPort', value: port },
          { key: 'protocol', value: protocol },
        ]
      : [
          { key: 'deviceIp', value: s.deviceIp },
          { key: 'mask', value: s.mask },
          { key: 'gateway', value: s.gateway },
          { key: 'listenPort', value: port },
          { key: 'protocol', value: protocol },
        ];
  });

  // ── this PC ───────────────────────────────────────────────────────────────

  protected readonly checking = signal(false);
  protected readonly result = signal<AnalyserNetworkCheck | null>(null);
  /** The adapter the LIS IP would be added to — the shell's suggestion until the person picks. */
  protected readonly adapter = signal('');
  protected readonly applying = signal(false);
  protected readonly outcome = signal<AnalyserNetworkOutcome | null>(null);
  private readonly status = signal<ConnectorStatus | null>(null);

  /** This PC's connector line for the analyser, live — absent when another PC holds it. */
  protected readonly line = computed(() => {
    const id = this.instrumentId();
    return id ? (this.status()?.instruments ?? []).find((l) => l.id === id) ?? null : null;
  });

  protected readonly address = computed(() => (this.result()?.ok ? this.result()!.address ?? null : null));
  protected readonly firewall = computed(() => (this.result()?.ok ? this.result()!.firewall ?? null : null));
  protected readonly adapters = computed(() => (this.result()?.ok ? this.result()!.adapters ?? [] : []));
  protected readonly pickedAdapter = computed(() => this.adapters().find((a) => a.alias === this.adapter()) ?? null);

  /** Whether the button has anything it may do — another program's block, or another address there, it may not. */
  protected readonly fixable = computed(() => {
    const address = this.address();
    const firewall = this.firewall();
    if (!address || !firewall) return false;
    if (firewall.blockedByOther.length || address.otherOnNetwork) return false;
    return !firewall.ok || (!address.ok && !!this.adapter());
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    const bridge = this.desktop.bridge;
    if (bridge) {
      bridge.status().then((s) => this.status.set(s), () => undefined);
      destroyRef.onDestroy(bridge.onStatus((s) => this.status.set(s)));
    }

    // Read the PC once the settings are complete and have stopped changing.
    // A read is a PowerShell run of a few seconds: never per keystroke.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = '';
    effect(() => {
      const s = this.settings();
      if (!this.bridge || !checkable(s)) return;
      const key = JSON.stringify([s.role, s.port, s.deviceIp, s.mask, s.lisIp]);
      if (key === last) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        last = key;
        void this.check();
      }, 800);
    });
    destroyRef.onDestroy(() => clearTimeout(timer));
  }

  private request(): AnalyserNetworkInput {
    const s = this.settings();
    return {
      role: s.role,
      port: s.port ?? 0,
      deviceIp: s.deviceIp,
      mask: s.mask || '255.255.255.0',
      gateway: s.gateway || undefined,
      lisIp: s.lisIp,
      adapter: this.adapter() || undefined,
      name: this.name() || undefined,
    };
  }

  protected async check(): Promise<void> {
    if (!this.bridge || !this.ready()) return;
    this.checking.set(true);
    this.outcome.set(null);
    try {
      const result = await this.bridge.analyserNetwork(this.request());
      this.result.set(result);
      // The shell's suggestion, until the person picks: the adapter already
      // on the analyser's network, or the only wired one that is up.
      if (!this.adapter() || !result.adapters?.some((a) => a.alias === this.adapter())) {
        this.adapter.set(result.adapters?.find((a) => a.suggested)?.alias ?? '');
      }
    } catch (error) {
      this.result.set({ ok: false, reason: 'failed', message: error instanceof Error ? error.message : String(error) });
    } finally {
      this.checking.set(false);
    }
  }

  /** The firewall's verdict depends on the network type of the adapter the address goes on. */
  protected pickAdapter(alias: string): void {
    if (alias === this.adapter()) return;
    this.adapter.set(alias);
    void this.check();
  }

  protected async apply(): Promise<void> {
    if (!this.bridge || !this.fixable()) return;
    this.applying.set(true);
    try {
      const outcome = await this.bridge.setUpAnalyserNetwork(this.request());
      this.outcome.set(outcome);
      if (outcome.check) this.result.set({ ...outcome.check, ok: true });
      else if (outcome.ok) await this.check();
    } catch (error) {
      this.outcome.set({ ok: false, reason: 'failed', message: error instanceof Error ? error.message : String(error) });
    } finally {
      this.applying.set(false);
    }
  }
}
