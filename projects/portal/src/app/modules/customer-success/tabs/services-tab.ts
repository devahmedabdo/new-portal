import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { tap } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ConfirmService, ModalService, provideModal } from '@space-ui/modal';
import {
  Alert,
  Btn,
  Card,
  Color,
  Icon,
  Loading,
  MenuItem,
  Popup,
  Selection,
  ToastService,
  Tone,
} from '@space-ui/ui';

import { Id, Uuid } from '../../../core/models/hd.models';
import { BranchFormModal } from '../components/branch-form-modal';
import { DeviceCreated, DeviceFormModal } from '../components/device-form-modal';
import { CustomerSuccessApi } from '../data-access/customer-success.api';
import {
  CS_DEVICE_COLOR,
  CS_DEVICE_ICON,
  CS_DEVICE_TYPES,
  CsBranch,
  CsDevice,
  CsDeviceType,
  CsLogEntry,
  CsService,
  CsSystem,
} from '../data-access/customer-success.models';

/** A used/limit pair with the two derived facts every meter needs. */
interface Meter {
  used: number;
  limit: number;
  /** At or over the ceiling — the number turns amber. */
  full: boolean;
  /** Lowering the limit would strand something already in use. */
  canDecrease: boolean;
}

/** How recently a module was touched, which is the only thing its dot means. */
type Freshness = 'fresh' | 'stale' | 'cold' | 'unused' | 'off' | 'unknown';

const FRESH_DAYS = 1;
const STALE_DAYS = 10;

/**
 * Services & devices tab — what the tenant's plan allows and what they are
 * actually running.
 *
 * Every meter on this screen is DERIVED from `branches` rather than read from
 * a counter the API also sends. The legacy kept both and hand-adjusted the
 * counters after each mutation, which is how it ended up decrementing
 * `branches.active` (undefined) instead of `counts.branches.active` on a branch
 * delete. Limits still come from `counts` — nothing else knows them — but
 * usage is counted from the list that is on screen, so the two cannot disagree.
 */
@Component({
  selector: 'app-services-tab',
  templateUrl: './services-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    Card,
    Btn,
    Icon,
    Alert,
    Loading,
    Popup,
    MenuItem,
    Selection,
    Tone,
  ],
  providers: [...provideModal()],
})
export class ServicesTab {
  readonly registerId = input.required<Id>();
  readonly registerUuid = input.required<Uuid>();

  /** Every mutation here writes to the client's log; the shell prepends it. */
  readonly logged = output<CsLogEntry>();

  protected readonly deviceTypes = CS_DEVICE_TYPES;
  protected readonly deviceIcon = CS_DEVICE_ICON;
  /**
   * The map is declared as plain strings so the models file stays free of UI
   * types; narrowing happens here, at the one place a template reads it.
   */
  protected deviceTone(type: CsDeviceType): Color {
    return CS_DEVICE_COLOR[type] as Color;
  }

  private readonly api = inject(CustomerSuccessApi);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly system = signal<CsSystem | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  /** Which module's switch is mid-flight, by `alterable` key. */
  protected readonly togglingService = signal<string | null>(null);
  /** Which meter is mid-flight, by a `resource:direction[:type]` key. */
  protected readonly busyMeter = signal<string | null>(null);
  protected readonly deleting = signal<Uuid | null>(null);

  protected readonly services = computed<CsService[]>(() => this.system()?.services ?? []);
  protected readonly branches = computed<CsBranch[]>(() => this.system()?.branches ?? []);

  protected readonly expiresAt = computed(() => this.system()?.data?.expire_data ?? null);

