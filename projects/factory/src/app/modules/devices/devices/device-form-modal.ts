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
import { Alert, Option, SaControl, Select, Selection } from '@space/ui';

import { LocalizedText, LookupItem, ObjectId } from '../../../core/models/erp.models';
import { DeviceProfilesApi, DevicesApi } from '../data-access/devices.api';
import {
  DeviceCommunicationMode,
  DeviceConnectionType,
  DevicePayload,
  DeviceProfileRow,
  DeviceRow,
  addressKindFor,
  needsHttpPath,
} from '../data-access/devices.models';

interface DeviceModalData {
  value: string;
}

/**
 * Create or edit a device — one machine, one address, one profile.
 *
 * ## The PROFILE decides which fields this form asks for
 *
 * That is the whole point of the profile existing. Choosing "generic TCP scale,
 * polling" means the form wants an IP address and a port; choosing a serial
 * profile means it wants a COM port and an agent instead. A form that showed
 * every field always would invite a TCP device with a baud rate and a serial
 * device with an IP address — both of which the server refuses, and neither of
 * which anybody sets on purpose.
 *
 * The device type comes from the profile and is not editable here: a device on
 * a scale profile is a scale, and letting somebody call it a printer would make
 * the weighbridge's "this is not a scale" refusal unreachable in exactly the
 * cases it exists for.
 *
 * ## A credential is write-only, and the form says which ones are set
 *
 * `secrets` never comes back — it is `select: false` on the schema and stripped
 * from every response — so the form receives `secretNames` and renders "set"
 * beside each. Leaving a field blank keeps what is stored; that is why the
 * server MERGES rather than replacing, and why this form must not send an empty
 * string for a password somebody did not retype.
 *
 * Clearing one is deliberate and explicit, through the switch — not a side
 * effect of an empty box.
 *
 * ## The observed status is absent from this form entirely
 *
 * `deviceStatus`, `lastSeenAt`, `failureCount` are written by the gateway from
 * what it saw, and the server deletes them from any PATCH. A form that could
 * set `online` could make the monitor lie about a dead scale.
 */
