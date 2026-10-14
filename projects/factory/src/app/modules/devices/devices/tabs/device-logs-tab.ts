import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Btn, Card } from '@space/ui';

import { DevicesApi } from '../../data-access/devices.api';
import { DeviceEventRow } from '../../data-access/devices.models';

/**
 * The diagnostic log — connections, errors and commands only.
 *
 * ## Its own endpoint, not a client-side filter of the events tab
 *
 * A polled scale emits a reading a second. Pulling a thousand weights to show
 * ten failures would be slow, and worse: the failures older than the thousandth
 * reading would be missing entirely, so the log would appear empty on precisely
 * the device that has been failing all morning.
 *
 * ## The error text is verbatim
 *
 * `ECONNREFUSED` and `ETIMEDOUT` send an electrician to two different places —
 * nothing is listening on that port, versus the cable is out. A translated
 * "connection failed" loses that, so the raw message is shown in monospace and
 * the platform's own truncation is the only thing shortening it.
 *
 * A credential can never appear here: `recordDiagnostic` redacts anything whose
 * key looks like a secret before the event is written, so the redaction is in
 * the stored row rather than in this rendering.
 */
@Component({
  selector: 'app-device-logs-tab',
  templateUrl: './device-logs-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, Card, Badge, Btn],
})
export class DeviceLogsTab implements OnInit {
  readonly deviceId = input.required<string>();

  private readonly api = inject(DevicesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly rows = signal<DeviceEventRow[]>([]);
  protected readonly loading = signal(false);

  /** See the note on `DeviceLiveTab`: a required input is not readable yet
   *  in the constructor. */
  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .logs(this.deviceId(), { limit: 200 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.rows.set(rows ?? []);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  protected tone(row: DeviceEventRow): 'error' | 'success' | 'primary' | 'neutral' {
    if (row.eventType === 'error') return 'error';
    if (row.eventType === 'command') return 'primary';
    if (row.eventType === 'connection') return 'success';
    return 'neutral';
  }

  /** The message, plus the diagnostics that explain it. */
  protected detail(row: DeviceEventRow): string {
    const parts: string[] = [];
    if (row.message) parts.push(row.message);

    for (const source of [row.payload, row.metadata]) {
      for (const [key, value] of Object.entries(source ?? {})) {
        if (value === undefined || value === null || value === '') continue;
        parts.push(`${key}=${typeof value === 'object' ? JSON.stringify(value) : value}`);
      }
    }

    return parts.length ? parts.join('  ·  ') : '—';
  }
}
