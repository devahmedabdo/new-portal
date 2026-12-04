// @ts-check
'use strict';

/**
 * HL7 v2 — the messages analysers send (ORU^R01 results, QRY^Q02 queries) and
 * the acknowledgements and answers the LIS sends back.
 *
 * Fields are numbered from the segment name, so in `fields`, `SEG-n` is
 * `fields[n]` — MSH included: MSH-1 is the field separator itself and MSH-2
 * the encoding characters, which is why MSH is split one place differently.
 */

const MAX_RAW = 64 * 1024;
/** Value types that carry binary — a histogram, a scattergram — never a result. */
const BINARY_TYPES = new Set(['ED', 'RP']);
/**
 * A histogram's bytes, kept: one attachment at most this long (its OBX-5 as
 * sent — a Mindray WBC bitmap is a few kilobytes of base64), and at most this
 * many per tube. Past either, it is left out — the RESULTS still go.
 */
const MAX_ATTACHMENT = 256 * 1024;
const MAX_ATTACHMENTS = 12;

/**
 * @typedef {{ field: string, component: string, repeat: string, escape: string, sub: string }} Hl7Delimiters
 * @typedef {{ name: string, fields: string[], line: string }} Segment
 * @typedef {{ delimiters: Hl7Delimiters, segments: Segment[], msh: Segment, type: string, trigger: string, controlId: string, version: string }} Hl7Message
 * @typedef {import('../astm/records').ResultRecord} ResultRecord
 * @typedef {{ sampleIdField?: string, codeField?: string, codeComponent?: number }} Hl7ReadSettings
 */

/** @param {string} text */
function parseHl7(text) {
  const lines = text.split(/\r\n|\r|\n/).map((line) => line.replace(/^\s+/, '')).filter(Boolean);
  const mshLine = lines.find((line) => line.startsWith('MSH'));
  if (!mshLine) throw new Error('no MSH segment');
  const field = mshLine[3] ?? '|';
  const enc = mshLine.slice(4, 8);
  /** @type {Hl7Delimiters} */
  const delimiters = { field, component: enc[0] ?? '^', repeat: enc[1] ?? '~', escape: enc[2] ?? '\\', sub: enc[3] ?? '&' };

  /** @type {Segment[]} */
  const segments = lines.map((line) => {
    const parts = line.split(field);
    const name = parts[0].trim().toUpperCase();
    // MSH-1 is the separator, so MSH's fields sit one place on from the split.
    const fields = name === 'MSH' ? ['MSH', field, ...parts.slice(1)] : parts;
    return { name, fields, line };
  });
  const msh = /** @type {Segment} */ (segments.find((s) => s.name === 'MSH'));
  const [type = '', trigger = ''] = (msh.fields[9] ?? '').split(delimiters.component);
  return {
    delimiters,
    segments,
    msh,
    type: type.trim().toUpperCase(),
    trigger: trigger.trim().toUpperCase(),
    controlId: (msh.fields[10] ?? '').trim(),
    version: (msh.fields[12] ?? '').split(delimiters.component)[0].trim() || '2.3.1',
  };
}

/** `\F\ \S\ \R\ \E\ \T\` back to what they stand for. @param {string} value @param {Hl7Delimiters} d */
function unescapeHl7(value, d) {
  if (!value.includes(d.escape)) return value;
  const e = d.escape;
  return value
    .split(`${e}F${e}`).join(d.field)
    .split(`${e}S${e}`).join(d.component)
    .split(`${e}R${e}`).join(d.repeat)
    .split(`${e}T${e}`).join(d.sub)
    .split(`${e}E${e}`).join(e);
}

/** @param {string} value @param {Hl7Delimiters} d */
function escapeHl7(value, d) {
  const e = d.escape;
  return String(value ?? '')
    .split(e).join(`${e}E${e}`)
    .split(d.field).join(`${e}F${e}`)
    .split(d.component).join(`${e}S${e}`)
    .split(d.repeat).join(`${e}R${e}`)
    .split(d.sub).join(`${e}T${e}`)
    .replace(/[\r\n]+/g, ' ');
}

/** @param {string} field @param {Hl7Delimiters} d */
function comps(field, d) {
  return (field ?? '').split(d.component).map((part) => part.trim());
}

