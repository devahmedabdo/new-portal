import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { ModalService, provideModal } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Loading,
  Tab,
  TabContent,
  Tabs,
  ToastService,
} from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { DevicesApi } from '../data-access/devices.api';
import {
  DeviceCapabilityName,
  DeviceCapabilityReport,
  DeviceConnectionTestResult,
  DeviceRow,
  deviceStatusTone,
  formatMinutes,
  minutesSince,
  statusIsStale,
} from '../data-access/devices.models';
import { DeviceFormModal } from './device-form-modal';
import { DeviceEventsTab } from './tabs/device-events-tab';
import { DeviceLiveTab } from './tabs/device-live-tab';
import { DeviceLogsTab } from './tabs/device-logs-tab';

/** The header's status refresh. Cheap — it is seven fields. */
const STATUS_INTERVAL_MS = 5_000;

/**
 * One device, whole (`/devices/:id`).
 *
 * The register answers "what is out there"; this answers every question about
 * one machine, which is the shape commissioning actually takes — somebody
 * standing beside a scale with a laptop, asking why it is not reading.
 *
 * ## The tabs are the diagnostic ladder, in order
 *
 * Overview (is it alive), Configuration (what did we tell it), Live data (what
 * is it saying now), Events (what has it said), Logs (what went wrong), and
 * Capabilities (what can we ask it). That is the order somebody debugs in, and
 * each rung has its own endpoint that existed with no screen before this.
 *
 * TABS ARE LAZY. `render_if_active` with a `tabContent` template per tab means
 * a tab's component is not constructed until opened, so arriving here costs the
 * device and its status rather than five polling panels. `?tab_url=` keeps the
 * open tab linkable, which matters when somebody is sending a colleague "look
 * at the logs on this one".
 *
 * ## The status header refreshes; the tabs do not
 *
 * A live monitor is only useful if it is live, and the header is seven fields.
 * Refreshing the whole device would fight whoever is reading the configuration,
 * so `status()` is polled and the record is not.
 *
 * ## Testing reports the READING, not a tick
 *
 * A device that accepts a connection and answers with a line the profile cannot
 * parse is reachable and useless. Those must never look the same, so a
 * successful test shows the parsed value and unit, and says explicitly when
 * there was no reading.
 */
@Component({
  selector: 'app-device-details-page',
  templateUrl: './device-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    LocalizedPipe,
    Card,
    Badge,
    Btn,
    Alert,
    Loading,
    Tabs,
    Tab,
    TabContent,
    DeviceLiveTab,
    DeviceEventsTab,
    DeviceLogsTab,
  ],
  providers: [...provideModal()],
})
export class DeviceDetailsPage implements OnDestroy {
  protected readonly PERM = PERM;
  protected readonly formatMinutes = formatMinutes;
  protected readonly minutesSince = minutesSince;
  protected readonly deviceStatusTone = deviceStatusTone;
  protected readonly statusIsStale = statusIsStale;

