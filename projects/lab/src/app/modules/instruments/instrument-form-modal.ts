import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormGroup, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Option, SaControl, Select, Selection, Tab, Tabs } from '@space/ui';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { catchError, map, of, startWith } from 'rxjs';

import { ObjectId } from '../../core/models/lis.models';
import { InstrumentsApi } from './data-access/instruments.api';
import {
  ASTM_LOW_LEVELS,
  ASTM_SAMPLE_FIELDS,
  HL7_SAMPLE_FIELDS,
  HL7_VERSIONS,
  INSTRUMENT_DIRECTIONS,
  INSTRUMENT_DISCIPLINES,
  INSTRUMENT_ENCODINGS,
  INSTRUMENT_PROTOCOLS,
  INSTRUMENT_TRANSPORTS,
  InstrumentPayload,
  InstrumentPreset,
  InstrumentRow,
  SERIAL_BAUD_RATES,
  SERIAL_FLOW_CONTROLS,
  SERIAL_PARITIES,
  TCP_ROLES,
} from './data-access/instruments.models';

interface InstrumentModalData {
  value: string;
}

/** A form value: every number may arrive as text from a field, and blanks as ''. */
type Loose = Record<string, any>;

const num = (value: unknown): number | undefined => {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};
const text = (value: unknown): string | undefined => {
  const s = String(value ?? '').trim();
  return s || undefined;
};

function emptyForm(): Loose {
  return {
    id: null,
    preset: '',
    name: '',
    manufacturer: '',
    model: '',
    discipline: 'other',
    connector: '',
    protocol: 'astm',
    direction: 'unidirectional',
    transport: 'tcp',
    encoding: 'ascii',
    logQc: true,
    isActive: true,
    notes: '',
    serial: { port: '', baudRate: 9600, dataBits: 8, parity: 'none', stopBits: 1, flowControl: 'none' },
    tcp: { role: 'server', host: '', port: null },
    astm: { lowLevel: 'e1381', frameSize: null, sampleIdField: 'O.3', codeComponent: 4 },
    hl7: { version: '2.3.1', mllp: true, sampleIdField: 'OBR.3', codeComponent: 1, ack: true },
  };
}

/**
 * Create / edit one analyser.
 *
 * Picking a PRESET (create only) fills every field with that analyser's usual
 * LIS settings, and keeps its notes and confidence on screen: a preset is a
 * starting point, and the person still checks each value against the
 * analyser's own host-interface manual. Nothing re-applies it later.
 */