/** `20261012093000[.1234][+0300]` → an ISO instant. @param {string} value */
function hl7Date(value) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?(?:\.\d+)?([+-]\d{4})?/.exec((value ?? '').trim());
  if (!m) return undefined;
  const parts = [Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0)];
  let date;
  if (m[7]) {
    const sign = m[7][0] === '-' ? -1 : 1;
    const offset = sign * (Number(m[7].slice(1, 3)) * 60 + Number(m[7].slice(3, 5)));
    date = new Date(Date.UTC(parts[0], parts[1], parts[2], parts[3], parts[4], parts[5]) - offset * 60_000);
  } else {
    date = new Date(parts[0], parts[1], parts[2], parts[3], parts[4], parts[5]);
  }
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** @param {Date} [date] */
function hl7Stamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/**
 * @typedef {{ code: string, name?: string, data: string }} Attachment
 *   A histogram or scattergram as the analyser sent it: the OBX's code and the
 *   name beside it (`WBC Histogram. BMP`), and its OBX-5 untouched — an ED's
 *   `^Image^BMP^Base64^Qk0…`, a list of numbers, whatever this analyser writes.
 *   The connector does not read it: the server does, so a new analyser's way
 *   of writing one is a server change, never a reinstall.
 */

/**
 * An ORU's tubes: one per OBR, with the OBX results under it — and its
 * histograms (`attachments`), when it sent any.
 *
 * @param {Hl7Message} message
 * @param {Hl7ReadSettings} settings
 * @returns {{ kind: 'result', sampleId: string, records: ResultRecord[], raw: string, attachments?: Attachment[] }[]}
 */
function resultsOf(message, settings = {}) {
  const d = message.delimiters;
  const [segmentName, fieldNumber] = (settings.sampleIdField ?? 'OBR.3').split('.');
  const codeComponent = Math.max(1, Number(settings.codeComponent ?? 1));
  const codeField = settings.codeField === 'OBX.4' ? 4 : 3;

  /** @type {{ segments: Record<string, Segment>, records: ResultRecord[], lines: string[], attachments: Attachment[] }[]} */
  const groups = [];
  /** @type {Record<string, Segment>} */
  let context = {};
  /** @type {(typeof groups)[number] | null} */
  let group = null;

  for (const segment of message.segments) {
    switch (segment.name) {
      case 'MSH':
        break;
      case 'PID':
        context = { PID: segment };
        group = null;
        break;
      case 'ORC':
        context = { ...context, ORC: segment };
        break;
      case 'OBR':
        group = { segments: { ...context, OBR: segment }, records: [], lines: [segment.line], attachments: [] };
        groups.push(group);
        delete context.ORC;
        break;
      case 'SPM':
        if (group) {
          group.segments.SPM = segment;
          group.lines.push(segment.line);
        }
        break;
      case 'OBX': {
        if (!group) {
          group = { segments: { ...context }, records: [], lines: [], attachments: [] };
          groups.push(group);
        }
        const valueType = (segment.fields[2] ?? '').trim().toUpperCase();
        // A histogram's bytes are not a result, and would swamp the raw text:
        // they travel beside it, as an attachment, for the server to read.
        group.lines.push(BINARY_TYPES.has(valueType) ? omitValue(segment, d) : segment.line);
        if (valueType === 'ED') {
          const attachment = attachmentOf(segment, d, codeComponent, codeField);
          if (attachment && group.attachments.length < MAX_ATTACHMENTS) group.attachments.push(attachment);
        }
        const record = obxRecord(segment, d, codeComponent, codeField);
        if (record) group.records.push(record);
        break;
      }
      case 'NTE': {
        if (group) group.lines.push(segment.line);
        const last = group?.records[group.records.length - 1];
        const note = unescapeHl7(segment.fields[3] ?? '', d).trim();
        if (last && note) last.comment = [last.comment, note].filter(Boolean).join(' ').slice(0, 500);
        break;
      }
      default:
        if (group) group.lines.push(segment.line);
    }
  }

  return groups
    .filter((g) => g.records.length)
    .map((g) => {
      const source = g.segments[segmentName];
      const sampleId = source ? unescapeHl7(comps(source.fields[Number(fieldNumber)] ?? '', d).find(Boolean) ?? '', d) : '';
      const head = [message.msh.line, g.segments.PID?.line, g.segments.ORC?.line].filter(Boolean);
      const raw = [...head, ...g.lines].join('\r');
      return {
        kind: /** @type {const} */ ('result'),
        sampleId,
        records: g.records,
        raw: raw.slice(0, MAX_RAW),
        ...(g.attachments.length ? { attachments: g.attachments } : {}),
      };
    });
}

