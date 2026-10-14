import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  computed,
  inject,
  signal,
  isDevMode,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Option,
  SaControl,
  Select,
  Selection,
  ToastService,
} from '@space/ui';

import { LookupItem } from '../../../core/models/erp.models';
import { DeviceReadingsService } from '../../../core/services/device-readings.service';
import { DevicesApi, WeighingTicketsApi } from '../data-access/devices.api';
import {
  DeviceLiveSnapshot,
  DeviceRow,
  WeighingCapturePayload,
  WeighingTicketRow,
  previewNet,
} from '../data-access/devices.models';

/*
 * There is no interval here any more.
 *
 * This used to poll `GET /devices/:id/live` every 1.5 seconds. The reading is
 * pushed now — see `DeviceReadingsService` — so the modal asks REST exactly
 * once, to seed the figure with whatever the scale said before it opened, and
 * the stream carries it from there. That also closes a real hole: a truck that
 * settled and drove off inside one interval was a stable weight the operator
 * never got the chance to capture.
 */

interface CaptureModalData {
  mode: 'first' | 'second';
  /** `first` only. */
  direction?: 'inbound' | 'outbound';
  plate?: string;
  /** `second` only. */
  ticket?: WeighingTicketRow;
}

/**
 * Take a weight — the one screen where a device reading becomes a document.
 *
 * ## The live figure is on screen while the button is pressed
 *
 * That is the entire reason this is a modal rather than a form: an operator
 * watches the number settle and captures it at the moment it does. Showing the
 * scale here means the weight they saw is the weight on the ticket, and the
 * settled badge tells them when it is safe to press.
 *
 * The button is DISABLED while the reading is unstable. Not because the server
 * would accept it — it refuses, three-valued, so an indicator that never
 * reports stability is refused identically — but because a button that
 * definitely fails should not be pressable. Unknown stability disables it too,
 * for exactly the reason the server refuses it: silence is not "settled".
 *
 * ## The net is PREVIEWED, never sent
 *
 * On a second weight the modal shows `abs(first − second)` as the operator
 * would compute it, so the figure is visible before it is committed. The stored
 * value is the server's — this is a preview that is kept arithmetically
 * identical so it cannot disagree by a rounding step with the ticket somebody
 * just watched being made.
 *
 * ## Manual entry is a deliberate act with a required reason
 *
 * A bridge whose indicator has failed still has to weigh trucks, and the
 * operator reading the dial is legitimate. It is also the one way any number at
 * all can reach a ticket, so the reason is mandatory and the flag is recorded —
 * which is what makes it informative rather than an accusation.
 */
@Component({
  selector: 'app-weighing-capture-modal',
  templateUrl: './weighing-capture-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    FormsModule,
    ModalShell,
    SaControl,
    Select,
    Option,
    Selection,
    Alert,
    Badge,
    Btn,
  ],
})
export class WeighingCaptureModal implements OnDestroy {
  private readonly data = inject<CaptureModalData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly api = inject(WeighingTicketsApi);
  private readonly devicesApi = inject(DevicesApi);
  private readonly readings = inject(DeviceReadingsService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly mode = this.data.mode;
  protected readonly ticket = this.data.ticket ?? null;
  protected readonly previewNet = previewNet;

  // ── the form, plain rather than a FormStore ────────────────────────────────
  // Six fields, two of which are conditional, and the submit is a POST to a
  // custom verb rather than a create-or-update. A FormStore would be fighting
  // it rather than helping.
  protected plate = this.data.plate ?? '';
  protected driverName = '';
  protected direction: 'inbound' | 'outbound' = this.data.direction ?? 'inbound';
  protected deviceId = '';
  protected manual = false;
  protected manualValue: number | null = null;
  protected manualUnit = 'KG';
  protected reason = '';
  protected notes = '';

  protected readonly scales = signal<LookupItem[]>([]);
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);

  /**
   * Which device the figure below is for.
   *
   * A signal rather than the plain `deviceId` field, because `live` is derived
   * from it: bound to a field, the panel would keep showing the previous
   * scale's weight after the picker changed — the wrong number under the right
   * name, which is the one mistake this screen must not make.
   */
  protected readonly selectedDevice = signal<string>('');

  /** Released on destroy. The board behind keeps its own watch. */
  private readonly release = this.readings.watch();

  /**
   * The live figure, straight off the socket, or null when it has gone stale.
   *
   * Stale is rendered as "no reading" rather than as the last number: a scale
   * that stopped answering must not look like a scale reporting a weight.
   */
  protected readonly live = computed(() =>
    this.readings.readingFor(this.selectedDevice())(),
  );

  /** Whether the connection carrying the figure is up. Shown, not depended on. */
  protected readonly connected = this.readings.live;

