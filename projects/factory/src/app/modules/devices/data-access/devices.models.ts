import {
  LocalizedText,
  ObjectId,
  SoftDeletable,
} from '../../../core/models/erp.models';

// ── the enums, mirrored from the schemas ─────────────────────────────────────

export type DeviceType =
  | 'scale'
  | 'biometric'
  | 'barcode'
  | 'rfid'
  | 'camera'
  | 'printer'
  | 'plc'
  | 'temperature_sensor'
  | 'humidity_sensor'
  | 'pressure_sensor'
  | 'energy_meter'
  | 'quality_device'
  | 'other';

export type DeviceConnectionType =
  | 'tcp'
  | 'udp'
  | 'http'
  | 'https'
  | 'rs232'
  | 'usb'
  | 'serial'
  | 'websocket'
  | 'other';

/**
 * How the conversation is shaped, and it decides what the form asks for.
 *
 * - `polling` — we ask on a timer, so a request command is required.
 * - `push` / `event` — it speaks when it chooses, so there is nothing to send
 *   and no interval to set.
 * - `manual` — nothing runs in the background; a screen reads it on demand.
 */
export type DeviceCommunicationMode = 'polling' | 'push' | 'event' | 'manual';

/**
 * What the device speaks.
 *
 * The last five are **declared without being implemented** — a profile records
 * that a terminal speaks ZKTeco so the register is honest about the estate,
 * and the platform refuses to drive it rather than reading its bytes as
 * generic ASCII and reporting a plausible number. `implementedProtocols` from
 * `/device-profiles/enums` is the list that actually has a driver, and the
 * form shows the difference.
 */
export type DeviceProtocol =
  | 'generic_ascii'
  | 'generic_json'
  | 'raw'
  | 'simulated'
  | 'generic_serial'
  | 'zkteco'
  | 'modbus_tcp'
  | 'opc_ua'
  | 'esc_pos'
  | 'onvif';

/**
 * The observed status — a CACHE of what the gateway last saw, not a setting.
 *
 * The one stored state in a codebase where nothing stores a balance, and it is
 * stored because the alternative is opening a socket to render a table. It is
 * therefore always presented with `lastSeenAt` beside it: a row saying `online`
 * whose last contact was yesterday is a gateway that stopped, and showing the
 * badge alone would hide that.
 */
export type DeviceStatus = 'online' | 'offline' | 'connecting' | 'error' | 'disabled';

export type DeviceEventType =
  | 'weight_reading'
  | 'weight_stable'
  | 'attendance'
  | 'tag_read'
  | 'barcode_scan'
  | 'sensor_reading'
  | 'machine_status'
  | 'production_count'
  | 'image_captured'
  | 'print_result'
  | 'quality_result'
  | 'connection'
  | 'error'
  | 'command';

/** How long an event is kept. `live` expires in minutes; `retained` never. */
export type DeviceEventRetention = 'live' | 'event' | 'audit' | 'retained';

/** What the adapter says this device can be asked to do. */
export type DeviceCapabilityName =
  | 'READ'
  | 'STREAM'
  | 'COMMAND'
  | 'STABLE_DETECTION'
  | 'LIVE_READING'
  | 'ZERO'
  | 'TARE'
  | 'PRINT'
  | 'START'
  | 'STOP';

// ── profiles ────────────────────────────────────────────────────────────────

/**
 * The protocol, as data.
 *
 * A profile is what makes a new indicator model a ROW rather than a
 * deployment: the request to send, the pattern to read the answer with, and
 * the tokens that mean "settled". A named capture group `value` is mandatory —
 * a pattern without one compiles and matches and yields nothing, so the
 * server refuses it on save rather than at three in the morning.
 */
export interface ProtocolTemplate {
  /** Sent to ask for a reading. Required in `polling` mode. */
  requestCommand?: string;
  /** Must contain `(?<value>…)`. Optional groups: `status`, `unit`. */
  responsePattern?: string;
  /** The token in `status` that means settled, e.g. `ST`. */
  stableToken?: string;
  /** The token that means moving, e.g. `US`. */
  unstableToken?: string;
  /** What ends a message on a stream, e.g. `\r\n`. */
  terminator?: string;
  /**
   * Implied decimal places, for indicators that send `0035400` meaning 354.00.
   *
   * Applied ONLY when the matched text has no decimal point of its own, so a
   * profile that sets it cannot silently divide a number that was already
   * scaled.
   */
  decimals?: number;
  defaultUnit?: string;
  /** For `generic_json`: which JSON keys carry the value, unit and stability. */
  fieldMap?: Record<string, string>;
}

