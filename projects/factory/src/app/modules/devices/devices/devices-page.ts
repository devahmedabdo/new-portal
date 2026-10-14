import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { DeviceProfilesApi, DevicesApi } from '../data-access/devices.api';
import {
  DeviceRow,
  DeviceStatusSummary,
  deviceStatusTone,
  formatMinutes,
  minutesSince,
  statusIsStale,
} from '../data-access/devices.models';
import { DeviceFormModal } from './device-form-modal';

/** How often the status strip refreshes. Slow enough to be free, fast enough to be live. */
const MONITOR_INTERVAL_MS = 10_000;

/**
 * The device register (`/devices`) — every machine the ERP talks to.
 *
 * ## The status column is a CACHE, and the screen says so
 *
 * Nothing else in this application stores a state; this does, because the
 * alternative is opening a socket to render a table. The consequence is one
 * failure the cache cannot express: a gateway that stopped leaves its rows
 * saying `online` for ever.
 *
 * So the badge is never shown alone. `lastSeenAt` sits beside it, and a row
 * claiming `online` whose last contact has aged out is marked stale — which
 * makes the disagreement visible rather than hiding it behind a green pill.
 * The header strip shows the same thing at the estate level: the counts from
 * the cache next to how many connections the gateway is genuinely holding.
 *
 * ## Testing is a first-class action, not a detail-page afterthought
 *
 * "Is this scale reachable?" is the question this screen exists to answer, and
 * it is asked from the row — because somebody standing at a bridge with a
 * laptop should not have to navigate to find out. The result lands as a toast
 * carrying the response time and the sample reading, so a successful test shows
 * a NUMBER rather than a tick: a device that answers with an unparseable line
 * is reachable and useless, and those must not look the same.
 */
@Component({
  selector: 'app-devices-page',
  templateUrl: './devices-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<DeviceRow>({
      fetch: (query) => inject(DevicesApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'deviceType', labelKey: 'factory.devices.fields.deviceType' },
        { key: 'address', labelKey: 'factory.devices.fields.address' },
        { key: 'deviceStatus', labelKey: 'factory.devices.fields.status' },
        { key: 'lastSeenAt', labelKey: 'factory.devices.fields.lastSeen' },
        { key: 'enabled', labelKey: 'factory.devices.fields.enabled', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.devices.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['deviceType', 'deviceStatus', 'connectionType', 'enabled'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.devices.emptyTitle',
          descriptionKey: 'factory.devices.emptyHint',
          actions: [
            {
              labelKey: 'factory.devices.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.devicesCreate,
              run: () => inject(ModalRouteService).openParam('device', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.devices.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DevicesPage implements OnDestroy {
  protected readonly PERM = PERM;
  protected readonly formatMinutes = formatMinutes;
  protected readonly deviceStatusTone = deviceStatusTone;
  protected readonly statusIsStale = statusIsStale;
  protected readonly minutesSince = minutesSince;

  private readonly api = inject(DevicesApi);
  private readonly profilesApi = inject(DeviceProfilesApi);
  private readonly store = injectDataTable<DeviceRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly deviceTypes = signal<string[]>([]);
  protected readonly connectionTypes = signal<string[]>([]);
  protected readonly summary = signal<DeviceStatusSummary | null>(null);

  /** Which row is mid-test, so its spinner shows and it cannot be double-fired. */
  protected readonly testing = signal<string | null>(null);

  private timer: ReturnType<typeof setInterval> | null = null;

  protected readonly deviceRoute = injectModalHost().bind({
    param: 'device',
    open: (value: unknown) => {
      const ref = this.modalService.open(DeviceFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) {
          this.store.revalidate();
          this.refreshSummary();
        }
      });
      return ref;
    },
  });

  constructor() {
    this.profilesApi
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => {
        this.deviceTypes.set(enums.deviceTypes ?? []);
        this.connectionTypes.set(enums.connectionTypes ?? []);
      });

    this.refreshSummary();

    /*
     * The strip refreshes itself; the TABLE does not.
     *
     * Revalidating the list every ten seconds would fight whoever is reading
     * it — a row moving under the cursor, a filter re-applied, a scroll
     * position lost. The summary is four numbers and refreshing it costs
     * nothing, so the estate's health stays live while the rows stay still.
     */
    this.timer = setInterval(() => this.refreshSummary(), MONITOR_INTERVAL_MS);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private refreshSummary(): void {
    this.api
      .statusSummary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summary) => this.summary.set(summary),
        // A failed poll is not worth a toast every ten seconds.
        error: () => undefined,
      });
  }

  protected countFor(status: string): number {
    return this.summary()?.byStatus?.[status as never] ?? 0;
  }

  /** Whichever address this device actually has, for one column. */
  protected addressOf(row: DeviceRow): string {
    if (row.agentId) return row.agentId;
    if (row.ipAddress) return row.port ? `${row.ipAddress}:${row.port}` : row.ipAddress;
    if (row.serialPath) return row.serialPath;
    return '—';
  }

  protected openDetails(row: DeviceRow): void {
    void this.router.navigate(['/devices', row._id]);
  }

  /**
   * Reach the device and report what came back — including the reading.
   *
   * A tick is not enough. A device that accepts a connection and answers with
   * a line the profile cannot parse is REACHABLE and useless, and reporting
   * both as "success" is how a misconfigured pattern survives commissioning.
   * So the toast carries the parsed value when there is one, and says the
   * connection succeeded without a reading when there is not.
   */
  protected test(row: DeviceRow): void {
    if (this.testing()) return;
    this.testing.set(String(row._id));

    this.api
      .testConnection(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.testing.set(null);
          this.refreshSummary();
          this.store.revalidate();

          if (!result.success) {
            this.toaster.show({
              icon: 'x',
              type: 'error',
              message: this.transloco.translate('factory.devices.testFailed', {
                error: result.error ?? '',
              }),
            });
            return;
          }

          const value = result.sampleReading?.payload?.value;
          this.toaster.show({
            icon: 'check-mark',
            type: 'success',
            message:
              value === undefined || value === null
                ? this.transloco.translate('factory.devices.testNoReading', {
                    ms: result.responseTimeMs ?? 0,
                  })
                : this.transloco.translate('factory.devices.testOk', {
                    value,
                    unit: result.sampleReading?.payload?.unit ?? '',
                    ms: result.responseTimeMs ?? 0,
                  }),
          });
        },
        error: () => this.testing.set(null),
      });
  }

  /**
   * Disabling stops the gateway driving it; it does not delete it.
   *
   * The realistic action for a device that has been unplugged for a fortnight:
   * the register keeps the row and its history, and the gateway stops retrying
   * an address nobody is listening on.
   */
  protected toggleEnabled(row: DeviceRow): void {
    this.api
      .update(row._id, { enabled: !row.enabled })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.common.saved'),
          type: 'success',
        });
        this.store.revalidate();
        this.refreshSummary();
      });
  }

  protected remove(row: DeviceRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.devices.deleteTitle',
        messageKey: 'factory.devices.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.devices.deleted'),
          type: 'error',
        });
        this.store.revalidate();
        this.refreshSummary();
      });
  }
}
