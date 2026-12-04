// @ts-check
'use strict';

/**
 * ASTM E1394 (CLSI LIS2-A2) — the records inside a transmission.
 *
 *   H|\^&|||Sender…                          header: its 2nd–5th characters are the delimiters
 *   P|1||PATIENT-ID                          patient
 *   O|1|SAMPLE-ID||^^^WBC\^^^HGB|R|…         order — one per tube
 *   R|1|^^^WBC^1|7.20|10*3/uL||N||F||||20261012093000      result
 *   C|1|I|comment text|G                     comment on the record before it
 *   Q|1|^SAMPLE-ID||^^^ALL||||||||O          query: "what do I run on this tube?"
 *   L|1|N                                    terminator
 *
 * Fields are numbered from the record type: `O.3` is the third field, and the
 * record type `O` itself is field 1. So in `parts = line.split('|')`,
 * `X.n` is `parts[n - 1]`.
 *
 * One transmission may carry several tubes (several O records); each becomes
 * one message for the server, so each is matched to its own visit.
 */

const MAX_RAW = 64 * 1024;

/**
 * @typedef {{ field: string, repeat: string, component: string, escape: string }} Delimiters
 * @typedef {{ code: string, name?: string, value: string, unit?: string, flags?: string[], status?: string, completedAt?: string, comment?: string, alternatives?: { value: string, unit: string }[] }} ResultRecord
 * @typedef {{ kind: 'result' | 'qc', sampleId: string, records: ResultRecord[], raw: string }} ParsedSample
 * @typedef {{ sampleId: string, specimenField: string, raw: string, cancel: boolean }} ParsedQuery
 * @typedef {{ sampleIdField?: string, codeComponent?: number }} AstmSettings
 */

/** @type {Delimiters} */
const DEFAULT_DELIMITERS = { field: '|', repeat: '\\', component: '^', escape: '&' };

/** @param {string} line */
function delimitersOf(line) {
  if (!/^\d?H/.test(line)) return DEFAULT_DELIMITERS;
  const start = line.indexOf('H') + 1;
  const field = line[start];
  const repeat = line[start + 1];
  const component = line[start + 2];
  const escape = line[start + 3];
  if (!field || !repeat || !component || !escape) return DEFAULT_DELIMITERS;
  return { field, repeat, component, escape };
}

/**
 * `&F&` `&S&` `&R&` `&E&` back to the delimiters they stand for.
 * @param {string} value @param {Delimiters} d
 */
function unescape(value, d) {
  if (!value.includes(d.escape)) return value;
  const e = d.escape;
  return value
    .split(`${e}F${e}`).join(d.field)
    .split(`${e}S${e}`).join(d.component)
    .split(`${e}R${e}`).join(d.repeat)
    .split(`${e}E${e}`).join(e);
}

/** @param {string} value @param {Delimiters} d */
function escape(value, d) {
  const e = d.escape;
  return String(value ?? '')
    .split(e).join(`${e}E${e}`)
    .split(d.field).join(`${e}F${e}`)
    .split(d.component).join(`${e}S${e}`)
    .split(d.repeat).join(`${e}R${e}`)
    .replace(/[\r\n]+/g, ' ');
}

/**
 * The lines of a transmission. A frame number some analysers leave at the
 * front of a record when sending without E1381 (`1H|…`) is dropped.
 * @param {string} text
 */
function linesOf(text) {
  return text
    .split(/\r\n|\r|\n/)
    // eslint-disable-next-line no-control-regex
    .map((line) => line.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/^[0-7](?=[HPOQRCMLS][|\\^&!])/, ''))
    .filter((line) => line.trim().length > 0);
}

/** @param {string} field @param {Delimiters} d */
function components(field, d) {
  return (field ?? '').split(d.component).map((part) => part.trim());
}

/** The first component that says something. @param {string} field @param {Delimiters} d */
function firstValue(field, d) {
  return components(field, d).find((part) => part.length > 0) ?? '';
}

/**
 * `20261012093000` → an ISO instant, read as the analyser's local time.
 * @param {string} value
 */
function astmDate(value) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/.exec((value ?? '').trim());
  if (!m) return undefined;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** @param {Date} date */
function astmStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/**
 * The tube a query asks about. `Q.3` is "starting range": a single id
 * (`^SID`), a patient and a specimen (`PID^SID`), or — on Sysmex — rack,
 * position, sample number and a type letter (`2^1^   1234567890^B`). The
 * sample number is the longest part in all of them.
 * @param {string} field @param {Delimiters} d
 */
function querySampleId(field, d) {
  const parts = components(unescape(field, d), d).filter(Boolean);
  if (!parts.length) return '';
  return parts.reduce((best, part) => (part.length >= best.length ? part : best), '');
}