  // ── the camera ────────────────────────────────────────────────────────────

  /**
   * A picture of what is on the bridge right now, on request.
   *
   * ## It is a PREVIEW and it is not what lands on the ticket
   *
   * The server takes its own at the instant the weight is captured, because a
   * frame from thirty seconds earlier shows the previous lorry — the same
   * reason it re-reads the scale rather than trusting a stored event. So this
   * does not "attach" anything: it answers "is the truck in shot, and is the
   * lens covered", which was otherwise only discoverable afterwards by opening
   * a finished ticket.
   *
   * ## Whether the button appears at all is the DEVICE's answer
   *
   * A scale with no camera paired shows none. Rendering it always and failing
   * on press would teach the operator to ignore it.
   */
  protected readonly preview = signal<string | null>(null);
  protected readonly capturing = signal(false);
  protected readonly cameraId = signal<string | null>(null);

  /** scale id → its paired camera, filled from the scale list. */
  private readonly cameras = new Map<string, string>();

  protected takePhoto(): void {
    const camera = this.cameraId();
    if (!camera || this.capturing()) return;

    this.capturing.set(true);
    this.devicesApi
      .capture(camera)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.capturing.set(false);
          const blob = response.body;
          if (!blob) return;

          // The previous one is revoked as it is replaced: an operator pressing
          // this five times while a lorry manoeuvres would otherwise pin five
          // images in memory.
          const old = this.preview();
          if (old) URL.revokeObjectURL(old);
          this.preview.set(URL.createObjectURL(blob));
        },
        /*
         * Shown, unlike the automatic capture which is silent.
         *
         * This one was ASKED for. A button that silently does nothing is worse
         * than one that says the camera did not answer — and the weighing is
         * still perfectly possible, which is what the message must not imply.
         */
        error: (error: any) => {
          this.capturing.set(false);
          this.serverError.set(
            error?.error?.message ?? this.transloco.translate('factory.devices.noPhoto'),
          );
        },
      });
  }

  /**
   * Three-valued, and it gates the button.
   *
   * `undefined` — an indicator that never reports stability — is NOT treated as
   * settled, which is the same call the platform's parser makes and the reason
   * it is three-valued at all.
   */
  protected readonly stable = computed<boolean | undefined>(
    () => this.live()?.stable,
  );

  protected readonly liveValue = computed<number | null>(
    () => this.live()?.value ?? null,
  );

  /** The unit the indicator reports, so the panel never labels KG by assumption. */
  protected readonly liveUnit = computed<string>(() => this.live()?.unit ?? 'KG');

  /**
   * The net, as the operator would compute it. A PREVIEW.
   *
   * Null until there are two numbers to subtract, so the row is absent rather
   * than showing a zero that reads like a weighed result.
   */
  protected readonly netPreview = computed<number | null>(() => {
    if (this.mode !== 'second' || !this.ticket) return null;
    const second = this.manual ? this.manualValue : this.liveValue();
    if (second === null || second === undefined || !Number.isFinite(second)) return null;
    return previewNet(this.ticket.firstWeight.value, Number(second));
  });

  /**
   * A net of zero or less is refused server-side, so it is flagged here.
   *
   * It means the two weights are the wrong way round or one of them is wrong —
   * not a load of nothing — and saying so before the button is pressed saves
   * somebody reading a validation error about arithmetic.
   */
  protected readonly netInvalid = computed(() => {
    const net = this.netPreview();
    return net !== null && net <= 0;
  });

  protected readonly canSubmit = computed(() => {
    // Dev only: this is a computed the template reads to gate the submit
    // button, so it runs on every pass while the scale is streaming.
    if (isDevMode())
      console.debug('WeighingCaptureModal.canSubmit', {
      saving: this.saving(),
      mode: this.mode,
      plate: this.plate,
      manual: this.manual,
      stable: this.stable(),
      netInvalid: this.netInvalid()

    })

    if (this.saving()) return false;
    if (this.mode === 'first' && !this.plate.trim()) return false;

    if (this.manual) {
      return (
        this.manualValue !== null &&
        Number.isFinite(Number(this.manualValue)) &&
        Number(this.manualValue) > 0 &&
        !!this.reason.trim() &&
        !this.netInvalid()
      );
    }

    // From a device: it must be chosen, and it must say it has settled.
    return !!this.deviceId && this.stable() === true && !this.netInvalid();
  });

  constructor() {
    /*
     * Only enabled SCALES are offered.
     *
     * `list` with a filter rather than `lookup`, because `/devices/lookup`
     * takes a search term and no device type — and a picker listing every
     * device would offer a temperature sensor, which reports a number too.
     * Reading one onto a weighing ticket would produce a load of 23 kg and no
     * error anywhere. The server refuses it as well; keeping it out of the
     * picker means nobody has to be refused.
     */
    this.devicesApi
      .list({ limit: 50, columns: { deviceType: 'scale', enabled: 'true' } })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((page) => {
        // `items`, not `data`: `ApiService.list` has already unwrapped the
        // server's envelope, and `data` is the key inside it.
        const rows: DeviceRow[] = page?.items ?? [];

        /*
         * Which camera watches which bridge, taken off the scale rows we
         * already have. No second request: the pairing is a field on the
         * device, and a site with two weighbridges has two different answers.
         */
        this.cameras.clear();
        for (const row of rows) {
          if (row.cameraDeviceId) {
            this.cameras.set(String(row._id), String(row.cameraDeviceId));
          }
        }

        this.scales.set(
          rows.map((row) => ({
            _id: String(row._id),
            label: `${row.code} — ${row.name?.ar || row.name?.en || ''}`,
          })) as LookupItem[],
        );

        // One scale is the common case at a gate: pre-select it, so the
        // operator's whole interaction is watching the figure and pressing.
        if (rows.length === 1) this.selectDevice(String(rows[0]._id));
      });
  }

  ngOnDestroy(): void {
    this.release();

    // An object URL pins its blob for the life of the document, and a gate
    // operator opens this modal all day.
    const preview = this.preview();
    if (preview) URL.revokeObjectURL(preview);
  }

  protected onDeviceChange(value: string): void {
    this.selectDevice(value ?? '');
  }

  private selectDevice(deviceId: string): void {
    this.deviceId = deviceId;
    this.selectedDevice.set(deviceId);
    this.cameraId.set(this.cameras.get(deviceId) ?? null);

    // A picture of the LAST bridge is worse than none: it looks like this one.
    const old = this.preview();
    if (old) URL.revokeObjectURL(old);
    this.preview.set(null);

    this.seed();
  }

  /**
   * Ask REST once for what the scale says right now.
   *
   * The stream starts at the next reading, so without this the panel is blank
   * until the indicator speaks again — for the length of a poll interval on a
   * polled scale, and for ever on a manual one. The snapshot's own timestamp is
   * used rather than `now`, so a reading that was already old does not arrive
   * looking fresh and immediately count as live.
   */
  private seed(): void {
    const deviceId = this.deviceId;
    if (!deviceId) return;

    this.devicesApi
      .live(deviceId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (snapshot: DeviceLiveSnapshot | null) => {
          const latest = snapshot?.latest;
          if (!latest) return;

          const value = latest.payload?.['value'];
          const unit = latest.payload?.['unit'];
          const stable = latest.payload?.['stable'];
          const at = Date.parse(latest.receivedAt ?? latest.timestamp ?? '');

          this.readings.seed(deviceId, {
            value: typeof value === 'number' ? value : null,
            unit: typeof unit === 'string' ? unit : null,
            stable: typeof stable === 'boolean' ? stable : undefined,
            at: Number.isFinite(at) ? at : Date.now(),
          });
        },
        // A failed seed is not an error worth showing: the stream is the real
        // source and the next reading fills the panel.
        error: () => undefined,
      });
  }

  /** The payload the server's `captureSchema` expects: a device XOR a hand. */
  private capture(): WeighingCapturePayload {
    if (this.manual) {
      return {
        manual: true,
        value: Number(this.manualValue),
        unit: this.manualUnit.trim().toUpperCase() || 'KG',
        reason: this.reason.trim(),
      };
    }
    // Deliberately no `value`: the whole point of reading a scale is that the
    // number comes from the scale. The server refuses a device id AND a value
    // together, because that pair looks audited and is not.
    return { deviceId: this.deviceId };
  }

  protected submit(): void {
    if (!this.canSubmit()) return;
    this.saving.set(true);
    this.serverError.set(null);

    const done = (messageKey: string) => {
      this.saving.set(false);
      this.toaster.show({
        icon: 'check-mark',
        type: 'success',
        message: this.transloco.translate(messageKey),
      });
      this.dialogRef.close(true);
    };

    const failed = (error: any) => {
      this.saving.set(false);
      // The server's message is more use than a generic one: "the truck is
      // still rocking" and "that plate is already on site" send the operator to
      // two different actions.
      this.serverError.set(error?.error?.message ?? null);
    };

    if (this.mode === 'second' && this.ticket) {
      this.api
        .close(this.ticket._id, this.capture())
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => done('factory.weighbridge.closed'),
          error: failed,
        });
      return;
    }

    this.api
      .create({
        direction: this.direction,
        vehiclePlate: this.plate.trim().toUpperCase(),
        driverName: this.driverName.trim() || undefined,
        firstWeight: this.capture(),
        notes: this.notes.trim() || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => done('factory.weighbridge.opened'),
        error: failed,
      });
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