/**
 * A result message nothing could be read out of — sent anyway, `records: []`,
 * so the laboratory SEES what its analyser sent (the server files it as
 * `unread`) and can set the analyser's reading settings from it. Dropping it
 * is how a new analyser used to fail: silently, until somebody came with a
 * capture tool.
 *
 * @param {Hl7Message} message @param {Hl7ReadSettings} settings
 * @returns {{ kind: 'result', sampleId: string, records: ResultRecord[], raw: string }}
 */
function unreadOf(message, settings = {}) {
  const d = message.delimiters;
  const [segmentName, fieldNumber] = (settings.sampleIdField ?? 'OBR.3').split('.');
  const source = message.segments.find((s) => s.name === segmentName);
  const sampleId = source ? unescapeHl7(comps(source.fields[Number(fieldNumber)] ?? '', d).find(Boolean) ?? '', d) : '';
  const raw = message.segments
    .map((s) => (s.name === 'OBX' && BINARY_TYPES.has((s.fields[2] ?? '').trim().toUpperCase()) ? omitValue(s, d) : s.line))
    .join('\r');
  return { kind: 'result', sampleId, records: [], raw: raw.slice(0, MAX_RAW) };
}

/**
 * An ED OBX as an attachment — its code and name as a result's would be read,
 * its OBX-5 as sent. Null with no code, no data in it, or data past the limit.
 * @param {Segment} segment @param {Hl7Delimiters} d @param {number} codeComponent @param {3 | 4} codeField
 * @returns {Attachment | null}
 */
function attachmentOf(segment, d, codeComponent, codeField) {
  const { code, name } = codeAndName(segment, d, codeComponent, codeField);
  const data = segment.fields[5] ?? '';
  // An ED's data is its fifth component (`^Image^BMP^Base64^<data>`); a value
  // written without the header is the data itself. An empty one carries nothing.
  const parts = data.split(d.component);
  const payload = (parts.length >= 5 ? parts[4] : parts[parts.length - 1]).trim();
  if (!code || !payload || data.length > MAX_ATTACHMENT) return null;
  return { code: code.slice(0, 64), ...(name ? { name: name.slice(0, 120) } : {}), data };
}

/**
 * The code an OBX names, and the name it gives beside it (`6690-2^WBC^LN` →
 * `6690-2`, `WBC`): the code from the component the analyser's settings say,
 * the name from the first OTHER of the first two — the third is usually the
 * coding system (`LN`, `99MRC`).
 * @param {Segment} segment @param {Hl7Delimiters} d @param {number} codeComponent @param {3 | 4} codeField
 */
function codeAndName(segment, d, codeComponent, codeField) {
  const f = segment.fields;
  const id = comps(f[codeField] ?? '', d);
  // Some name the test in OBX-4 instead (Wondfo's Finecare: OBX-3 empty, `PRL`
  // in OBX-4): `codeField` says so, and an empty OBX-3 falls back to OBX-4
  // anyway rather than drop the result.
  const named =
    unescapeHl7(id[codeComponent - 1] || id.find(Boolean) || '', d).trim() ||
    (codeField === 3 ? unescapeHl7(comps(f[4] ?? '', d).find(Boolean) ?? '', d).trim() : '');
  // A run of spaces ends a code: the Finecare names fT4 `fT4  fT4`.
  const code = named.split(/\s{2,}/)[0];
  const name = unescapeHl7(id.slice(0, 2).find((part, index) => index !== codeComponent - 1 && part) ?? '', d).trim();
  return { code, name: name && name !== code ? name : '' };
}

/** @param {Segment} segment @param {Hl7Delimiters} d */
function omitValue(segment, d) {
  const fields = [...segment.fields];
  fields[5] = '<binary omitted>';
  return fields.join(d.field);
}

/**
 * @param {Segment} segment @param {Hl7Delimiters} d @param {number} codeComponent
 * @param {3 | 4} [codeField] the OBX field that names the test (the analyser's `hl7.codeField`)
 * @returns {ResultRecord | null}
 */
