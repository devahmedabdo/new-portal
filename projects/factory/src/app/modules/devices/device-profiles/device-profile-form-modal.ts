import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import {
  Form,
  FormSaveBar,
  FormStore,
  FormStoreProvider,
  provideFormStore,
} from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { DeviceProfilesApi } from '../data-access/devices.api';
import {
  DeviceProfilePayload,
  DeviceProfileRow,
  DeviceProtocol,
  addressKindFor,
  needsPollInterval,
  needsRequestCommand,
  protocolIsDrivable,
} from '../data-access/devices.models';

interface ProfileModalData {
  value: string;
}

/**
 * Create or edit a device profile — the protocol, as a form.
 *
 * ## The form asks only what the mode and the connection actually need
 *
 * A polling profile needs a request command and an interval; a push profile has
 * neither, because there is nothing to send and no timer to run. A serial
 * profile needs a baud rate; a TCP one needs a port. Showing every field always
 * would invite somebody to fill in a poll interval on a device that pushes and
 * then wonder why nothing polls.
 *
 * So the panels are driven by `communicationMode` and `connectionType`, which
 * is the same decision the server makes when it validates.
 *
 * ## The response pattern is the one field that has to be right
 *
 * It must contain a named group `value`. A pattern without one COMPILES and
 * MATCHES and yields nothing — so the reading is silently empty for ever, and
 * the failure appears as a scale that reads zero rather than as an error. The
 * server refuses it on save; the hint says so before somebody gets there, and
 * the placeholder is a real working pattern to start from.
 *
 * ## An undrivable protocol is declared, plainly
 *
 * ZKTeco, Modbus, OPC-UA, ESC/POS and ONVIF can be recorded — knowing what a
 * terminal speaks is useful even when this build cannot speak it. But the alert
 * says the platform will refuse to drive it, because the alternative is
 * somebody wiring up a fingerprint reader and waiting for punches that cannot
 * arrive.
 */
