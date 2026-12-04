import { ObjectId } from '../../../core/models/lis.models';
import type { HistogramCode } from '../reading/histogram-kinds';

/**
 * Analyser connection — the shapes of `apps/lab/src/modules/instruments/FRONTEND.md`.
 * Every list below mirrors the server's own; a value it does not know is
 * refused there with a 422.
 */

export const INSTRUMENT_DISCIPLINES = [
  'hematology',
  'chemistry',
  'immunoassay',
  'coagulation',
  'urinalysis',
  'electrolytes',
  'hba1c',
  'blood-gas',
  'microbiology',
  'esr',
  'protein',
  'other',
] as const;
export type InstrumentDiscipline = (typeof INSTRUMENT_DISCIPLINES)[number];

export const INSTRUMENT_PROTOCOLS = ['astm', 'hl7'] as const;
export const INSTRUMENT_DIRECTIONS = ['unidirectional', 'bidirectional'] as const;
export const INSTRUMENT_TRANSPORTS = ['serial', 'tcp'] as const;
export const TCP_ROLES = ['server', 'client'] as const;
export const SERIAL_BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200] as const;
export const SERIAL_PARITIES = ['none', 'even', 'odd', 'mark', 'space'] as const;
export const SERIAL_FLOW_CONTROLS = ['none', 'xonxoff', 'rtscts'] as const;
export const INSTRUMENT_ENCODINGS = ['ascii', 'latin1', 'utf8', 'windows-1256'] as const;
export const ASTM_LOW_LEVELS = ['e1381', 'none'] as const;
export const ASTM_SAMPLE_FIELDS = ['O.3', 'O.4', 'P.3', 'P.4'] as const;
export const HL7_SAMPLE_FIELDS = ['OBR.3', 'OBR.2', 'SPM.2', 'ORC.3', 'ORC.2', 'PID.3'] as const;
export const HL7_VERSIONS = ['2.3', '2.3.1', '2.4', '2.5', '2.5.1'] as const;
/** Which OBX field names the test — OBX-4 on analysers that leave OBX-3 empty (Wondfo Finecare). */
export const HL7_CODE_FIELDS = ['OBX.3', 'OBX.4'] as const;

export type InstrumentProtocol = (typeof INSTRUMENT_PROTOCOLS)[number];
export type InstrumentTransport = (typeof INSTRUMENT_TRANSPORTS)[number];
export type InstrumentLinkState = 'unknown' | 'connected' | 'listening' | 'disconnected' | 'error';

export interface InstrumentSerial {
  port?: string | null;
  baudRate: number;
  dataBits: 7 | 8;
  parity: (typeof SERIAL_PARITIES)[number];
  stopBits: 1 | 1.5 | 2;
  flowControl: (typeof SERIAL_FLOW_CONTROLS)[number];
}

export interface InstrumentTcp {
  role: (typeof TCP_ROLES)[number];
  host?: string | null;
  port?: number | null;
  /**
   * The analyser's own network settings, and the PC's address on that network
   * (the "LIS IP" typed into the analyser) — shown as what to set on the
   * analyser, and checked against the PC that holds it (D33). The connector
   * reads none of them; in `client` role the form keeps `host` equal to `deviceIp`.
   */
  deviceIp?: string | null;
  deviceMask?: string | null;
  deviceGateway?: string | null;
  lisIp?: string | null;
}

export interface InstrumentAstm {
  lowLevel: (typeof ASTM_LOW_LEVELS)[number];
  frameSize?: number | null;
  sampleIdField: (typeof ASTM_SAMPLE_FIELDS)[number];
  codeComponent: number;
}

export interface InstrumentHl7 {
  version: (typeof HL7_VERSIONS)[number];
  mllp: boolean;
  sampleIdField: (typeof HL7_SAMPLE_FIELDS)[number];
  codeField: (typeof HL7_CODE_FIELDS)[number];
  codeComponent: number;
  ack: boolean;
}

export interface InstrumentMapping {
  _id?: ObjectId;
  code: string;
  parameter: ObjectId;
  factor?: number | null;
  offset?: number | null;
  decimals?: number | null;
  valueMap?: { from: string; to: string }[] | null;
  sendInOrders?: boolean;
  isActive?: boolean;
  note?: string | null;
}

