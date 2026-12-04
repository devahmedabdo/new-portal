/**
 * What the connector would read out of one analyser message — worked out here,
 * in the browser, so the analyser form can show what each READING setting makes
 * of a real message before anything is saved.
 *
 * A MIRROR of the desktop connector's readers (`desktop/src/connector/protocols/
 * hl7/message.js` and `astm/records.js`). The two copies are held together by
 * `reading-cases.json`, which both test suites run: a reading rule changed in
 * one copy only fails the other's tests. Dates are not read here — the preview
 * never shows them.
 */

export type ReadingProtocol = 'hl7' | 'astm';

export interface ReadSettings {
  sampleIdField: string;
  /** HL7 only: `OBX.3` | `OBX.4`. */
  codeField?: string;
  codeComponent: number;
}

export interface ReadRecord {
  code: string;
  value: string;
  unit?: string;
  /** The same result in other units, as the analyser wrote them (`1.70` `ng/dl`) — the server takes the one in its parameter's unit. */
  alternatives?: { value: string; unit: string }[];
  flags?: string[];
}

export interface ReadSample {
  sampleId: string;
  records: ReadRecord[];
  /**
   * The histograms the tube carried (an HL7 `ED` OBX): code and name only —
   * the connector sends their bytes beside the message for the server to read,
   * and a logged message's raw text has them `<binary omitted>`. Absent when none.
   */
  attachments?: { code: string; name?: string }[];
}

export interface Reading {
  /** What the text looks like, whatever the form's protocol says; null when neither. */
  detected: ReadingProtocol | null;
  /** The samples with at least one result read. */
  samples: ReadSample[];
  /** Samples that carried results none of which could be read — the connector sends them as `unread`. */
  unread: number;
  /** Each place a barcode may be → what that place holds in this message. */
  sampleIdCandidates: Record<string, string>;
  /** HL7: each OBX field → the test codes it gives (with the current component). */
  codeFieldCandidates: Record<string, string[]>;
  /** Each component of the code field → the codes it gives. */
  componentCandidates: Record<number, string[]>;
}

export const EMPTY_READING: Reading = {
  detected: null,
  samples: [],
  unread: 0,
  sampleIdCandidates: {},
  codeFieldCandidates: {},
  componentCandidates: {},
};

/** The widest component number offered — the server's limit for `codeComponent`. */
const MAX_COMPONENT = 10;

// ─── cleaning what was pasted ────────────────────────────────────────────────

const CONTROL_NAMES: Record<string, number> = {
  NUL: 0, SOH: 1, STX: 2, ETX: 3, EOT: 4, ENQ: 5, ACK: 6, BEL: 7, BS: 8, TAB: 9, LF: 10, VT: 11, FF: 12, CR: 13,
  SO: 14, SI: 15, DLE: 16, DC1: 17, DC2: 18, DC3: 19, DC4: 20, NAK: 21, SYN: 22, ETB: 23, CAN: 24, EM: 25, SUB: 26,
  ESC: 27, FS: 28, GS: 29, RS: 30, US: 31, DEL: 127,
};

/**
 * Text as it was pasted — the message itself, the raw text of a logged
 * message, or a block copied out of the analyser capture tool (`<VT>MSH|…<CR>`)
 * — down to the message: link framing gone, segments split by CR.
 */
export function cleanMessage(input: string): string {
  let text = input ?? '';
  if (/<(CR|LF|VT|FS|STX|ETX|ETB|ENQ|EOT)>/.test(text)) text = fromCaptureNotation(text);
  // MLLP: VT opens a message, FS closes it — at most a segment boundary.
  text = text.replace(/[\x0b\x1c]/g, '\r');
  // ASTM E1381: STX, frame number, text, ETX or ETB, two checksum digits, CR LF.
  if (text.includes('\x02')) {
    const frames = [...text.matchAll(/\x02[0-7]?([\s\S]*?)[\x03\x17](?:[0-9A-Fa-f]{2})?\r?\n?/g)].map((m) => m[1]);
    if (frames.length) text = frames.join('');
  }
  // EOT, ENQ, ACK, NAK: the link talking, not the message.
  text = text.replace(/[\x04\x05\x06\x15]/g, '');
  return text.replace(/\r\n|\n/g, '\r');
}

/**
 * The capture tool's log: `[time] DEVICE n bytes`, then the bytes indented,
 * control characters spelled `<CR>` and other bytes `<E9>`; its own replies
 * are `REPLY` blocks. Only what the DEVICE sent is kept.
 */