  /** Devices in use per type, counted from the branches actually on screen. */
  protected readonly usedByType = computed<Record<CsDeviceType, number>>(() => {
    const used: Record<CsDeviceType, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const branch of this.branches()) {
      for (const device of branch.devices ?? []) {
        if (used[device.type] !== undefined) used[device.type] += 1;
      }
    }
    return used;
  });

  protected readonly branchMeter = computed<Meter>(() => {
    const counts = this.system()?.counts;
    return meter(this.branches().length, Number(counts?.branches?.limit ?? 0));
  });

  protected readonly franchiseMeter = computed<Meter>(() => {
    const counts = this.system()?.counts;
    // Franchise usage is not derivable from `branches` — a branch's
    // `is_franchise` flag says it belongs to one, not that it consumes a seat.
    return meter(Number(counts?.franchises?.active ?? 0), Number(counts?.franchises?.limit ?? 0));
  });

  protected readonly deviceMeter = computed<Meter>(() => {
    const used = this.usedByType();
    const total = CS_DEVICE_TYPES.reduce((sum, type) => sum + used[type], 0);
    return meter(total, this.deviceLimitTotal());
  });

  protected readonly userCount = computed(() => Number(this.system()?.counts?.users?.active ?? 0));

  /** Device types with no headroom left — the add form disables these. */
  protected readonly exhaustedTypes = computed(() =>
    CS_DEVICE_TYPES.filter((type) => this.deviceMeterFor(type).full),
  );

  constructor() {
    // `registerId` is a required input, so the fetch waits for the first read.
    queueMicrotask(() => this.load());
  }

  protected deviceLimit(type: CsDeviceType): number {
    const devices = this.system()?.counts?.devices;
    if (!devices) return 0;
    const byType: Record<CsDeviceType, number> = {
      1: Number(devices.limit_pos ?? 0),
      2: Number(devices.limit_kds ?? 0),
      3: Number(devices.limit_waiter ?? 0),
      4: Number(devices.limit_call ?? 0),
    };
    return byType[type];
  }

  /** Every per-type ceiling added up — the API sends no combined limit. */
  protected deviceLimitTotal(): number {
    return CS_DEVICE_TYPES.reduce((sum, type) => sum + this.deviceLimit(type), 0);
  }

  protected deviceMeterFor(type: CsDeviceType): Meter {
    return meter(this.usedByType()[type], this.deviceLimit(type));
  }

  /** How a module's usage dot should read. */
  protected freshness(service: CsService): Freshness {
    const last = service.last;
    if (last === null || last === undefined) return service.value ? 'unknown' : 'off';
    // `false` means the module has never been opened, which is distinct from
    // "not reporting" and from "switched off".
    if (last === false) return service.value ? 'unused' : 'off';

    const days = daysSince(last);
    if (days === null) return 'unknown';
    if (days <= FRESH_DAYS) return 'fresh';
    return days < STALE_DAYS ? 'stale' : 'cold';
  }

  /** Template-facing: `last` is a union, and only its string arm has an age. */
  protected daysSince(value: string | false | null | undefined): number | null {
    return typeof value === 'string' ? daysSince(value) : null;
  }

  protected toggleService(service: CsService): void {
    const alterable = service.alterable;
    if (!alterable || this.togglingService()) return;

    this.togglingService.set(alterable);
    this.api
      .toggleService(this.registerUuid(), alterable)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (log) => {
          this.togglingService.set(null);
          this.emit(log);
          // Flip locally rather than refetching the whole aggregate for a bit.
          this.system.update((current) =>
            current
              ? {
                  ...current,
                  services: (current.services ?? []).map((item) =>
                    item.alterable === alterable ? { ...item, value: !item.value } : item,
                  ),
                }
              : current,
          );
          this.toast('hd.cs.system.serviceToggled', 'circle-check');
        },
        error: () => this.togglingService.set(null),
      });
  }

  protected changeLimit(
    resource: 'device' | 'branch' | 'franchise',
    direction: 'increase' | 'decrease',
    deviceType?: CsDeviceType,
  ): void {
    const key = [resource, direction, deviceType].filter(Boolean).join(':');
    if (this.busyMeter()) return;

    this.busyMeter.set(key);
    this.api
      .changeLimit(this.registerUuid(), resource, direction, deviceType)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (log) => {
          this.busyMeter.set(null);
          this.emit(log);
          this.applyLimitDelta(resource, direction === 'increase' ? 1 : -1, deviceType);
          this.toast(
            direction === 'increase' ? 'hd.cs.system.limitRaised' : 'hd.cs.system.limitLowered',
            'circle-check',
          );
        },
        error: () => this.busyMeter.set(null),
      });
  }

  protected addDevice(): void {
    this.modals
      .open(
        DeviceFormModal,
        {
          data: {
            registerUuid: this.registerUuid(),
            branches: this.branches(),
            exhausted: this.exhaustedTypes(),
          },
        },
        'top',
      )
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        const created = result as DeviceCreated | undefined;
        if (!created?.log) return;
        this.emit(created.log);

        const device = created.log.extra as CsDevice | undefined;
        // Without the created record there is nothing to place, so refetch
        // rather than leave the table a device behind.
        if (!device?.uuid) return this.load(true);

        this.system.update((current) =>
          current
            ? {
                ...current,
                branches: current.branches.map((branch) =>
                  branch.uuid === created.branchUuid
                    ? { ...branch, devices: [...(branch.devices ?? []), device] }
                    : branch,
                ),
              }
            : current,
        );
      });
  }

  protected addBranch(): void {
    this.modals
      .open(BranchFormModal, { data: { registerUuid: this.registerUuid() } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        const log = result as CsLogEntry | undefined;
        if (!log) return;
        this.emit(log);

        const branch = log.extra as CsBranch | undefined;
        if (!branch?.uuid) return this.load(true);

        this.system.update((current) =>
          current
            ? { ...current, branches: [...current.branches, { ...branch, devices: branch.devices ?? [] }] }
            : current,
        );
      });
  }

  protected removeDevice(branch: CsBranch, device: CsDevice): void {
    let entry: CsLogEntry | null = null;

    void this.confirm
      .ask({
        titleKey: 'hd.cs.system.deleteDeviceTitle',
        messageKey: 'hd.cs.system.deleteDeviceMessage',
        color: 'error',
        // The log entry the delete answers with is needed after the dialog
        // closes, and `ask()` only reports whether it was confirmed — so it is
        // caught on the way past.
        action: () =>
          this.api
            .deleteDevice(this.registerUuid(), device.uuid)
            .pipe(tap((log) => (entry = log))),
      })
      .then((ok) => {
        if (!ok) return;
        if (entry) this.emit(entry);
        this.system.update((current) =>
          current
            ? {
                ...current,
                branches: current.branches.map((item) =>
                  item.uuid === branch.uuid
                    ? { ...item, devices: item.devices.filter((d) => d.uuid !== device.uuid) }
                    : item,
                ),
              }
            : current,
        );
        this.toast('hd.cs.system.deviceDeleted', 'delete', 'error');
      });
  }

  protected removeBranch(branch: CsBranch): void {
    let entry: CsLogEntry | null = null;

    void this.confirm
      .ask({
        titleKey: 'hd.cs.system.deleteBranchTitle',
        messageKey: branch.devices?.length
          ? 'hd.cs.system.deleteBranchWithDevices'
          : 'hd.cs.system.deleteBranchMessage',
        color: 'error',
        action: () =>
          this.api
            .deleteBranch(this.registerUuid(), branch.uuid)
            .pipe(tap((log) => (entry = log))),
      })
      .then((ok) => {
        if (!ok) return;
        if (entry) this.emit(entry);
        this.system.update((current) =>
          current
            ? { ...current, branches: current.branches.filter((item) => item.uuid !== branch.uuid) }
            : current,
        );
        this.toast('hd.cs.system.branchDeleted', 'delete', 'error');
      });
  }

  /** Moves one limit by `delta` without refetching the aggregate. */
  private applyLimitDelta(
    resource: 'device' | 'branch' | 'franchise',
    delta: number,
    deviceType?: CsDeviceType,
  ): void {
    this.system.update((current) => {
      if (!current) return current;
      const counts = { ...current.counts };

      if (resource === 'branch') {
        counts.branches = { ...counts.branches, limit: Number(counts.branches.limit) + delta };
      } else if (resource === 'franchise') {
        counts.franchises = { ...counts.franchises, limit: Number(counts.franchises.limit) + delta };
      } else if (deviceType) {
        const field = (
          { 1: 'limit_pos', 2: 'limit_kds', 3: 'limit_waiter', 4: 'limit_call' } as const
        )[deviceType];
        counts.devices = { ...counts.devices, [field]: Number(counts.devices[field]) + delta };
      }

      return { ...current, counts };
    });
  }

  private load(silent = false): void {
    if (!silent) this.loading.set(true);

    this.api
      .system(this.registerId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (system) => {
          this.system.set(system);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          if (!silent) this.loadFailed.set(true);
        },
      });
  }

  private emit(log: CsLogEntry | null | undefined): void {
    if (log) this.logged.emit(log);
  }

  private toast(key: string, icon: string, type: 'success' | 'error' = 'success'): void {
    this.toaster.show({
      message: this.transloco.translate(key),
      icon,
      type,
      // The error type is used here for the colour of a removal that worked,
      // and its default header would announce a failure that did not happen.
      ...(type === 'error' ? { header: this.transloco.translate('common.deleted') } : {}),
    });
  }
}

function meter(used: number, limit: number): Meter {
  return {
    used,
    limit,
    full: used >= limit,
    // Lowering a limit to below what is deployed would strand a device or a
    // branch the tenant is actively using, so the action is simply not offered.
    canDecrease: limit > used,
  };
}

/** Whole days between `value` and now, or null if it is not a real date. */
function daysSince(value: string): number | null {
  const at = new Date(value).getTime();
  if (Number.isNaN(at)) return null;
  return Math.floor((Date.now() - at) / 86_400_000);
}
