import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Badge, Btn, Card, Kpi, SaControl } from '@space/ui';

import { ConnectorState, LineState } from '../../core/desktop/desktop';
import { ThisPcState } from './this-pc.state';

type Tone = 'success' | 'warning' | 'error' | 'neutral';

const STATE_TONE: Partial<Record<ConnectorState, Tone>> = {
  online: 'success',
  offline: 'warning',
  unauthorized: 'error',
  unpaid: 'error',
  'not-configured': 'warning',
};
const LINE_TONE: Partial<Record<LineState, Tone>> = { connected: 'success', listening: 'success', disconnected: 'warning', error: 'error' };

/** What the server address falls back to on a server PC: its own API. */
const LOCAL_API = 'http://127.0.0.1:5000';

/**
 * The analyser connector on this PC: how it is doing, the analysers on it
 * (live), where it sends and with which key, the serial ports this PC has, and
 * what it did lately. The analysers themselves are added and edited on the
 * laboratory's Analysers screen — this is only the PC's side of them.
 *
 * Everything an analyser sent is shown as text, never as markup.
 */
@Component({
  selector: 'app-this-pc-connector',
  imports: [TranslocoDirective, ReactiveFormsModule, Badge, Btn, Card, Kpi, SaControl, DatePipe],
  templateUrl: './connector-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConnectorTab {
  protected readonly state = inject(ThisPcState);
  private readonly transloco = inject(TranslocoService);

  protected readonly serverUrl = new FormControl(this.state.settings()?.serverUrl ?? '', { nonNullable: true });
  protected readonly key = new FormControl('', { nonNullable: true });
  protected readonly saving = signal(false);
  protected readonly testing = signal(false);
  /** The last save's or test's outcome, in words. */
  protected readonly message = signal('');
  protected readonly ports = signal<{ path: string; name: string }[] | null>(null);

  protected readonly status = this.state.status;
  protected readonly stateTone = computed<Tone>(() => STATE_TONE[this.status()?.state ?? 'stopped'] ?? 'neutral');
  /** Why it is not online, when it is not: the shell's error, or "not set up". */
  protected readonly stateDetail = computed(() => {
    const status = this.status();
    if (!status || status.state === 'online') return '';
    return status.state === 'not-configured' ? this.transloco.translate('lis.thisPc.connector.notConfigured') : status.error;
  });
  /** Newest first, as the old window showed them. */
  protected readonly recent = computed(() => (this.status()?.recent ?? []).slice().reverse());
  protected readonly keyHint = computed(() => {
    const settings = this.state.settings();
    return settings?.hasKey
      ? this.transloco.translate('lis.thisPc.connector.keySaved', { hint: settings.keyHint })
      : this.transloco.translate('lis.thisPc.connector.keyNone');
  });

  constructor() {
    void this.loadPorts();
  }

  protected lineTone(state: LineState): Tone {
    return LINE_TONE[state] ?? 'neutral';
  }

  /** The address the laboratory's own implies — the server on this PC, on a server PC. */
  protected suggest(): void {
    this.serverUrl.setValue(this.state.isServer() ? LOCAL_API : (this.state.settings()?.suggestedServer ?? ''));
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    this.message.set('');
    try {
      const result = await this.state.bridge.saveConnector({ serverUrl: this.serverUrl.value, key: this.key.value });
      this.state.adopt(result);
      this.key.setValue('');
      // What was kept, not what was typed: a refused address shows in the notices.
      this.serverUrl.setValue(result.serverUrl ?? '');
      if (result.saved === 'cancelled') this.message.set(this.transloco.translate('lis.thisPc.connector.serverUnchanged'));
      else if (result.saveProblems.length) this.message.set(this.transloco.translate('lis.thisPc.connector.refused'));
      else this.message.set(this.transloco.translate('lis.thisPc.saved'));
    } finally {
      this.saving.set(false);
    }
  }

  /** Tries the address and key as typed, without saving them. */
  protected async test(): Promise<void> {
    this.testing.set(true);
    this.message.set(this.transloco.translate('lis.thisPc.connector.testing'));
    try {
      const server = this.serverUrl.value || (this.state.isServer() ? LOCAL_API : (this.state.settings()?.suggestedServer ?? ''));
      const result = await this.state.bridge.test(server, this.key.value);
      const words = (key: string, values?: Record<string, unknown>) => this.transloco.translate(`lis.thisPc.connector.${key}`, values);
      if (result.ok) this.message.set(words('testOk', { name: result.connector, n: result.instruments }));
      else if (result.message === 'missing') this.message.set(words('testMissing'));
      else if (result.status === 401) this.message.set(words('testUnauthorized'));
      else if (result.status === 402 || result.status === 403) this.message.set(words('testUnpaid'));
      else this.message.set(words('testFailed', { why: result.message || result.status }));
    } finally {
      this.testing.set(false);
    }
  }

  protected async loadPorts(): Promise<void> {
    try {
      this.ports.set(await this.state.bridge.ports());
    } catch {
      this.ports.set([]);
    }
  }

  protected openLogs(): void {
    void this.state.bridge.openLogs();
  }
}