export interface SerialSettings {
  baudRate?: number;
  dataBits?: number;
  stopBits?: number;
  parity?: string;
}

export interface DeviceProfileRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  description?: string;
  deviceType: DeviceType;
  connectionType: DeviceConnectionType;
  communicationMode: DeviceCommunicationMode;
  protocol: DeviceProtocol;
  defaultPort?: number;
  pollIntervalMs?: number;
  timeoutMs?: number;
  template?: ProtocolTemplate;
  serial?: SerialSettings;
  capabilities?: DeviceCapabilityName[];
  /** A shipped profile. Not editable or deletable. */
  isSystem: boolean;
  isActive: boolean;
}

export interface DeviceProfilePayload {
  code?: string;
  name?: LocalizedText;
  description?: string;
  deviceType?: DeviceType;
  connectionType?: DeviceConnectionType;
  communicationMode?: DeviceCommunicationMode;
  protocol?: DeviceProtocol;
  defaultPort?: number;
  pollIntervalMs?: number;
  timeoutMs?: number;
  template?: ProtocolTemplate;
  serial?: SerialSettings;
  isActive?: boolean;
}

export interface DeviceProfileEnums {
  deviceTypes: DeviceType[];
  connectionTypes: DeviceConnectionType[];
  communicationModes: DeviceCommunicationMode[];
  protocols: DeviceProtocol[];
  /** The subset with a driver. Everything else is a declaration only. */
  implementedProtocols: DeviceProtocol[];
}

// ── devices ─────────────────────────────────────────────────────────────────

export interface DeviceLocation {
  label?: string;
  productionLineId?: ObjectId;
  warehouseId?: ObjectId;
  machineId?: ObjectId;
}

export interface DeviceRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  profileId: ObjectId;
  /** Populated by `default_relations` on the repository. */
  profile?: Pick<
    DeviceProfileRow,
    'code' | 'name' | 'protocol' | 'connectionType' | 'communicationMode'
  > & { _id: ObjectId; capabilities?: DeviceCapabilityName[] };

  deviceType: DeviceType;
  connectionType: DeviceConnectionType;
  communicationMode: DeviceCommunicationMode;

  ipAddress?: string;
  port?: number;
  /** `COM3`, `/dev/ttyUSB0`. Serial and USB only, and read by an AGENT. */
  serialPath?: string;


  location?: DeviceLocation;
  configuration?: Record<string, unknown>;

  /**
   * The names of the credentials held, never the values.
   *
   * `secrets` is `select: false` on the schema and stripped from every
   * response, so this array is all a screen ever sees — enough to render
   * "password: set" without the password reaching the browser.
   */
  secretNames?: string[];

  /** An external agent owns this device; the ERP does not drive it. */
  agentId?: string;
 
  /**
   * The camera that watches what this device measures. Set on a SCALE.
   *
   * The weighbridge photographs the truck at the instant a weight is captured
   * and keeps the picture beside the figure — "the lorry weighed 24,690 and
   * here is the lorry" settles a dispute the number alone cannot.
   *
   * It hangs off the scale rather than the camera because the question asked is
   * "I am capturing on THIS bridge, is there a picture to take". Always
   * optional: a weighing never waits on a lens.
   */
  cameraDeviceId?: ObjectId | null;
 
  enabled: boolean;

  // The observed cache. Read-only — the server deletes these from any PATCH.
  deviceStatus: DeviceStatus;
  lastSeenAt?: string;
  lastReadingAt?: string;
  lastConnectedAt?: string;
  lastError?: string;
  failureCount?: number;

  notes?: string;
}

export interface DevicePayload {
  code?: string;
  name?: LocalizedText;
  profileId?: ObjectId;
  deviceType?: DeviceType;
  communicationMode?: DeviceCommunicationMode;
  ipAddress?: string;
  port?: number;
  /** `COM3`, `/dev/ttyUSB0`. Serial and USB only, and read by an AGENT. */
  serialPath?: string;

  location?: DeviceLocation;
  configuration?: Record<string, unknown>;
  /** Write-only. Sending an empty value clears one. */
  secrets?: Record<string, string>;
  agentId?: string;
  /** A camera to photograph what this device measures. Scales, in practice. */
  cameraDeviceId?: ObjectId | null;
  enabled?: boolean;
  notes?: string;
}