function fromCaptureNotation(text: string): string {
  const lines = text.split(/\r\n|\r|\n/);
  const hasHeaders = lines.some((line) => /^\[[\d:.]+\]\s+DEVICE\b/.test(line));
  const kept: string[] = [];
  let device = !hasHeaders;
  for (const line of lines) {
    if (/^\[[\d:.]+\]/.test(line)) {
      device = /^\[[\d:.]+\]\s+DEVICE\b/.test(line);
      continue;
    }
    if (device && !line.startsWith('--')) kept.push(line.replace(/^ {4}/, ''));
  }
  // The tool breaks a line only after a <CR> or <LF> it has already spelled out.
  const joined = kept.join('');
  const bytes: number[] = [];
  const token = /<([A-Z]{2,3}|[0-9A-F]{2})>/g;
  let at = 0;
  for (const match of joined.matchAll(token)) {
    for (const ch of joined.slice(at, match.index)) bytes.push(ch.charCodeAt(0) & 0xff);
    const name = match[1];
    bytes.push(name in CONTROL_NAMES ? CONTROL_NAMES[name] : parseInt(name, 16));
    at = (match.index ?? 0) + match[0].length;
  }
  for (const ch of joined.slice(at)) bytes.push(ch.charCodeAt(0) & 0xff);
  const data = new Uint8Array(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('latin1').decode(data);
  }
}