@Component({
  selector: 'app-instrument-form-modal',
  templateUrl: './instrument-form-modal.html',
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
    Tabs,
    Tab,
  ],
  providers: [
    provideFormStore<InstrumentRow | null, InstrumentRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const empty = emptyForm();
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          preset: fb.control(''),
          name: fb.control('', Validators.required),
          manufacturer: fb.control(''),
          model: fb.control(''),
          discipline: fb.control(empty['discipline']),
          connector: fb.control(''),
          protocol: fb.control(empty['protocol']),
          direction: fb.control(empty['direction']),
          transport: fb.control(empty['transport']),
          encoding: fb.control(empty['encoding']),
          logQc: fb.control(true),
          isActive: fb.control(true),
          notes: fb.control(''),
          serial: fb.group({
            port: fb.control(''),
            baudRate: fb.control<number | string>(9600),
            dataBits: fb.control<number | string>(8),
            parity: fb.control('none'),
            stopBits: fb.control<number | string>(1),
            flowControl: fb.control('none'),
          }),
          tcp: fb.group({
            role: fb.control('server'),
            host: fb.control(''),
            port: fb.control<number | string | null>(null),
          }),
          astm: fb.group({
            lowLevel: fb.control('e1381'),
            frameSize: fb.control<number | string | null>(null),
            sampleIdField: fb.control('O.3'),
            codeComponent: fb.control<number | string>(4),
          }),
          hl7: fb.group({
            version: fb.control('2.3.1'),
            mllp: fb.control(true),
            sampleIdField: fb.control('OBR.3'),
            codeComponent: fb.control<number | string>(1),
            ack: fb.control(true),
          }),
        });
      },
      load: () => {
        const { value } = inject<InstrumentModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(InstrumentsApi).get(value);
      },
      toForm: (row) => {
        const empty = emptyForm();
        if (!row) return empty;
        return {
          ...empty,
          id: row._id,
          preset: row.preset ?? '',
          name: row.name,
          manufacturer: row.manufacturer ?? '',
          model: row.model ?? '',
          discipline: row.discipline,
          connector: row.connector ?? '',
          protocol: row.protocol,
          direction: row.direction,
          transport: row.transport,
          encoding: row.encoding,
          logQc: row.logQc !== false,
          isActive: row.isActive !== false,
          notes: row.notes ?? '',
          serial: { ...empty['serial'], ...row.serial, port: row.serial?.port ?? '' },
          tcp: { ...empty['tcp'], ...row.tcp, host: row.tcp?.host ?? '', port: row.tcp?.port ?? null },
          astm: { ...empty['astm'], ...row.astm, frameSize: row.astm?.frameSize ?? null },
          hl7: { ...empty['hl7'], ...row.hl7 },
        };
      },
      submit: (value) => {
        const v = value as Loose;
        const api = inject(InstrumentsApi);
        const body: InstrumentPayload & { preset?: string } = {
          name: String(v['name']).trim(),
          manufacturer: text(v['manufacturer']) ?? null,
          model: text(v['model']) ?? null,
          discipline: v['discipline'],
          // '' unassigns the connector — the server reads it as "none".
          connector: (v['connector'] || '') as never,
          protocol: v['protocol'],
          direction: v['direction'],
          transport: v['transport'],
          encoding: v['encoding'],
          logQc: !!v['logQc'],
          isActive: !!v['isActive'],
          notes: text(v['notes']) ?? null,
          serial: {
            port: text(v['serial'].port) ?? null,
            baudRate: num(v['serial'].baudRate) ?? 9600,
            dataBits: (num(v['serial'].dataBits) ?? 8) as 7 | 8,
            parity: v['serial'].parity,
            stopBits: (num(v['serial'].stopBits) ?? 1) as 1 | 1.5 | 2,
            flowControl: v['serial'].flowControl,
          },
          tcp: { role: v['tcp'].role, host: text(v['tcp'].host) ?? null, port: num(v['tcp'].port) ?? null },
          astm: {
            lowLevel: v['astm'].lowLevel,
            frameSize: num(v['astm'].frameSize) ?? null,
            sampleIdField: v['astm'].sampleIdField,
            codeComponent: num(v['astm'].codeComponent) ?? 4,
          },
          hl7: {
            version: v['hl7'].version,
            mllp: !!v['hl7'].mllp,
            sampleIdField: v['hl7'].sampleIdField,
            codeComponent: num(v['hl7'].codeComponent) ?? 1,
            ack: !!v['hl7'].ack,
          },
        };
        if (!v['id'] && v['preset']) body.preset = v['preset'];
        return v['id'] ? api.update(v['id'], body) : api.create(body);
      },
      successToastKey: 'lis.instruments.saved',
      embedded: true,
    }),
  ],
})
export class InstrumentFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<InstrumentRow | null, unknown>;
  protected readonly form = this.store.form as unknown as FormGroup;
  protected readonly isNew = inject<InstrumentModalData>(DIALOG_DATA).value === 'new';

  protected readonly disciplines = INSTRUMENT_DISCIPLINES;
  protected readonly protocols = INSTRUMENT_PROTOCOLS;
  protected readonly directions = INSTRUMENT_DIRECTIONS;
  protected readonly transports = INSTRUMENT_TRANSPORTS;
  protected readonly encodings = INSTRUMENT_ENCODINGS;
  protected readonly baudRates = SERIAL_BAUD_RATES;
  protected readonly parities = SERIAL_PARITIES;
  protected readonly flowControls = SERIAL_FLOW_CONTROLS;
  protected readonly tcpRoles = TCP_ROLES;
  protected readonly astmLowLevels = ASTM_LOW_LEVELS;
  protected readonly astmSampleFields = ASTM_SAMPLE_FIELDS;
  protected readonly hl7SampleFields = HL7_SAMPLE_FIELDS;
  protected readonly hl7Versions = HL7_VERSIONS;

  private readonly api = inject(InstrumentsApi);
  private readonly destroyRef = inject(DestroyRef);

  /** Every preset, sorted maker then model — the picker's list. */
  protected readonly presets = toSignal(
    this.api.presets().pipe(
      map((list) => [...list].sort((a, b) => `${a.manufacturer} ${a.model}`.localeCompare(`${b.manufacturer} ${b.model}`))),
      catchError(() => of([] as InstrumentPreset[])),
    ),
    { initialValue: [] as InstrumentPreset[] },
  );

  private readonly presetKey = toSignal(
    this.form.controls['preset'].valueChanges.pipe(startWith(this.form.controls['preset'].value as string)),
    { initialValue: '' },
  );
  protected readonly transport = toSignal(
    this.form.controls['transport'].valueChanges.pipe(startWith(this.form.controls['transport'].value as string)),
    { initialValue: 'tcp' },
  );
  protected readonly protocol = toSignal(
    this.form.controls['protocol'].valueChanges.pipe(startWith(this.form.controls['protocol'].value as string)),
    { initialValue: 'astm' },
  );
  protected readonly tcpRole = toSignal(
    this.form.get('tcp.role')!.valueChanges.pipe(startWith(this.form.get('tcp.role')!.value as string)),
    { initialValue: 'server' },
  );

  /** The chosen preset — its notes and confidence stay on screen. */
  protected readonly preset = computed(() => this.presets().find((p) => p.key === this.presetKey()) ?? null);

  constructor() {
    // A preset fills the form the moment it is picked — on a new analyser only.
    this.form.controls['preset'].valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((key: string) => {
        if (!this.isNew || !key) return;
        const preset = this.presets().find((p) => p.key === key);
        if (preset) this.applyPreset(preset);
      });
  }

  protected presetLabel(preset: InstrumentPreset): string {
    return `${preset.manufacturer} — ${preset.model}`;
  }

  private applyPreset(preset: InstrumentPreset): void {
    const empty = emptyForm();
    const name = this.form.controls['name'].value as string;
    this.form.patchValue({
      name: name || `${preset.manufacturer} ${preset.model}`.slice(0, 120),
      manufacturer: preset.manufacturer,
      model: preset.model,
      discipline: preset.discipline,
      protocol: preset.protocol,
      direction: preset.bidirectional ? 'bidirectional' : 'unidirectional',
      transport: preset.defaultTransport,
      encoding: preset.encoding ?? 'ascii',
      serial: { ...empty['serial'], ...preset.serial },
      tcp: { ...empty['tcp'], ...preset.tcp },
      astm: { ...empty['astm'], ...preset.astm },
      hl7: { ...empty['hl7'], ...Object.fromEntries(Object.entries(preset.hl7 ?? {}).filter(([k]) => k !== 'message')) },
    });
  }
}