export interface DeviceStatusRow {
  deviceStatus: DeviceStatus;
  enabled: boolean;
  lastSeenAt: string | null;
  lastReadingAt: string | null;
  lastConnectedAt: string | null;
  lastError: string | null;
  failureCount: number;
}

export interface DeviceStatusSummary {
  byStatus: Partial<Record<DeviceStatus, number>>;
  /** How many the gateway is actually holding a connection for. */
  driving: number;
}

export interface DeviceCapabilityReport {
  capabilities: DeviceCapabilityName[];
  driver: string | null;
  /** False when the protocol is declared but has no driver. */
  implemented: boolean;
}

export interface DeviceEventRow {
  _id: ObjectId;
  deviceId: ObjectId;
  deviceCode?: string;
  deviceType?: DeviceType;
  eventType: DeviceEventType;
  timestamp: string;
  receivedAt: string;
  payload?: Record<string, any>;
  metadata?: Record<string, any>;
  retention: DeviceEventRetention;
  expiresAt?: string | null;
  message?: string;
  consumedBy?: { module: string; documentId: ObjectId };
}

export interface DeviceReading {
  eventType: DeviceEventType;
  timestamp?: string;
  payload?: { value?: number; unit?: string; stable?: boolean; [k: string]: any };
  metadata?: Record<string, any>;
}

export interface DeviceConnectionTestResult {
  success: boolean;
  reachable: boolean;
  responseTimeMs?: number;
  error?: string;
  sampleReading?: DeviceReading | null;
  diagnostics?: Record<string, any>;
}

export interface DeviceLiveSnapshot {
  latest: DeviceEventRow | null;
  lastStable: DeviceEventRow | null;
}

// ── weighing tickets ────────────────────────────────────────────────────────

export type WeighingDirection = 'inbound' | 'outbound';
export type WeighingTicketStatus = 'open' | 'closed' | 'cancelled';

export interface WeighingCapture {
  value: number;
  unit: string;
  at: string;
  deviceId?: ObjectId;
  /** The event the number came from, promoted so the TTL cannot delete it. */
  deviceEventId?: ObjectId;
  stable?: boolean;
  /** True when somebody typed it. Always accompanied by `notes`. */
  capturedManually: boolean;
  capturedBy?: ObjectId;
  notes?: string;
 
  /**
   * The photograph of the vehicle, taken as this weight was captured.
   *
   * A storage KEY, never a URL — the endpoint is authenticated, so the picture
   * is fetched as a blob and object-URLed, the same way the company logo is.
   * Absent far more often than present: no camera paired, none bought, or one
   * unplugged. Read that as "no photograph", never as an error.
   */
  imageKey?: string | null;
  imageMimeType?: string | null;
  /** The device event behind it, retained so the TTL cannot delete evidence. */
  imageEventId?: ObjectId | null;
 }

export interface WeighingTicketRow extends SoftDeletable {
  code: string;
  ticketStatus: WeighingTicketStatus;
  direction: WeighingDirection;
  vehiclePlate: string;
  driverName?: string;

  partnerId?: ObjectId;
  itemId?: ObjectId;
  purchaseOrderId?: ObjectId;
  salesOrderId?: ObjectId;

  firstWeight: WeighingCapture;
  secondWeight?: WeighingCapture;
  /** Derived on close. Never sent by a client. */
  netWeight?: number;
  weightUnit?: string;

  goodsReceiptId?: ObjectId;
  deliveryNoteId?: ObjectId;

  cancelReason?: string;
  notes?: string;
  closedBy?: ObjectId;
}

/** One weight, from a device or by hand. Mirrors `captureSchema`. */
export interface WeighingCapturePayload {
  deviceId?: ObjectId;
  value?: number;
  unit?: string;
  manual?: boolean;
  reason?: string;
}

export interface WeighingTicketPayload {
  code?: string;
  direction?: WeighingDirection;
  vehiclePlate?: string;
  driverName?: string;
  partnerId?: ObjectId;
  itemId?: ObjectId;
  purchaseOrderId?: ObjectId;
  salesOrderId?: ObjectId;
  firstWeight?: WeighingCapturePayload;
  notes?: string;
}

// ── the shared helpers ──────────────────────────────────────────────────────

/**
 * The badge tone for an observed status.
 *
 * `connecting` is neutral rather than a warning: it is the normal state for a
 * second or two after a restart, and colouring it amber makes a healthy
 * gateway look like a fault every time it reconnects.
 */