/** What a message looks like: HL7 (an MSH segment) or ASTM (an H record). */
export function detectProtocol(text: string): ReadingProtocol | null {
  const lines = text.split('\r').map((line) => line.trim());
  if (lines.some((line) => line.startsWith('MSH'))) return 'hl7';
  if (lines.some((line) => /^[0-7]?H[|\\^&!@#$]/.test(line))) return 'astm';
  return null;
}

/** Reads `input` as the connector would with these settings. */
export function readMessage(protocol: ReadingProtocol, input: string, settings: ReadSettings): Reading {
  const text = cleanMessage(input);
  if (!text.trim()) return EMPTY_READING;
  const detected = detectProtocol(text);
  const reading = protocol === 'hl7' ? readHl7(text, settings) : readAstm(text, settings);
  return { ...reading, detected };
}

/**
 * A value down to the value: the unit written into it as well (`>200.0 ng/mL`),
 * a second reading in another unit after it (`22.02 pmol/L  1.70 ng/dl↑` — the
 * first, in the record's own unit, is the one), and an arrow, which becomes a
 * flag (`H`, `L`). Only a NUMBER loses its unit: `NORMAL` with unit `L` stays.
 */
function cleanValue(raw: string, unit: string): { value: string; arrows: string[]; alternatives: { value: string; unit: string }[] } {
  const arrows = [...new Set([...raw.matchAll(/[↑↓]/g)].map((m) => (m[0] === '↑' ? 'H' : 'L')))];
  let value = raw.replace(/[↑↓]/g, '').trim();
  const alternatives: { value: string; unit: string }[] = [];
  if (unit) {
    const lead = new RegExp(`^([<>≤≥]?\\s*-?\\d+(?:\\.\\d+)?)\\s*${escapeRegExp(unit)}(?:\\s|$)`).exec(value);
    if (lead) {
      const rest = value.slice(lead[0].length);
      for (const m of rest.matchAll(/([<>≤≥]?\s*-?\d+(?:\.\d+)?)\s*([^\s\d][^\s]*)/g)) {
        if (alternatives.length < 5) alternatives.push({ value: m[1].replace(/\s+/g, ''), unit: m[2].slice(0, 40) });
      }
      value = lead[1].trim();
    } else if (value.endsWith(unit) && /\d\s*$/.test(value.slice(0, -unit.length))) value = value.slice(0, -unit.length).trim();
  }
  return { value, arrows, alternatives };
}

/** A run of spaces ends a code: the Finecare names fT4 `fT4  fT4`. */
const firstCode = (code: string) => code.split(/\s{2,}/)[0];

// ─── HL7 ─────────────────────────────────────────────────────────────────────

interface Hl7Delimiters {
  field: string;
  component: string;
  repeat: string;
  escape: string;
  sub: string;
}

interface Segment {
  name: string;
  fields: string[];
}

const BINARY_TYPES = new Set(['ED', 'RP']);
/** Mirrors the connector's `MAX_ATTACHMENT` / `MAX_ATTACHMENTS`: past either, a histogram is left out. */
const MAX_ATTACHMENT = 256 * 1024;
const MAX_ATTACHMENTS = 12;

/**
 * An ED OBX as the connector keeps it — its code, the name beside it (the
 * first OTHER of OBX-3's first two components), when its data part is not empty.
 */
function attachmentOf(segment: Segment, d: Hl7Delimiters, codeField: 3 | 4, component: number): { code: string; name?: string } | null {
  const code = obxCode(segment, d, codeField, component);
  const data = segment.fields[5] ?? '';
  const parts = data.split(d.component);
  const payload = (parts.length >= 5 ? parts[4] : parts[parts.length - 1]).trim();
  if (!code || !payload || data.length > MAX_ATTACHMENT) return null;
  const id = hl7Comps(segment.fields[codeField], d);
  const name = unescapeHl7(id.slice(0, 2).find((part, index) => index !== component - 1 && !!part) ?? '', d).trim();
  return { code: code.slice(0, 64), ...(name && name !== code ? { name: name.slice(0, 120) } : {}) };
}

function parseHl7(text: string): { d: Hl7Delimiters; segments: Segment[] } | null {
  const lines = text
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/^\s+/, ''))
    .filter(Boolean);
  const msh = lines.find((line) => line.startsWith('MSH'));
  if (!msh) return null;
  const field = msh[3] ?? '|';
  const enc = msh.slice(4, 8);
  const d = { field, component: enc[0] ?? '^', repeat: enc[1] ?? '~', escape: enc[2] ?? '\\', sub: enc[3] ?? '&' };
  const segments = lines.map((line) => {
    const parts = line.split(field);
    const name = parts[0].trim().toUpperCase();
    return { name, fields: name === 'MSH' ? ['MSH', field, ...parts.slice(1)] : parts };
  });
  return { d, segments };
}

function unescapeHl7(value: string, d: Hl7Delimiters): string {
  if (!value.includes(d.escape)) return value;
  const e = d.escape;
  return value
    .split(`${e}F${e}`).join(d.field)
    .split(`${e}S${e}`).join(d.component)
    .split(`${e}R${e}`).join(d.repeat)
    .split(`${e}T${e}`).join(d.sub)
    .split(`${e}E${e}`).join(e);
}

const hl7Comps = (field: string | undefined, d: Hl7Delimiters) => (field ?? '').split(d.component).map((part) => part.trim());

/** The code an OBX names, exactly as the connector reads it. */
function obxCode(segment: Segment, d: Hl7Delimiters, codeField: 3 | 4, component: number, fallback = true): string {
  const id = hl7Comps(segment.fields[codeField], d);
  const code = unescapeHl7(id[component - 1] || id.find(Boolean) || '', d).trim();
  if (code || !fallback || codeField !== 3) return firstCode(code);
  return firstCode(unescapeHl7(hl7Comps(segment.fields[4], d).find(Boolean) ?? '', d).trim());
}

function obxRecord(segment: Segment, d: Hl7Delimiters, codeField: 3 | 4, component: number): ReadRecord | null {
  const f = segment.fields;
  const valueType = (f[2] ?? '').trim().toUpperCase();
  if (BINARY_TYPES.has(valueType)) return null;
  const code = obxCode(segment, d, codeField, component);
  if (!code) return null;
  const parts = hl7Comps((f[5] ?? '').split(d.repeat)[0], d);
  const coded = valueType === 'CE' || valueType === 'CWE';
  const raw = unescapeHl7((coded ? parts[1] || parts[0] : parts.find(Boolean)) ?? '', d);
  if (raw.length > 2000) return null;
  const unit = unescapeHl7(hl7Comps(f[6], d)[0] ?? '', d).slice(0, 40);
  const { value, arrows, alternatives } = cleanValue(raw, unit);
  const record: ReadRecord = { code: code.slice(0, 64), value };
  if (unit) record.unit = unit;
  if (alternatives.length) record.alternatives = alternatives;
  const flags = (f[8] ?? '')
    .split(d.repeat)
    .flatMap((flag) => flag.split(d.component))
    .map((flag) => flag.trim())
    .filter(Boolean)
    .map((flag) => flag.slice(0, 20))
    .concat(arrows.filter((arrow) => !(f[8] ?? '').includes(arrow)))
    .slice(0, 20);
  if (flags.length) record.flags = flags;
  return record;
}

function firstFieldValue(segments: Segment[], where: string, d: Hl7Delimiters): string {
  const [name, n] = where.split('.');
  const segment = segments.find((s) => s.name === name);
  return segment ? unescapeHl7(hl7Comps(segment.fields[Number(n)], d).find(Boolean) ?? '', d) : '';
}

function readHl7(text: string, settings: ReadSettings): Omit<Reading, 'detected'> {
  const parsed = parseHl7(text);
  if (!parsed) return EMPTY_READING;
  const { d, segments } = parsed;
  const [sampleSegment, sampleField] = (settings.sampleIdField || 'OBR.3').split('.');
  const component = Math.max(1, Number(settings.codeComponent) || 1);
  const codeField: 3 | 4 = settings.codeField === 'OBX.4' ? 4 : 3;

  // One tube per OBR, the OBX results under it — as the connector groups them.
  const groups: {
    segments: Record<string, Segment>;
    records: ReadRecord[];
    results: number;
    attachments: { code: string; name?: string }[];
  }[] = [];
  let context: Record<string, Segment> = {};
  let group: (typeof groups)[number] | null = null;
  for (const segment of segments) {
    switch (segment.name) {
      case 'PID':
        context = { PID: segment };
        group = null;
        break;
      case 'ORC':
        context = { ...context, ORC: segment };
        break;
      case 'OBR':
        group = { segments: { ...context, OBR: segment }, records: [], results: 0, attachments: [] };
        groups.push(group);
        delete context['ORC'];
        break;
      case 'SPM':
        if (group) group.segments['SPM'] = segment;
        break;
      case 'OBX': {
        if (!group) {
          group = { segments: { ...context }, records: [], results: 0, attachments: [] };
          groups.push(group);
        }
        group.results++;
        if ((segment.fields[2] ?? '').trim().toUpperCase() === 'ED') {
          const attachment = attachmentOf(segment, d, codeField, component);
          if (attachment && group.attachments.length < MAX_ATTACHMENTS) group.attachments.push(attachment);
        }
        const record = obxRecord(segment, d, codeField, component);
        if (record) group.records.push(record);
        break;
      }
    }
  }
  const sampleOf = (g: (typeof groups)[number]) => {
    const source = g.segments[sampleSegment];
    return source ? unescapeHl7(hl7Comps(source.fields[Number(sampleField)], d).find(Boolean) ?? '', d) : '';
  };
  const samples = groups
    .filter((g) => g.records.length)
    .map((g) => ({ sampleId: sampleOf(g), records: g.records, ...(g.attachments.length ? { attachments: g.attachments } : {}) }));
  // The connector sends the WHOLE message as one unread sample when it read nothing.
  const unread = samples.length === 0 && groups.some((g) => g.results > 0) ? 1 : 0;

  const results = segments.filter((s) => s.name === 'OBX' && !BINARY_TYPES.has((s.fields[2] ?? '').trim().toUpperCase()));
  const sampleIdCandidates: Record<string, string> = {};
  for (const where of ['OBR.3', 'OBR.2', 'SPM.2', 'ORC.3', 'ORC.2', 'PID.3']) sampleIdCandidates[where] = firstFieldValue(segments, where, d);
  const codeFieldCandidates: Record<string, string[]> = {
    'OBX.3': results.map((s) => obxCode(s, d, 3, component, false)).filter(Boolean),
    'OBX.4': results.map((s) => obxCode(s, d, 4, component)).filter(Boolean),
  };
  const widest = Math.min(MAX_COMPONENT, Math.max(1, ...results.map((s) => hl7Comps(s.fields[codeField], d).length)));
  const componentCandidates: Record<number, string[]> = {};
  for (let n = 1; n <= widest; n++) componentCandidates[n] = results.map((s) => obxCode(s, d, codeField, n)).filter(Boolean);
  return { samples, unread, sampleIdCandidates, codeFieldCandidates, componentCandidates };
}

// ─── ASTM ────────────────────────────────────────────────────────────────────

interface AstmDelimiters {
  field: string;
  repeat: string;
  component: string;
  escape: string;
}

const ASTM_DEFAULTS: AstmDelimiters = { field: '|', repeat: '\\', component: '^', escape: '&' };

function astmDelimiters(line: string): AstmDelimiters {
  if (!/^\d?H/.test(line)) return ASTM_DEFAULTS;
  const start = line.indexOf('H') + 1;
  const [field, repeat, component, escape] = [line[start], line[start + 1], line[start + 2], line[start + 3]];
  if (!field || !repeat || !component || !escape) return ASTM_DEFAULTS;
  return { field, repeat, component, escape };
}

function unescapeAstm(value: string, d: AstmDelimiters): string {
  if (!value.includes(d.escape)) return value;
  const e = d.escape;
  return value
    .split(`${e}F${e}`).join(d.field)
    .split(`${e}S${e}`).join(d.component)
    .split(`${e}R${e}`).join(d.repeat)
    .split(`${e}E${e}`).join(e);
}

const astmComps = (field: string | undefined, d: AstmDelimiters) => (field ?? '').split(d.component).map((part) => part.trim());
const firstAstm = (field: string | undefined, d: AstmDelimiters) => astmComps(field, d).find((part) => part.length > 0) ?? '';
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function astmLines(text: string): string[] {
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/^[0-7](?=[HPOQRCMLS][|\\^&!])/, ''))
    .filter((line) => line.trim().length > 0);
}