export interface InstrumentRow {
  _id: ObjectId;
  name: string;
  preset?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  discipline: InstrumentDiscipline;
  connector?: ObjectId | null;
  branch?: ObjectId | null;
  protocol: InstrumentProtocol;
  direction: (typeof INSTRUMENT_DIRECTIONS)[number];
  transport: InstrumentTransport;
  serial: InstrumentSerial;
  tcp: InstrumentTcp;
  astm: InstrumentAstm;
  hl7: InstrumentHl7;
  encoding: (typeof INSTRUMENT_ENCODINGS)[number];
  logQc: boolean;
  /** Which histogram each histogram code is, where the analyser's names do not say (`none`: not a histogram). */
  histogramCodes?: HistogramCode[];
  mappings: InstrumentMapping[];
  configRevision: number;
  isActive: boolean;
  notes?: string | null;
  linkState: InstrumentLinkState;
  linkStateAt?: string | null;
  linkError?: string | null;
  lastMessageAt?: string | null;
  createdAt?: string;
}

export type InstrumentPayload = Partial<
  Omit<InstrumentRow, '_id' | 'mappings' | 'configRevision' | 'linkState' | 'linkStateAt' | 'linkError' | 'lastMessageAt'>
>;

export interface InstrumentPreset {
  key: string;
  manufacturer: string;
  model: string;
  discipline: InstrumentDiscipline;
  protocol: InstrumentProtocol;
  transports: InstrumentTransport[];
  defaultTransport: InstrumentTransport;
  serial?: Partial<InstrumentSerial>;
  tcp?: { role: 'server' | 'client'; port?: number };
  bidirectional: boolean;
  astm?: Partial<InstrumentAstm>;
  hl7?: Partial<InstrumentHl7> & { message?: string };
  encoding?: InstrumentRow['encoding'];
  notes: string;
  confidence: 'high' | 'medium' | 'low';
  sources?: string;
  /** Speaks its own format, not ASTM or HL7 — the connector needs a driver for it. */
  proprietary?: boolean;
  mappingCount: number;
}

export interface MappingSuggestion {
  code: string;
  parameterCode: string | null;
  parameter: ObjectId | null;
  parameterName: string | null;
  unit: string | null;
  note: string | null;
  /** The preset's conversion, only where this laboratory's parameter is in the unit it converts to. */
  factor?: number | null;
  decimals?: number | null;
}

/** A code the analyser has actually sent — `GET /instruments/:id/seen-codes`. */
export interface SeenCode {
  code: string;
  count: number;
  value: string | null;
  /** The unit the analyser sent it in. */
  unit: string | null;
  /** The same result in other units, as the analyser wrote them. */
  alternatives?: { value: string; unit: string }[];
  /** The analyser writes the parameter's own unit too: that reading is entered as written, no factor. */
  asWritten?: { value: string; unit: string } | null;
  lastAt: string;
  /** The code table maps it already. */
  mapped: boolean;
  parameter: ObjectId | null;
  parameterName: string | null;
  parameterUnit: string | null;
  factor: number | null;
  decimals: number | null;
  note: string | null;
}

/** Whether two units are the same, as the server compares them (mIU/L is µIU/mL). */
export function sameUnit(a: string | null | undefined, b: string | null | undefined): boolean {
  const key = (unit: string | null | undefined) => {
    const k = String(unit ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(/[µμ]/g, 'u');
    return k === 'miu/l' ? 'uiu/ml' : k;
  };
  return key(a) === key(b);
}

export interface ConnectorRow {
  _id: ObjectId;
  name: string;
  keyHint?: string | null;
  isActive: boolean;
  lastSeenAt?: string | null;
  lastIp?: string | null;
  version?: string | null;
  hostname?: string | null;
  notes?: string | null;
  createdAt?: string;
}

export interface ConnectorWithKey {
  connector: ConnectorRow;
  key: string;
}

export const MESSAGE_STATUSES = [
  'applied',
  'partial',
  'unmatched_sample',
  'unmatched_codes',
  'not_ordered',
  'rejected',
  'error',
  'unread',
  'logged',
  'answered',
  'unanswered',
  'dismissed',
] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number] | 'resolved';