@Component({
  selector: 'app-device-form-modal',
  templateUrl: './device-form-modal.html',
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
    Selection,
    Alert,
  ],
  providers: [
    provideFormStore<DeviceRow | null, DeviceRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),

          profileId: fb.control<ObjectId | null>(null, Validators.required),

          // Overridable from the profile's default — a factory with two
          // identical indicators on different ports needs this.
          communicationMode: fb.control<DeviceCommunicationMode | ''>(''),

          ipAddress: fb.control(''),
          port: fb.control<number | null>(null),
          /** `COM3`, `/dev/ttyUSB0` — the server's field is `serialPath`. */
          serialPath: fb.control(''),
          /**
           * The HTTP path, which is stored in `configuration` rather than in a
           * column of its own. See `addressKindFor`.
           */
          httpPath: fb.control(''),

          /**
           * An external agent owns this device.
           *
           * Set for anything the ERP cannot reach itself — a serial cable in
           * another building, a terminal behind a firewall. The gateway then
           * leaves it alone entirely rather than retrying an address it can
           * never open.
           */
          agentId: fb.control(''),
          /*
           * The camera watching what this device measures — scales, in
           * practice. The picker below only appears for one, because a camera
           * paired to a printer is a setting that can only confuse.
           */
          cameraDeviceId: fb.control<string | null>(null),

          location: fb.group({
            label: fb.control(''),
          }),

          // Credentials. Write-only; blank means "leave what is stored".
          username: fb.control(''),
          password: fb.control(''),
          apiKey: fb.control(''),
          /** Explicitly wipes the stored credentials. Not an empty box. */
          clearSecrets: fb.control(false),

          enabled: fb.control(true),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<DeviceModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(DevicesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              profileId: row.profileId,
              communicationMode: row.communicationMode ?? '',
              ipAddress: row.ipAddress ?? '',
              port: row.port ?? null,
              serialPath: row.serialPath ?? '',
              httpPath: String((row.configuration as any)?.['path'] ?? ''),
              agentId: row.agentId ?? '',
              cameraDeviceId: row.cameraDeviceId ? String(row.cameraDeviceId) : null,
              location: { label: row.location?.label ?? '' },
              // Never populated from the server — there is nothing to populate
              // them with, and that is the point.
              username: '',
              password: '',
              apiKey: '',
              clearSecrets: false,
              enabled: row.enabled,
              notes: row.notes ?? '',
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              profileId: null,
              communicationMode: '' as const,
              ipAddress: '',
              port: null,
              serialPath: '',
              httpPath: '',
              agentId: '',
              cameraDeviceId: null,
              location: { label: '' },
              username: '',
              password: '',
              apiKey: '',
              clearSecrets: false,
              enabled: true,
              notes: '',
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(DevicesApi);

        const text = (raw: unknown): string | undefined => {
          const s = String(raw ?? '').trim();
          return s ? s : undefined;
        };
        const num = (raw: unknown): number | undefined => {
          if (raw === null || raw === undefined || raw === '') return undefined;
          const n = Number(raw);
          return Number.isFinite(n) ? n : undefined;
        };

        const body: DevicePayload = {
          name: v.name,
          profileId: v.profileId,
          ipAddress: text(v.ipAddress),
          port: num(v.port),
          serialPath: text(v.serialPath),
          agentId: text(v.agentId),
          /*
           * Null, not undefined, when nothing is chosen.
           *
           * Undefined is dropped from the payload and the stored pairing would
           * survive being cleared — a camera nobody thinks is attached, still
           * photographing every truck.
           */
          cameraDeviceId: v.cameraDeviceId || null,
          enabled: Boolean(v.enabled),
          notes: text(v.notes),
        };

        if (text(v.communicationMode)) {
          body.communicationMode = v.communicationMode;
        }
        if (text(v.location?.label)) {
          body.location = { label: String(v.location.label).trim() };
        }

        /*
         * The HTTP path rides in `configuration`, which is a free-form object
         * for exactly this: per-device settings a profile cannot predict. Sent
         * only when it has a value, so saving a TCP device does not write an
         * empty `path` key onto it.
         */
        if (text(v.httpPath)) {
          body.configuration = { path: String(v.httpPath).trim() };
        }

        /*
         * Only the credentials somebody actually typed.
         *
         * The server MERGES secrets, so an omitted name keeps its stored value
         * and an EMPTY string clears it. Sending every field always would wipe
         * the password of anybody who edited the port — which is why blanks are
         * dropped here and clearing is its own explicit switch.
         */
        const secrets: Record<string, string> = {};
        for (const name of ['username', 'password', 'apiKey'] as const) {
          const typed = text(v[name]);
          if (typed) secrets[name] = typed;
          else if (v.clearSecrets) secrets[name] = '';
        }
        if (Object.keys(secrets).length) body.secrets = secrets;

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.devices.saved',
      embedded: true,
    }),
  ],
})
export class DeviceFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    DeviceRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<DeviceModalData>(DIALOG_DATA).value === 'new';

  private readonly profilesApi = inject(DeviceProfilesApi);
  private readonly devicesApi = inject(DevicesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly profiles = signal<LookupItem[]>([]);
  protected readonly communicationModes = signal<string[]>([]);

  /** The chosen profile, in full — it decides which fields the form shows. */
  protected readonly profile = signal<DeviceProfileRow | null>(null);
  protected readonly agent = signal<string>('');
  protected readonly secretNames = signal<string[]>([]);

  /**
   * Cameras this device could be paired with.
   *
   * Loaded only for a scale — see the control's note — and by `list` with a
   * type filter rather than `/devices/lookup`, which takes a search term and
   * no device type. An unfiltered picker would offer a printer, and a
   * weighbridge asking a printer for a photograph fails silently for ever.
   */
  protected readonly cameras = signal<LookupItem[]>([]);

  /** Whether to offer the pairing at all. A scale is the only thing that uses it. */
  protected readonly isScale = signal(false);

  /**
   * The profile's connection type, which is what picks the address fields.
   *
   * Read from the profile rather than from a control, because a device does not
   * choose its connection type — the profile is the protocol, and the cable is
   * part of it.
   */
  protected readonly addressKind = computed(() => {
    if (this.agent()) return 'agent' as const;
    return addressKindFor(this.profile()?.connectionType as DeviceConnectionType);
  });

  protected readonly effectiveMode = computed(
    () => this.profile()?.communicationMode ?? null,
  );

  /** An HTTP-family device answers at a path; a TCP one has no use for it. */
  protected readonly showHttpPath = computed(() =>
    needsHttpPath(this.profile()?.connectionType as DeviceConnectionType),
  );

  constructor() {
    this.profilesApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.profiles.set(rows ?? []));

    this.profilesApi
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.communicationModes.set(enums.communicationModes ?? []));

    /*
     * Which credentials are SET, which is all a browser ever learns.
     *
     * `FormStore` does not expose the row it loaded, and the form deliberately
     * has no control holding a secret value, so the names are fetched here.
     * `secretNames` is the server's answer to "render 'password: set' without
     * the password reaching the client" — the values are `select: false` on the
     * schema and stripped from every response.
     */
    const { value } = inject<DeviceModalData>(DIALOG_DATA);
    if (value !== 'new') {
      inject(DevicesApi)
        .get(value)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (row) => this.secretNames.set(row.secretNames ?? []),
          // A failed read here costs a label, not the form.
          error: () => this.secretNames.set([]),
        });
    }

    const sync = () => {
      const v = this.form.getRawValue() as any;
      this.agent.set(String(v.agentId ?? '').trim());
      this.resolveProfile(v.profileId);
    };
    sync();
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(sync);
  }

  /**
   * Loads the chosen profile so the form knows what to ask for.
   *
   * The lookup gives a label and an id; the address fields need the connection
   * type and the mode, which only the full record carries. Fetched on change
   * rather than eagerly for all of them, because a factory can have dozens.
   */
  private lastProfileId: string | null = null;

  private resolveProfile(profileId: unknown): void {
    const id = profileId ? String(profileId) : null;
    if (id === this.lastProfileId) return;
    this.lastProfileId = id;

    if (!id) {
      this.profile.set(null);
      return;
    }

    this.profilesApi
      .get(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.profile.set(row);
          this.onDeviceType(row?.deviceType);
        },
        error: () => this.profile.set(null),
      });
  }

  /**
   * The device type decides whether a camera pairing is even a question.
   *
   * Driven from the PROFILE rather than a form field, because that is where
   * the type actually comes from — `applyProfileDefaults` copies it on to the
   * device server-side, so the profile is the earliest and only honest source
   * while the form is open.
   */
  private onDeviceType(deviceType: string | undefined): void {
    const scale = deviceType === 'scale';
    this.isScale.set(scale);

    if (!scale) {
      // Cleared, not merely hidden: a pairing left behind on a device that is
      // no longer a scale is a setting nobody can see and nothing will use.
      this.form.get('cameraDeviceId')?.setValue(null, { emitEvent: false });
      this.cameras.set([]);
      return;
    }

    if (this.cameras().length) return;

    this.devicesApi
      .list({ limit: 50, columns: { deviceType: 'camera', enabled: 'true' } })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          // `items`, not `data`: `ApiService.list` has already unwrapped the
          // envelope, and `data` is the key inside it.
          const rows: DeviceRow[] = page?.items ?? [];
          this.cameras.set(
            rows.map((row) => ({
              _id: String(row._id),
              label: `${row.code} — ${row.name?.ar || row.name?.en || ''}`,
            })) as LookupItem[],
          );
        },
        error: () => this.cameras.set([]),
      });
  }
}