export function deviceStatusTone(
  status: DeviceStatus | undefined,
): 'success' | 'error' | 'warning' | 'neutral' {
  switch (status) {
    case 'online':
      return 'success';
    case 'error':
      return 'error';
    case 'offline':
      return 'warning';
    default:
      return 'neutral';
  }
}

/**
 * Is the cached status contradicted by how long it has been since contact?
 *
 * A row reading `online` whose last contact was an hour ago is a gateway that
 * stopped without writing a status — the one failure the cache cannot express.
 * The monitor shows this as a warning ON the badge rather than trusting it, so
 * the disagreement is visible instead of being hidden behind a green pill.
 */
export function statusIsStale(row: {
  deviceStatus?: DeviceStatus;
  lastSeenAt?: string | null;
}, staleAfterSeconds = 120): boolean {
  if (row.deviceStatus !== 'online') return false;
  if (!row.lastSeenAt) return true;
  const age = (Date.now() - new Date(row.lastSeenAt).getTime()) / 1000;
  return age > staleAfterSeconds;
}

/**
 * Which address field this connection type needs.
 *
 * The form asks for exactly one, because a serial device with an IP address
 * and a TCP device with a COM port are both nonsense that the server refuses —
 * and a form that offers every field invites both.
 */
export function addressKindFor(
  connectionType: DeviceConnectionType | undefined,
): 'network' | 'serial' | 'none' {
  switch (connectionType) {
    case 'tcp':
    case 'udp':
    // HTTP is a network address too: host and port, exactly like TCP. What is
    // extra is the PATH, which lives in `configuration` — there is no `url`
    // column, deliberately, because a second addressing field is a second
    // thing to keep in step with the first.
    case 'http':
    case 'https':
    case 'websocket':
      return 'network';
    case 'rs232':
    case 'serial':
    case 'usb':
      return 'serial';
    default:
      return 'none';
  }
}

/** An HTTP-family device also wants a path, which a TCP one has no use for. */
export function needsHttpPath(
  connectionType: DeviceConnectionType | undefined,
): boolean {
  return (
    connectionType === 'http' ||
    connectionType === 'https' ||
    connectionType === 'websocket'
  );
}

/** Polling is the only mode with an interval to set. */
export function needsPollInterval(mode: DeviceCommunicationMode | undefined): boolean {
  return mode === 'polling';
}

/** A request command is meaningless unless we are the ones asking. */
export function needsRequestCommand(
  mode: DeviceCommunicationMode | undefined,
): boolean {
  return mode === 'polling' || mode === 'manual';
}

/**
 * A protocol that has no driver in this build.
 *
 * The profile still saves — recording what a terminal speaks is useful even
 * when we cannot speak it — but the screen must say so plainly, because the
 * alternative is somebody adding a ZKTeco reader and waiting for punches that
 * will never arrive.
 */
export function protocolIsDrivable(
  protocol: DeviceProtocol | undefined,
  implemented: DeviceProtocol[],
): boolean {
  return !!protocol && implemented.includes(protocol);
}

/** An open ticket is a truck on site. Closed and cancelled are both finished. */
export function ticketIsOpen(row: { ticketStatus?: WeighingTicketStatus }): boolean {
  return row.ticketStatus === 'open';
}

/**
 * `abs(first − second)`, mirrored so the gate screen can preview the net.
 *
 * Kept identical to `ErpWeighbridgeService.close` — absolute, rounded to three
 * places — because a preview that disagreed with the saved figure by a rounding
 * step would have the operator querying the ticket they just watched being
 * made. It is a PREVIEW: the server computes the stored value.
 */
export function previewNet(first: number, second: number): number {
  return Math.round(Math.abs(first - second) * 1000) / 1000;
}

/** Which weight is the load, for display. The net is `abs()` either way. */
export function grossFor(row: WeighingTicketRow): WeighingCapture | undefined {
  if (!row.secondWeight) return row.firstWeight;
  return row.direction === 'inbound' ? row.firstWeight : row.secondWeight;
}

export function tareFor(row: WeighingTicketRow): WeighingCapture | undefined {
  if (!row.secondWeight) return undefined;
  return row.direction === 'inbound' ? row.secondWeight : row.firstWeight;
}

/** Minutes since a timestamp, for "on site for 12 min" and "last seen". */
export function minutesSince(at: string | null | undefined): number | null {
  if (!at) return null;
  const ms = Date.now() - new Date(at).getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.round(ms / 60000));
}

/** `1h 20m`, or `—` for nothing. Matches the maintenance module's format. */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return '—';
  }
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}