/** The statuses the inbox holds — a person has to look. */
export const ATTENTION_STATUSES: readonly MessageStatus[] = [
  'partial',
  'unmatched_sample',
  'unmatched_codes',
  'not_ordered',
  'rejected',
  'error',
  'unread',
];

export interface MessageRecord {
  code: string;
  value: string;
  unit?: string;
  /** The same result in other units, as the analyser wrote them — the one in the parameter's unit is entered as written. */
  alternatives?: { value: string; unit: string }[];
  flags?: string[];
  status?: string;
  completedAt?: string;
  comment?: string;
}

export interface MessageOutcome {
  applied: { visitItem: ObjectId; test: ObjectId; testName?: string; codes: string[] }[];
  unmappedCodes: string[];
  notOrdered: string[];
  refused: { code: string; reason: string; detail?: string }[];
  skipped: { visitItem: ObjectId; testName?: string; reason: string }[];
  orderedCodes?: string[];
}

/** One histogram on a message — see `InstrumentMessageRow.histograms`. */
export interface MessageHistogram {
  code: string;
  name?: string | null;
  kind: 'wbc' | 'rbc' | 'plt' | 'other';
  format: 'image' | 'data' | 'unreadable';
  image?: { key: string; mimeType: string; size: number } | null;
  points?: number[] | null;
  lines?: number[] | null;
  preview?: string | null;
}

export interface InstrumentMessageRow {
  _id: ObjectId;
  messageId: string;
  instrument?: ObjectId | null;
  connector: ObjectId;
  kind: 'result' | 'qc' | 'query';
  sampleId?: string | null;
  records: MessageRecord[];
  raw?: string | null;
  /**
   * The histograms it carried, as the server read them when it arrived: an
   * image (stored), the curve's heights, or unreadable — with the start of
   * what came, which is how a new analyser's way of writing one is learnt.
   */
  histograms?: MessageHistogram[];
  status: MessageStatus;
  outcome: MessageOutcome;
  /** Values a person typed from this message, for codes the analyser could not enter. */
  manualEntries?: { code: string; value: string; visitItem: ObjectId; testName?: string | null; by?: ObjectId | null; at: string }[];
  visit?: ObjectId | null;
  visitCode?: string | null;
  needsAttention: boolean;
  receivedAt: string;
  processedAt?: string | null;
  resolvedAt?: string | null;
}

/** A connector beats every 30 s; two minutes of silence reads as offline. */
export const CONNECTOR_ONLINE_MS = 2 * 60 * 1000;

export function isConnectorOnline(row: Pick<ConnectorRow, 'lastSeenAt' | 'isActive'>, now = Date.now()): boolean {
  if (!row.isActive || !row.lastSeenAt) return false;
  return now - new Date(row.lastSeenAt).getTime() < CONNECTOR_ONLINE_MS;
}

/** The badge colour a status reads in. */
export function statusColor(status: MessageStatus): 'success' | 'warning' | 'error' | 'primary' | 'neutral' {
  switch (status) {
    case 'applied':
    case 'answered':
    case 'resolved':
      return 'success';
    case 'partial':
    case 'not_ordered':
    case 'unmatched_codes':
    case 'unread':
      return 'warning';
    case 'unmatched_sample':
    case 'rejected':
    case 'error':
      return 'error';
    case 'logged':
      return 'primary';
    default:
      return 'neutral';
  }
}

export function linkStateColor(state: InstrumentLinkState): 'success' | 'warning' | 'error' | 'neutral' {
  if (state === 'connected' || state === 'listening') return 'success';
  if (state === 'error') return 'error';
  if (state === 'disconnected') return 'warning';
  return 'neutral';
}

/** `NEG=Negative` lines ⇄ a value map. Blank lines and lines without `=` are skipped. */
export function parseValueMap(text: string): { from: string; to: string }[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.split('='))
    .filter((parts) => parts.length >= 2 && parts[0].trim() && parts.slice(1).join('=').trim())
    .map((parts) => ({ from: parts[0].trim(), to: parts.slice(1).join('=').trim() }));
}

export function formatValueMap(map: { from: string; to: string }[] | null | undefined): string {
  return (map ?? []).map((entry) => `${entry.from}=${entry.to}`).join('\n');
}