function obxRecord(segment, d, codeComponent, codeField = 3) {
  const f = segment.fields;
  const valueType = (f[2] ?? '').trim().toUpperCase();
  if (BINARY_TYPES.has(valueType)) return null;

  // OBX-3: `6690-2^WBC^LN` — the analyser's own code is in one component.
  const { code, name } = codeAndName(segment, d, codeComponent, codeField);
  if (!code) return null;

  // OBX-5: a coded value (`CE`/`CWE`) reads its text, anything else its first part.
  const valueParts = comps((f[5] ?? '').split(d.repeat)[0], d);
  const coded = valueType === 'CE' || valueType === 'CWE';
  const raw = unescapeHl7((coded ? valueParts[1] || valueParts[0] : valueParts.find(Boolean)) ?? '', d);
  if (raw.length > 2000) return null;
  const unit = unescapeHl7(comps(f[6] ?? '', d)[0] ?? '', d).slice(0, 40);
  const { value, arrows, alternatives } = cleanValue(raw, unit);

  /** @type {ResultRecord} */
  const record = { code: code.slice(0, 64), value };
  // The name beside it (`RBC Histogram. Left Line`): how the server tells a
  // histogram's dividing line from a result nobody mapped.
  if (name) record.name = name.slice(0, 120);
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
  const status = (f[11] ?? '').trim().slice(0, 10);
  if (status) record.status = status;
  const completedAt = hl7Date(f[14] ?? '');
  if (completedAt) record.completedAt = completedAt;
  return record;
}

/**
 * A value as some analysers write it, down to the value: the unit written into
 * it as well (`>200.0 ng/mL`, the unit has its own field), a second reading in
 * another unit after it (`22.02 pmol/L  1.70 ng/dl↑` — the first, in the
 * record's own unit, is the one), and an arrow for high or low, which becomes a
 * flag (`H`, `L`). Only a NUMBER loses its unit: `NORMAL` with unit `L` stays.
 *
 * The other readings are kept too, AS WRITTEN (`alternatives`: `1.70` in
 * `ng/dl`): the server takes the one in its parameter's unit as the analyser
 * printed it, rather than converting — the laboratory sees the number on the
 * analyser's screen, never a rounding of it.
 *
 * @param {string} raw @param {string} unit
 * @returns {{ value: string, arrows: string[], alternatives: { value: string, unit: string }[] }}
 */
function cleanValue(raw, unit) {
  const arrows = [...new Set([...raw.matchAll(/[↑↓]/g)].map((m) => (m[0] === '↑' ? 'H' : 'L')))];
  let value = raw.replace(/[↑↓]/g, '').trim();
  /** @type {{ value: string, unit: string }[]} */
  const alternatives = [];
  if (unit) {
    const lead = new RegExp(`^([<>≤≥]?\\s*-?\\d+(?:\\.\\d+)?)\\s*${unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`).exec(value);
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

let controlCounter = 0;
function nextControlId() {
  controlCounter = (controlCounter + 1) % 100000;
  return `${Date.now() % 1e8}${String(controlCounter).padStart(5, '0')}`;
}

/**
 * The MSH of a reply: addressed back to whoever sent `to`, in its version and
 * character set.
 * @param {Hl7Message} to @param {string} type e.g. `ACK^R01`
 */
function replyHeader(to, type) {
  const d = to.delimiters;
  const f = to.msh.fields;
  const fields = Array(20).fill('');
  fields[1] = `${d.component}${d.repeat}${d.escape}${d.sub}`; // MSH-2
  fields[2] = 'SPACE-LAB'; // MSH-3 sending application
  fields[4] = f[3] ?? ''; // MSH-5 receiving application = their sender
  fields[5] = f[4] ?? ''; // MSH-6 receiving facility
  fields[6] = hl7Stamp();
  fields[8] = type; // MSH-9
  fields[9] = nextControlId(); // MSH-10
  fields[10] = (f[11] ?? '').trim() || 'P'; // MSH-11
  fields[11] = (f[12] ?? '').trim() || '2.3.1'; // MSH-12
  if (f[18]) fields[17] = f[18]; // MSH-18 character set, as they declared it
  // fields[0] is MSH itself; joined with the separator, MSH-1 lands in place.
  return ['MSH', ...fields.slice(1)].join(d.field);
}

/**
 * MSA-1 `AA` accepted, `AE` error, `AR` rejected.
 * @param {Hl7Message} to @param {'AA' | 'AE' | 'AR'} [code] @param {string} [text]
 */
function ackFor(to, code = 'AA', text = 'Message accepted') {
  const d = to.delimiters;
  return [
    replyHeader(to, `ACK${d.component}${to.trigger || 'R01'}`),
    ['MSA', code, to.controlId, escapeHl7(text, d), '', '', code === 'AA' ? '0' : '207'].join(d.field),
  ].join('\r');
}

module.exports = {
  parseHl7,
  resultsOf,
  unreadOf,
  ackFor,
  replyHeader,
  escapeHl7,
  unescapeHl7,
  hl7Date,
  hl7Stamp,
  MAX_RAW,
};