function astmCode(parts: string[], d: AstmDelimiters, component: number): string {
  const test = astmComps(parts[2], d);
  return unescapeAstm(test[component - 1] || test.find(Boolean) || '', d).trim();
}

function astmRecord(parts: string[], d: AstmDelimiters, component: number): ReadRecord | null {
  const code = astmCode(parts, d, component);
  if (!code) return null;
  const value = unescapeAstm(firstAstm(parts[3], d), d).slice(0, 2000);
  const record: ReadRecord = { code: code.slice(0, 64), value };
  const unit = unescapeAstm(firstAstm(parts[4], d), d).slice(0, 40);
  if (unit) record.unit = unit;
  const flags = unescapeAstm(parts[6] ?? '', d)
    .split(new RegExp(`[${escapeRegExp(d.repeat + d.component)}]`))
    .map((flag) => flag.trim())
    .filter(Boolean)
    .map((flag) => flag.slice(0, 20))
    .slice(0, 20);
  if (flags.length) record.flags = flags;
  return record;
}

function readAstm(text: string, settings: ReadSettings): Omit<Reading, 'detected'> {
  const lines = astmLines(text);
  const d = astmDelimiters(lines.find((line) => /^\d?H/.test(line)) ?? '');
  const [sampleRecord, sampleField] = (settings.sampleIdField || 'O.3').split('.');
  const component = Math.max(1, Number(settings.codeComponent) || 4);

  const samples: ReadSample[] = [];
  let unread = 0;
  let patient: string[] | null = null;
  let firstOrder: string[] | null = null;
  let firstPatient: string[] | null = null;
  const results: string[][] = [];
  let current: { sample: ReadSample; hadResult: boolean } | null = null;

  const sampleIdOf = (order: string[] | null) => {
    const parts = sampleRecord === 'P' ? patient : order;
    return unescapeAstm(firstAstm(parts?.[Number(sampleField) - 1], d), d);
  };
  const close = () => {
    if (current) {
      if (current.sample.records.length) samples.push(current.sample);
      else if (current.hadResult) unread++;
    }
    current = null;
  };

  for (const line of lines) {
    const parts = line.split(d.field);
    switch (line[0].toUpperCase()) {
      case 'P':
        close();
        patient = parts;
        firstPatient ??= parts;
        break;
      case 'O':
        close();
        firstOrder ??= parts;
        // O.12 "Q": a quality-control run — not a patient's result, and the connector keeps it apart.
        current = { sample: { sampleId: sampleIdOf(parts), records: [] }, hadResult: false };
        break;
      case 'R': {
        current ??= { sample: { sampleId: sampleIdOf(null), records: [] }, hadResult: false };
        current.hadResult = true;
        results.push(parts);
        const record = astmRecord(parts, d, component);
        if (record) current.sample.records.push(record);
        break;
      }
      case 'Q':
      case 'L':
        close();
        break;
    }
  }
  close();

  const field = (parts: string[] | null, n: number) => unescapeAstm(firstAstm(parts?.[n - 1], d), d);
  const sampleIdCandidates: Record<string, string> = {
    'O.3': field(firstOrder, 3),
    'O.4': field(firstOrder, 4),
    'P.3': field(firstPatient, 3),
    'P.4': field(firstPatient, 4),
  };
  const widest = Math.min(MAX_COMPONENT, Math.max(1, ...results.map((parts) => astmComps(parts[2], d).length)));
  const componentCandidates: Record<number, string[]> = {};
  for (let n = 1; n <= widest; n++) componentCandidates[n] = results.map((parts) => astmCode(parts, d, n)).filter(Boolean);
  return { samples, unread, sampleIdCandidates, codeFieldCandidates: {}, componentCandidates };
}