/**
 * Reads one transmission.
 * @param {string} text
 * @param {AstmSettings} [settings]
 * @returns {{ samples: ParsedSample[], unread: ParsedSample[], queries: ParsedQuery[], delimiters: Delimiters, header: string[] }}
 *   `unread`: samples that carried R records none of which named a test where the settings look
 */
function parseTransmission(text, settings = {}) {
  const lines = linesOf(text);
  const d = delimitersOf(lines.find((line) => /^\d?H/.test(line)) ?? '');
  const sampleField = settings.sampleIdField ?? 'O.3';
  const codeComponent = Math.max(1, Number(settings.codeComponent ?? 4));

  /** @type {ParsedSample[]} */
  const samples = [];
  /** @type {ParsedQuery[]} */
  const queries = [];
  /** @type {string[]} */
  let header = [];
  let headerLine = '';
  /** @type {string[] | null} */
  let patient = null;
  let patientLine = '';
  /** Samples that carried result records none of which could be read — sent as `unread`. */
  /** @type {ParsedSample[]} */
  const unread = [];
  /** @type {{ sample: ParsedSample, lines: string[], hadResult?: boolean } | null} */
  let current = null;
  /** @type {ResultRecord | null} */
  let lastRecord = null;

  const fieldOf = (/** @type {string[] | null} */ parts, /** @type {number} */ n) => (parts ? parts[n - 1] ?? '' : '');
  const sampleIdOf = (/** @type {string[] | null} */ order) => {
    const [record, n] = sampleField.split('.');
    const parts = record === 'P' ? patient : order;
    return unescape(firstValue(fieldOf(parts, Number(n)), d), d);
  };
  const close = () => {
    if (current) {
      const raw = [headerLine, patientLine, ...current.lines, `L${d.field}1${d.field}N`].filter(Boolean).join('\r');
      current.sample.raw = raw.length > MAX_RAW ? raw.slice(0, MAX_RAW) : raw;
      if (current.sample.records.length) samples.push(current.sample);
      else if (current.hadResult) unread.push(current.sample);
    }
    current = null;
    lastRecord = null;
  };

  for (const line of lines) {
    const type = line[0].toUpperCase();
    const parts = line.split(d.field);
    switch (type) {
      case 'H':
        header = parts;
        headerLine = line;
        break;
      case 'P':
        close();
        patient = parts;
        patientLine = line;
        break;
      case 'O': {
        close();
        // O.12 "action code" Q: a quality-control specimen, not a patient's.
        const qc = (fieldOf(parts, 12) ?? '').trim().toUpperCase() === 'Q';
        current = { sample: { kind: qc ? 'qc' : 'result', sampleId: sampleIdOf(parts), records: [], raw: '' }, lines: [line] };
        break;
      }
      case 'R': {
        if (!current) {
          // Results with no order record: the tube is named by the patient record, if at all.
          current = { sample: { kind: 'result', sampleId: sampleIdOf(null), records: [], raw: '' }, lines: [] };
        }
        current.lines.push(line);
        current.hadResult = true;
        const record = resultRecord(parts, d, codeComponent);
        if (record) current.sample.records.push(record);
        lastRecord = record;
        break;
      }
      case 'C': {
        if (current) current.lines.push(line);
        // C.4 is the comment text — attached to the result it follows.
        const comment = unescape(components(fieldOf(parts, 4), d).filter(Boolean).join(' '), d).trim();
        if (lastRecord && comment) {
          lastRecord.comment = [lastRecord.comment, comment].filter(Boolean).join(' ').slice(0, 500);
        }
        break;
      }
      case 'Q': {
        close();
        const specimenField = fieldOf(parts, 3);
        const raw = [headerLine, line].filter(Boolean).join('\r');
        queries.push({
          sampleId: querySampleId(specimenField, d),
          specimenField,
          raw: raw.slice(0, MAX_RAW),
          // Q.13 "A": the analyser cancels its last request — nothing to answer.
          cancel: (fieldOf(parts, 13) ?? '').trim().toUpperCase() === 'A',
        });
        break;
      }
      case 'L':
        close();
        break;
      default:
        // M (manufacturer) and S (scientific) records: kept in the raw text only.
        if (current) current.lines.push(line);
    }
  }
  close();
  return { samples, unread, queries, delimiters: d, header };
}

/**
 * @param {string[]} parts @param {Delimiters} d @param {number} codeComponent
 * @returns {ResultRecord | null}
 */