  private readonly api = inject(DevicesApi);
  private readonly route = inject(ActivatedRoute);
  private readonly modalService = inject(ModalService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly deviceId = String(this.route.snapshot.paramMap.get('id') ?? '');

  protected readonly device = signal<DeviceRow | null>(null);
  protected readonly loading = signal(false);
  protected readonly testing = signal(false);
  protected readonly commanding = signal<string | null>(null);
  protected readonly lastTest = signal<DeviceConnectionTestResult | null>(null);
  protected readonly report = signal<DeviceCapabilityReport | null>(null);

  private timer: ReturnType<typeof setInterval> | null = null;

  /**
   * The commands to render as buttons — exactly what the adapter declared.
   *
   * `READ`, `STREAM` and the two detection flags are not commands; they say
   * what the device DOES rather than what it can be told. Filtering them out
   * here rather than trusting the device type is what stops an indicator with
   * no remote ZERO ever showing one.
   */
  protected readonly commands = computed<DeviceCapabilityName[]>(() => {
    const all = this.report()?.capabilities ?? [];
    const sendable: DeviceCapabilityName[] = [
      'ZERO',
      'TARE',
      'PRINT',
      'START',
      'STOP',
    ];
    return sendable.filter((c) => all.includes(c));
  });

  /** A device the ERP does not drive: an agent owns it, or there is no driver. */
  protected readonly undrivable = computed(() => {
    const d = this.device();
    if (!d) return false;
    return !!d.agentId || this.report()?.implemented === false;
  });

  /** Whichever address it actually has. */
  protected readonly address = computed(() => {
    const d = this.device();
    if (!d) return '—';
    if (d.ipAddress) {
      const host = d.port ? `${d.ipAddress}:${d.port}` : d.ipAddress;
      // The path where there is one, so an HTTP device shows the endpoint
      // somebody would paste into a browser rather than only its host.
      const path = String((d.configuration as any)?.['path'] ?? '');
      return path ? host + path : host;
    }
    if (d.serialPath) return d.serialPath;
    return '—';
  });

  constructor() {
    this.load();
    this.loadCapabilities();

    this.timer = setInterval(() => this.refreshStatus(), STATUS_INTERVAL_MS);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  protected load(): void {
    if (!this.deviceId) return;
    this.loading.set(true);
    this.api
      .get(this.deviceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.device.set(row);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  /**
   * Just the observed cache, merged into the row we already have.
   *
   * Deliberately not a full `get()`: a status ticking over every five seconds
   * must not re-send the configuration, the profile and the location — and it
   * must not replace the record underneath somebody reading it.
   */
  private refreshStatus(): void {
    const current = this.device();
    if (!current) return;

    this.api
      .status(this.deviceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (status) =>
          this.device.set({
            ...current,
            deviceStatus: status.deviceStatus,
            enabled: status.enabled,
            lastSeenAt: status.lastSeenAt ?? undefined,
            lastReadingAt: status.lastReadingAt ?? undefined,
            lastConnectedAt: status.lastConnectedAt ?? undefined,
            lastError: status.lastError ?? undefined,
            failureCount: status.failureCount,
          }),
        // A failed poll is not worth a toast every five seconds.
        error: () => undefined,
      });
  }

  private loadCapabilities(): void {
    if (!this.deviceId) return;
    this.api
      .capabilities(this.deviceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (report) => this.report.set(report),
        error: () => this.report.set(null),
      });
  }

  protected edit(): void {
    const ref = this.modalService.open(
      DeviceFormModal,
      { data: { value: this.deviceId } },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (saved) {
        this.load();
        this.loadCapabilities();
      }
    });
  }

  /** See the class note: the result carries the reading, not just a tick. */
  protected test(): void {
    if (this.testing()) return;
    this.testing.set(true);
    this.lastTest.set(null);

    this.api
      .testConnection(this.deviceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.testing.set(false);
          this.lastTest.set(result);
          this.refreshStatus();
        },
        error: () => this.testing.set(false),
      });
  }

  /** One reading, now — the "is it saying anything" button. */
  protected readNow(): void {
    this.api
      .read(this.deviceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (reading) => {
          const value = reading.payload?.value;
          this.toaster.show({
            icon: 'check-mark',
            type: 'success',
            message:
              value === undefined || value === null
                ? this.transloco.translate('factory.devices.readEmpty')
                : this.transloco.translate('factory.devices.readOk', {
                    value,
                    unit: reading.payload?.unit ?? '',
                  }),
          });
          this.refreshStatus();
        },
        error: () => undefined,
      });
  }

  /**
   * Send a command the device declared it accepts.
   *
   * The buttons come from `capabilities()`, so this can only ever be called
   * with something supported — and the server refuses anything else before it
   * opens a socket, so the two agree.
   */
  protected send(command: DeviceCapabilityName): void {
    if (this.commanding()) return;
    this.commanding.set(command);

    this.api
      .command(this.deviceId, command)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.commanding.set(null);
          this.toaster.show({
            icon: result.success ? 'check-mark' : 'close',
            type: result.success ? 'success' : 'error',
            message:
              result.message ??
              this.transloco.translate(
                result.success
                  ? 'factory.devices.commandSent'
                  : 'factory.devices.commandFailed',
                { command },
              ),
          });
        },
        error: () => this.commanding.set(null),
      });
  }
}
