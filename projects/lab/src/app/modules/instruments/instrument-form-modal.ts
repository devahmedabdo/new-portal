import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, InjectionToken, WritableSignal, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormGroup, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Option, SaControl, Select, Selection, Tab, Tabs } from '@space/ui';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, map, of, startWith, tap } from 'rxjs';

import { ObjectId } from '../../core/models/lis.models';
import { InstrumentsApi } from './data-access/instruments.api';
import {
  ASTM_LOW_LEVELS,
  ASTM_SAMPLE_FIELDS,
  HL7_CODE_FIELDS,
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
import { EMPTY_READING, readMessage, ReadSettings, Reading, ReadingProtocol } from './reading/message-reading';
import { InstrumentReadingPreview, normalizeCode, ReadingSuggestion } from './reading/instrument-reading-preview';
import { InstrumentHistograms } from './reading/instrument-histograms';
import { HistogramCode } from './reading/histogram-kinds';
import { AnalyserNetworkPanel } from './network/analyser-network-panel';
import { NetworkSettings } from './network/network-settings';

/** The analyser as loaded — its code table marks which codes a preview reads are mapped. */
const LOADED_INSTRUMENT = new InjectionToken<WritableSignal<InstrumentRow | null>>('LOADED_INSTRUMENT');

/** The tabs, in order — the reading tab is opened directly from an unread message. */
const READING_TAB = 3;

interface InstrumentModalData {
  value: string;
}

/** `PRL، CRP` — the distinct codes a choice reads, a few of them. */
function codesOf(codes: string[] | undefined): string {
  const unique = [...new Set(codes ?? [])];
  return unique.slice(0, 3).join('، ') + (unique.length > 3 ? '…' : '');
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
    histogramCodes: [],
    isActive: true,
    notes: '',
    serial: { port: '', baudRate: 9600, dataBits: 8, parity: 'none', stopBits: 1, flowControl: 'none' },
    tcp: { role: 'server', host: '', port: null, deviceIp: '', deviceMask: '255.255.255.0', deviceGateway: '', lisIp: '' },
    astm: { lowLevel: 'e1381', frameSize: null, sampleIdField: 'O.3', codeComponent: 4 },
    hl7: { version: '2.3.1', mllp: true, sampleIdField: 'OBR.3', codeField: 'OBX.3', codeComponent: 1, ack: true },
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
    InstrumentReadingPreview,
    InstrumentHistograms,
    AnalyserNetworkPanel,
  ],
  providers: [
    { provide: LOADED_INSTRUMENT, useFactory: () => signal<InstrumentRow | null>(null) },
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
          // Which histogram each histogram code is, where the analyser's names do not say.
          histogramCodes: fb.control<HistogramCode[]>([]),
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
            // The analyser's network (D33): what to type into it, and what the PC is checked against.
            deviceIp: fb.control(''),
            deviceMask: fb.control('255.255.255.0'),
            deviceGateway: fb.control(''),
            lisIp: fb.control(''),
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
            codeField: fb.control('OBX.3'),
            codeComponent: fb.control<number | string>(1),
            ack: fb.control(true),
          }),
        });
      },
      load: () => {
        const { value } = inject<InstrumentModalData>(DIALOG_DATA);
        const loaded = inject(LOADED_INSTRUMENT);
        return value === 'new' ? of(null) : inject(InstrumentsApi).get(value).pipe(tap((row) => loaded.set(row)));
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
          histogramCodes: row.histogramCodes ?? [],
          isActive: row.isActive !== false,
          notes: row.notes ?? '',
          serial: { ...empty['serial'], ...row.serial, port: row.serial?.port ?? '' },
          tcp: {
            ...empty['tcp'],
            ...row.tcp,
            host: row.tcp?.host ?? '',
            port: row.tcp?.port ?? null,
            // An analyser the PC dials was described by `host` before it had a network block.
            deviceIp: row.tcp?.deviceIp ?? (row.tcp?.role === 'client' ? row.tcp?.host : '') ?? '',
            deviceMask: row.tcp?.deviceMask || '255.255.255.0',
            deviceGateway: row.tcp?.deviceGateway ?? '',
            lisIp: row.tcp?.lisIp ?? '',
          },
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
          // Sent whole: `[]` reads codes and names as they come.
          histogramCodes: (v['histogramCodes'] ?? []) as HistogramCode[],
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
          tcp: {
            role: v['tcp'].role,
            // The PC dials the analyser's own address: one field on screen, `host` for the connector.
            host: (v['tcp'].role === 'client' ? text(v['tcp'].deviceIp) : text(v['tcp'].host)) ?? null,
            port: num(v['tcp'].port) ?? null,
            deviceIp: text(v['tcp'].deviceIp) ?? null,
            // The field starts at 255.255.255.0: kept only beside an address, where it means something.
            deviceMask: text(v['tcp'].deviceIp) ? text(v['tcp'].deviceMask) ?? null : null,
            deviceGateway: text(v['tcp'].deviceGateway) ?? null,
            lisIp: text(v['tcp'].lisIp) ?? null,
          },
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
            codeField: v['hl7'].codeField || 'OBX.3',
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
  protected readonly hl7CodeFields = HL7_CODE_FIELDS;
  /** `codeComponent` runs 1–10 on the server. */
  protected readonly components = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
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

  // ── the analyser's network (D33) ──────────────────────────────────────────

  private readonly tcpValue = toSignal(
    this.form.get('tcp')!.valueChanges.pipe(startWith(this.form.get('tcp')!.value as Loose)),
    { initialValue: this.form.get('tcp')!.value as Loose },
  );
  private readonly nameValue = toSignal(
    this.form.controls['name'].valueChanges.pipe(startWith(this.form.controls['name'].value as string)),
    { initialValue: '' },
  );

  /** What the network panel shows and checks this PC against: the TCP block as typed, trimmed. */
  protected readonly networkSettings = computed<NetworkSettings>(() => {
    const tcp = (this.tcpValue() ?? {}) as Loose;
    const port = tcp['port'] === null || tcp['port'] === '' ? NaN : Number(tcp['port']);
    const trim = (value: unknown) => String(value ?? '').trim();
    return {
      role: tcp['role'] === 'client' ? 'client' : 'server',
      port: Number.isFinite(port) ? port : null,
      protocol: this.protocol(),
      deviceIp: trim(tcp['deviceIp']),
      mask: trim(tcp['deviceMask']),
      gateway: trim(tcp['deviceGateway']),
      lisIp: trim(tcp['lisIp']),
    };
  });
  protected readonly analyserName = computed(() => String(this.nameValue() ?? '').trim());

  /** The PC is already on the analyser's network under another address: that one is the LIS IP. */
  protected useLisIp(ip: string): void {
    const control = this.form.get('tcp.lisIp')!;
    control.setValue(ip);
    control.markAsDirty();
  }

  // ── reading ───────────────────────────────────────────────────────────────

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly loaded = inject(LOADED_INSTRUMENT);
  private readonly tabs = viewChild(Tabs);

  protected readonly instrumentId = this.isNew ? null : inject<InstrumentModalData>(DIALOG_DATA).value;
  /** `?reading=<message>`: an unread message sent the person here — open on it, on the reading tab. */
  protected readonly preferredMessage = this.route.snapshot.queryParamMap.get('reading');

  private readonly astmValue = toSignal(this.form.get('astm')!.valueChanges.pipe(startWith(this.form.get('astm')!.value)), {
    initialValue: this.form.get('astm')!.value,
  });
  private readonly hl7Value = toSignal(this.form.get('hl7')!.valueChanges.pipe(startWith(this.form.get('hl7')!.value)), {
    initialValue: this.form.get('hl7')!.value,
  });
  /** The reading settings on screen, for the protocol on screen. */
  protected readonly readSettings = computed<ReadSettings>(() => {
    const hl7 = this.protocol() === 'hl7';
    const v = (hl7 ? this.hl7Value() : this.astmValue()) as Loose;
    return {
      sampleIdField: v['sampleIdField'],
      codeField: hl7 ? v['codeField'] || 'OBX.3' : undefined,
      codeComponent: num(v['codeComponent']) ?? (hl7 ? 1 : 4),
    };
  });
  /** The message the preview reads — the pickers label their choices with what it holds. */
  protected readonly readingText = signal('');
  protected readonly reading = computed<Reading>(() =>
    this.readingText().trim()
      ? readMessage(this.protocol() as ReadingProtocol, this.readingText(), this.readSettings())
      : EMPTY_READING,
  );
  protected readonly mappedCodes = computed(
    () => new Set((this.loaded()?.mappings ?? []).filter((m) => m.isActive !== false).map((m) => normalizeCode(m.code))),
  );

  constructor() {
    // Came from an unread message: the reading tab — and the link consumed, so
    // the next analyser opened from this page does not land there too.
    if (this.preferredMessage) {
      effect(() => this.tabs()?.active_index.set(READING_TAB));
      void this.router.navigate([], { queryParams: { reading: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }

    // A preset fills the form the moment it is picked — on a new analyser only.
    this.form.controls['preset'].valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((key: string) => {
        if (!this.isNew || !key) return;
        const preset = this.presets().find((p) => p.key === key);
        if (preset) this.applyPreset(preset);
      });
  }

  /** `OBR.3 — V-00071`: each place a barcode may be, with what it holds in the message. */
  protected sampleFieldLabel(field: string, empty: string): string {
    if (!this.reading().detected) return field;
    return `${field} — ${this.reading().sampleIdCandidates[field] || empty}`;
  }

  /** `OBX.4 — PRL`: each field that may name the test, with the codes it gives. */
  protected codeFieldLabel(field: string, empty: string): string {
    if (!this.reading().detected) return field;
    return `${field} — ${codesOf(this.reading().codeFieldCandidates[field]) || empty}`;
  }

  /** `2 — WBC، RBC، HGB`: each component, with the codes it gives. */
  protected componentLabel(n: number): string {
    const codes = codesOf(this.reading().componentCandidates[n]);
    return codes ? `${n} — ${codes}` : String(n);
  }

  /** A hint's change, onto the form — saved like any other edit. */
  protected applySuggestion(change: ReadingSuggestion): void {
    if (change.protocol) this.form.controls['protocol'].setValue(change.protocol);
    const group = this.form.get(this.protocol() === 'hl7' ? 'hl7' : 'astm') as FormGroup;
    const patch: Loose = {};
    if (change.sampleIdField) patch['sampleIdField'] = change.sampleIdField;
    if (change.codeField && this.protocol() === 'hl7') patch['codeField'] = change.codeField;
    if (change.codeComponent) patch['codeComponent'] = change.codeComponent;
    if (Object.keys(patch).length) group.patchValue(patch);
    this.form.markAsDirty();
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