@Component({
  selector: 'app-device-profile-form-modal',
  templateUrl: './device-profile-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Alert,
    StatusChanger,
  ],
  providers: [
    provideFormStore<DeviceProfileRow | null, DeviceProfileRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          description: fb.control(''),

          deviceType: fb.control('scale'),
          connectionType: fb.control('tcp'),
          communicationMode: fb.control('polling'),
          protocol: fb.control('generic_ascii'),

          defaultPort: fb.control<number | null>(null),
          pollIntervalMs: fb.control<number | null>(null),
          timeoutMs: fb.control<number | null>(null),

          // The protocol template — flat controls in a nested group, because
          // that is what the server's `template` object wants.
          template: fb.group({
            requestCommand: fb.control(''),
            responsePattern: fb.control(''),
            stableToken: fb.control(''),
            unstableToken: fb.control(''),
            terminator: fb.control(''),
            decimals: fb.control<number | null>(null),
            defaultUnit: fb.control(''),
          }),

          serial: fb.group({
            baudRate: fb.control<number | null>(null),
            dataBits: fb.control<number | null>(null),
            stopBits: fb.control<number | null>(null),
            parity: fb.control(''),
          }),

          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<ProfileModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(DeviceProfilesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              description: row.description ?? '',
              deviceType: row.deviceType,
              connectionType: row.connectionType,
              communicationMode: row.communicationMode,
              protocol: row.protocol,
              defaultPort: row.defaultPort ?? null,
              pollIntervalMs: row.pollIntervalMs ?? null,
              timeoutMs: row.timeoutMs ?? null,
              template: {
                requestCommand: row.template?.requestCommand ?? '',
                responsePattern: row.template?.responsePattern ?? '',
                stableToken: row.template?.stableToken ?? '',
                unstableToken: row.template?.unstableToken ?? '',
                terminator: row.template?.terminator ?? '',
                /*
                 * `??`, not `||`.
                 *
                 * Zero implied decimals is a real setting — an indicator that
                 * sends whole kilogrammes — and `||` would replace it with
                 * null, so reopening the form would silently drop it. The
                 * opposite of the journal line's rule, where `??` passes a 0
                 * through and renders an empty side as a typed zero: which
                 * operator is right depends on whether 0 is a value or a blank,
                 * and here it is a value.
                 */
                decimals: row.template?.decimals ?? null,
                defaultUnit: row.template?.defaultUnit ?? '',
              },
              serial: {
                baudRate: row.serial?.baudRate ?? null,
                dataBits: row.serial?.dataBits ?? null,
                stopBits: row.serial?.stopBits ?? null,
                parity: row.serial?.parity ?? '',
              },
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              description: '',
              deviceType: 'scale',
              connectionType: 'tcp',
              communicationMode: 'polling',
              protocol: 'generic_ascii',
              defaultPort: null,
              pollIntervalMs: null,
              timeoutMs: null,
              template: {
                requestCommand: '',
                responsePattern: '',
                stableToken: '',
                unstableToken: '',
                terminator: '',
                decimals: null,
                defaultUnit: '',
              },
              serial: {
                baudRate: null,
                dataBits: null,
                stopBits: null,
                parity: '',
              },
              isActive: true,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(DeviceProfilesApi);

        /*
         * Blank strings are DROPPED, not sent.
         *
         * `StripNullsPipe` folds a null to undefined server-side, but an empty
         * string is a value — and an empty `responsePattern` on a profile that
         * had one would clear it. A field somebody did not fill in must not
         * erase what is stored.
         */
        const text = (raw: unknown): string | undefined => {
          const s = String(raw ?? '').trim();
          return s ? s : undefined;
        };
        const num = (raw: unknown): number | undefined => {
          if (raw === null || raw === undefined || raw === '') return undefined;
          const n = Number(raw);
          return Number.isFinite(n) ? n : undefined;
        };

        const template = {
          requestCommand: text(v.template?.requestCommand),
          responsePattern: text(v.template?.responsePattern),
          stableToken: text(v.template?.stableToken),
          unstableToken: text(v.template?.unstableToken),
          terminator: text(v.template?.terminator),
          decimals: num(v.template?.decimals),
          defaultUnit: text(v.template?.defaultUnit),
        };

        const serial = {
          baudRate: num(v.serial?.baudRate),
          dataBits: num(v.serial?.dataBits),
          stopBits: num(v.serial?.stopBits),
          parity: text(v.serial?.parity),
        };

        const body: DeviceProfilePayload = {
          name: v.name,
          description: text(v.description),
          deviceType: v.deviceType,
          connectionType: v.connectionType,
          communicationMode: v.communicationMode,
          protocol: v.protocol,
          defaultPort: num(v.defaultPort),
          pollIntervalMs: num(v.pollIntervalMs),
          timeoutMs: num(v.timeoutMs),
          isActive: Boolean(v.isActive),
        };

        // Only send the sub-objects when they carry something, so a TCP profile
        // does not write an empty `serial` block and vice versa.
        if (Object.values(template).some((x) => x !== undefined)) {
          body.template = template;
        }
        if (Object.values(serial).some((x) => x !== undefined)) {
          body.serial = serial;
        }

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.deviceProfiles.saved',
      embedded: true,
    }),
  ],
})
export class DeviceProfileFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    DeviceProfileRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ProfileModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(DeviceProfilesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly deviceTypes = signal<string[]>([]);
  protected readonly connectionTypes = signal<string[]>([]);
  protected readonly communicationModes = signal<string[]>([]);
  protected readonly protocols = signal<string[]>([]);
  protected readonly implemented = signal<DeviceProtocol[]>([]);

  /**
   * The live form values the panels switch on.
   *
   * Signals over the raw controls so the template re-renders when somebody
   * changes the mode — a `@if` on `form.value` would be evaluated once and then
   * never again under `OnPush`.
   */
  protected readonly mode = signal<string>('polling');
  protected readonly connection = signal<string>('tcp');
  protected readonly protocol = signal<string>('generic_ascii');

  protected readonly showPollInterval = computed(() =>
    needsPollInterval(this.mode() as any),
  );
  protected readonly showRequestCommand = computed(() =>
    needsRequestCommand(this.mode() as any),
  );
  protected readonly addressKind = computed(() =>
    addressKindFor(this.connection() as any),
  );
  protected readonly showSerial = computed(() => this.addressKind() === 'serial');

  /** A JSON protocol reads keys, not a regular expression. */
  protected readonly showPattern = computed(
    () => this.protocol() !== 'generic_json' && this.protocol() !== 'simulated',
  );

  protected readonly noDriver = computed(
    () => !protocolIsDrivable(this.protocol() as DeviceProtocol, this.implemented()),
  );

  /**
   * A working pattern to start from, rather than an empty box.
   *
   * Every generic-ASCII indicator this platform has met sends something of this
   * shape, and a placeholder that actually parses is the difference between
   * "type a regular expression" and "adjust this one".
   */
  protected readonly patternPlaceholder =
    '^(?<status>ST|US),(?:GS|NT),(?<value>[+-]?[\\d.]+),(?<unit>[A-Za-z]+)$';

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => {
        this.deviceTypes.set(enums.deviceTypes ?? []);
        this.connectionTypes.set(enums.connectionTypes ?? []);
        this.communicationModes.set(enums.communicationModes ?? []);
        this.protocols.set(enums.protocols ?? []);
        this.implemented.set(enums.implementedProtocols ?? []);
      });

    // Seed from the loaded row, then track. `emitEvent` is default, so the
    // initial `patchValue` from `toForm` also lands here.
    const sync = () => {
      const v = this.form.getRawValue() as any;
      this.mode.set(v.communicationMode ?? 'polling');
      this.connection.set(v.connectionType ?? 'tcp');
      this.protocol.set(v.protocol ?? 'generic_ascii');
    };
    sync();
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(sync);
  }

  /** Whether a protocol has a driver, for the option list's own marker. */
  protected drivable(protocol: string): boolean {
    return protocolIsDrivable(protocol as DeviceProtocol, this.implemented());
  }
}