function resultRecord(parts, d, codeComponent) {
  const field = (/** @type {number} */ n) => parts[n - 1] ?? '';
  // R.3 universal test id: `^^^WBC^1` — the code sits in one component, by analyser.
  const test = components(field(3), d);
  const code = unescape(test[codeComponent - 1] || test.find(Boolean) || '', d).trim();
  if (!code) return null;

  // R.4 the value; a qualitative-and-quantitative pair comes as components.
  const value = unescape(firstValue(field(4), d), d).slice(0, 2000);
  /** @type {ResultRecord} */
  const record = { code: code.slice(0, 64), value };

  const unit = unescape(firstValue(field(5), d), d).slice(0, 40);
  if (unit) record.unit = unit;

  // R.7 abnormal flags, repeated or in components: `H`, `HH`, `W\A`.
  const flags = unescape(field(7), d)
    .split(new RegExp(`[${escapeRegExp(d.repeat + d.component)}]`))
    .map((flag) => flag.trim())
    .filter(Boolean)
    .map((flag) => flag.slice(0, 20))
    .slice(0, 20);
  if (flags.length) record.flags = flags;

  const status = field(9).trim().slice(0, 10);
  if (status) record.status = status;

  const completedAt = astmDate(field(13));
  if (completedAt) record.completedAt = completedAt;
  return record;
}

/** @param {string} value */
function escapeRegExp(value) {
  return value.replace(/[\\^$.*+?()[\]{}|-]/g, '\\$&');
}

// ── building the answer to a query ───────────────────────────────────────────

/**
 * @typedef {{ sampleId: string, codes: string[], priority?: string,
 *   patient?: { code?: string, name?: string, gender?: string, dateOfBirth?: string } | null }} SampleOrder
 */

/**
 * The records answering one query transmission: an order per tube that has
 * something to run, or — when none has — a bare "no information" so the
 * analyser moves on rather than waiting.
 *
 * @param {ParsedQuery[]} queries what was asked, in order
 * @param {SampleOrder[]} orders the server's answer, by sample id
 * @param {{ codeComponent?: number, sender?: string, delimiters?: Delimiters, now?: Date }} [options]
 * @returns {string[]} records, without their CR
 */
function queryAnswer(queries, orders, options = {}) {
  const d = options.delimiters ?? DEFAULT_DELIMITERS;
  const codeComponent = Math.max(1, Number(options.codeComponent ?? 4));
  const stamp = astmStamp(options.now);
  const f = d.field;
  const header = ['H', `${d.repeat}${d.component}${d.escape}`, '', '', options.sender ?? 'SPACE-LAB', '', '', '', '', '', '', 'P', '1394-97', stamp].join(f);

  const answered = queries
    .filter((query) => !query.cancel)
    .map((query) => ({ query, order: orders.find((o) => o.sampleId === query.sampleId) }))
    .filter((pair) => pair.order && pair.order.codes.length);
  if (!answered.length) return [header, ['L', '1', 'I'].join(f)];

  /** @type {string[]} */
  const records = [header];
  answered.forEach(({ query, order }, index) => {
    if (!order) return;
    const patient = order.patient ?? {};
    records.push(
      [
        'P',
        String(index + 1),
        escape(patient.code ?? '', d),
        '',
        '',
        escape(patient.name ?? '', d),
        '',
        patient.dateOfBirth ? astmStamp(new Date(patient.dateOfBirth)).slice(0, 8) : '',
        sexOf(patient.gender),
      ].join(f),
    );
    // O.3 echoes the specimen the analyser named — its rack and position
    // included, which is how a Sysmex finds its own tube in the answer.
    const specimen = query.specimenField && query.specimenField.includes(d.component) ? query.specimenField : escape(order.sampleId, d);
    const tests = order.codes
      .map((code) => {
        const parts = Array(codeComponent).fill('');
        parts[codeComponent - 1] = escape(code, d);
        return parts.join(d.component);
      })
      .join(d.repeat);
    const fields = Array(26).fill('');
    fields[0] = 'O';
    fields[1] = '1';
    fields[2] = specimen; // O.3
    fields[4] = tests; // O.5
    fields[5] = order.priority === 'urgent' || order.priority === 'critical' ? 'S' : 'R'; // O.6
    fields[6] = stamp; // O.7 requested
    fields[11] = 'N'; // O.12 action: new order
    fields[25] = 'Q'; // O.26 report type: response to a query
    records.push(fields.join(f));
  });
  records.push(['L', '1', 'F'].join(f));
  return records;
}

/** @param {string | undefined} gender */
function sexOf(gender) {
  if (gender === 'male') return 'M';
  if (gender === 'female') return 'F';
  return 'U';
}

module.exports = {
  parseTransmission,
  queryAnswer,
  querySampleId,
  delimitersOf,
  astmDate,
  astmStamp,
  escape,
  unescape,
  DEFAULT_DELIMITERS,
  MAX_RAW,
};
