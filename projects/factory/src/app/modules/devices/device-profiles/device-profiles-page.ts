import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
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
import { DeviceProfilesApi } from '../data-access/devices.api';
import {
  DeviceProfileRow,
  DeviceProtocol,
  protocolIsDrivable,
} from '../data-access/devices.models';
import { DeviceProfileFormModal } from './device-profile-form-modal';

/**
 * The protocol catalogue (`/devices/profiles`) — what the estate speaks.
 *
 * ## A profile is the protocol as DATA
 *
 * This is the screen that makes a new indicator model a row rather than a
 * release: the request to send, the pattern to read the reply with, and the
 * tokens that mean "settled". Adding a scale nobody has seen before is a form,
 * not a deployment.
 *
 * ## The column that matters is whether we can actually DRIVE it
 *
 * A profile may declare ZKTeco or Modbus, because recording what a terminal
 * speaks is useful even where this build cannot speak it — the register is then
 * honest about the estate. But a screen that showed a declared protocol and a
 * driven one identically would promise communication that never happens, and
 * somebody would add a fingerprint reader and wait for punches that cannot
 * arrive.
 *
 * So `implementedProtocols` from the server drives a badge with words on every
 * row. It is the same information the platform refuses on, surfaced before
 * somebody wires a device to it.
 *
 * ## Shipped profiles are read-only
 *
 * The four generic ones are `isSystem`. They are the starting point that lets a
 * scale be tested before anybody types a regular expression, and the server
 * refuses to edit or delete them — so the screen offers duplication instead of
 * letting somebody discover the 422.
 */
@Component({
  selector: 'app-device-profiles-page',
  templateUrl: './device-profiles-page.html',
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
    provideDataTable<DeviceProfileRow>({
      fetch: (query) => inject(DeviceProfilesApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'deviceType', labelKey: 'factory.devices.fields.deviceType' },
        { key: 'protocol', labelKey: 'factory.deviceProfiles.fields.protocol' },
        {
          key: 'connectionType',
          labelKey: 'factory.devices.fields.connectionType',
          hideable: true,
        },
        {
          key: 'communicationMode',
          labelKey: 'factory.devices.fields.communicationMode',
        },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.deviceProfiles.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['deviceType', 'protocol', 'communicationMode', 'isActive'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.deviceProfiles.emptyTitle',
          descriptionKey: 'factory.deviceProfiles.emptyHint',
          actions: [
            {
              labelKey: 'factory.deviceProfiles.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.deviceProfilesCreate,
              run: () => inject(ModalRouteService).openParam('profile', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.deviceProfiles.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeviceProfilesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(DeviceProfilesApi);
  private readonly store = injectDataTable<DeviceProfileRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly deviceTypes = signal<string[]>([]);
  protected readonly protocols = signal<string[]>([]);
  protected readonly communicationModes = signal<string[]>([]);
  protected readonly implemented = signal<DeviceProtocol[]>([]);

  /** How many of the declared protocols this build can drive — for the banner. */
  protected readonly undrivable = computed(
    () => this.protocols().length - this.implemented().length,
  );

  protected readonly profileRoute = injectModalHost().bind({
    param: 'profile',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        DeviceProfileFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => {
        this.deviceTypes.set(enums.deviceTypes ?? []);
        this.protocols.set(enums.protocols ?? []);
        this.communicationModes.set(enums.communicationModes ?? []);
        this.implemented.set(enums.implementedProtocols ?? []);
      });
  }

  /** Can the platform actually talk to a device on this profile? */
  protected drivable(row: DeviceProfileRow): boolean {
    return protocolIsDrivable(row.protocol, this.implemented());
  }

  protected toggleActive(row: DeviceProfileRow): void {
    this.api
      .update(row._id, { isActive: !row.isActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.common.saved'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /**
   * A profile in use cannot be deleted, and the server says so.
   *
   * Every device points at one, and a device whose profile vanished has no
   * protocol at all — it would stop being drivable with nothing on the screen
   * explaining why. Deactivation keeps the existing devices working while
   * removing the row from the picker, which is what somebody trying to delete
   * an obsolete profile actually wants.
   */
  protected remove(row: DeviceProfileRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.deviceProfiles.deleteTitle',
        messageKey: 'factory.deviceProfiles.deleteMessage',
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
          message: this.transloco.translate('factory.deviceProfiles.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
