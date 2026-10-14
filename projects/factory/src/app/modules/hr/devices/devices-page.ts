import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { tap } from 'rxjs';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Alert, Badge, Btn, ToastService, TooltipDirective } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { AttendanceDevicesApi } from '../data-access/hr.api';
import { AttendanceDeviceRow, usableValue } from '../data-access/hr.models';
import { DeviceFormModal } from './device-form-modal';
import { DeviceKeyModal } from './device-key-modal';
import { DevicePullModal } from './device-pull-modal';

/**
 * Capture devices (`/hr/devices`) — the terminals that push punches.
 *
 * A DEVICE KEY IS NOT A PASSWORD IN THE USUAL SENSE. It grants exactly one
 * capability — pushing punches — and sets no principal, so a stolen key can
 * write attendance and reach nothing else in the ERP. That is why this screen
 * can show a key at all.
 *
 * IT IS SHOWN IN CLEAR EXACTLY ONCE, on registration or rotation: only the hash
 * is stored, and no read returns it. Whatever displays it has to be the thing
 * that hands it over, so both actions open a modal built to be copied from
 * rather than dismissed.
 *
 * `lastSeenAt` and `lastPunchAt` are separate columns on purpose — a device that
 * authenticates but never delivers anything is a device with a problem, and one
 * combined "last contact" would hide exactly that.
 */
@Component({
  selector: 'app-devices-page',
  templateUrl: './devices-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    Toolbar,
    DataTable,
    Btn,
    Badge,
    Alert,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<AttendanceDeviceRow>({
      fetch: (query) => inject(AttendanceDevicesApi).list(query),

      headerKeys: [
        { key: 'deviceId', labelKey: 'factory.attendanceDevices.fields.deviceId', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'location', labelKey: 'factory.attendanceDevices.fields.location' },
        { key: 'lastSeenAt', labelKey: 'factory.attendanceDevices.fields.lastSeen' },
        { key: 'lastPunchAt', labelKey: 'factory.attendanceDevices.fields.lastPunch' },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.attendanceDevices.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.attendanceDevices.emptyTitle',
          descriptionKey: 'factory.attendanceDevices.emptyHint',
          actions: [
            {
              labelKey: 'factory.attendanceDevices.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.attendanceDevicesCreate,
              run: () => inject(ModalRouteService).openParam('device', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.attendanceDevices.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DevicesPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(AttendanceDevicesApi);
  private readonly store = injectDataTable<AttendanceDeviceRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly deviceRoute = injectModalHost().bind({
    param: 'device',
    open: (value: unknown) => {
      const ref = this.modalService.open(DeviceFormModal, { data: { value } }, 'top');
      /*
       * A registration closes with the minted key rather than just `true`, so it
       * can be handed straight to the reveal modal — the only moment it exists
       * in clear.
       */
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((result) => {
        if (!result) return;
        this.store.revalidate();
        if (typeof result === 'string') this.revealKey(result);
      });
      return ref;
    },
  });

  /** Hand over a key. The only screen that ever sees one. */
  private revealKey(apiKey: string): void {
    this.modalService.open(DeviceKeyModal, { data: { apiKey } }, 'top');
  }

  /**
   * Fetch punches off a terminal the ERP dials.
   *
   * Revalidates only when something actually landed — the modal closes with
   * that fact — because a pull that was refused for a clock skew has changed
   * nothing, and refreshing the list would suggest it had.
   */
  protected pull(row: AttendanceDeviceRow): void {
    this.modalService
      .open(DevicePullModal, { data: { id: row._id, name: row.name } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((pulled) => {
        if (pulled) this.store.revalidate();
      });
  }

  protected rotate(row: AttendanceDeviceRow): void {
    let rotated: string | null = null;

    void this.confirm
      .ask({
        titleKey: 'factory.attendanceDevices.rotateTitle',
        messageKey: 'factory.attendanceDevices.rotateMessage',
        color: 'warning',
        confirmKey: 'factory.attendanceDevices.rotate',
        // The dialog owns the wait, and shows a refusal in place — which is why
        // the old `error` arm is gone: it toasted what the dialog now says.
        action: () =>
          this.api.rotateKey(row._id).pipe(
            tap((result) => (rotated = result.apiKey)),
            takeUntilDestroyed(this.destroyRef),
          ),
      })
      .then((done) => {
        if (!done || !rotated) return;
        this.store.revalidate();
        this.revealKey(rotated);
      });
  }

  /** Stops pushes and keeps the history — a deactivated key is refused outright. */
  protected toggleActive(row: AttendanceDeviceRow): void {
    const next = !row.isActive;
    this.api
      .setActive(row._id, next)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: next ? 'check-mark' : 'pause',
          message: this.transloco.translate(
            next ? 'factory.hr.activated' : 'factory.hr.deactivated',
          ),
          type: next ? 'success' : 'warning',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: AttendanceDeviceRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.attendanceDevices.deleteTitle',
        messageKey: 'factory.attendanceDevices.deleteMessage',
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
          message: this.transloco.translate('factory.attendanceDevices.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
