// @ts-check
'use strict';

const { escapeHl7, hl7Stamp, replyHeader } = require('./message');

/**
 * The host query HL7 analysers in this market actually send: Mindray's
 * BS-series chemistry (BS-200, BS-240, BS-380, BS-480…), and the many
 * analysers built on its interface.
 *
 *   analyser:  QRY^Q02  — QRD-8 is the tube's barcode
 *   LIS:       QCK^Q02  — QAK-2 `OK` (orders follow) or `NF` (nothing found)
 *   LIS:       DSR^Q03  — the order: DSP-1…28 patient and sample, DSP-29… one test each
 *
 * The DSP numbering is the interface manual's, and the tests are the
 * analyser's own channel numbers or names — the codes of its code table. A
 * different analyser's HL7 query is acknowledged and answered "not found", so
 * it moves on rather than waiting.
 */

/**
 * @typedef {import('./message').Hl7Message} Hl7Message
 * @typedef {import('../astm/records').SampleOrder} SampleOrder
 */

/** @param {Hl7Message} message */
function isMindrayQuery(message) {
  return message.type === 'QRY' && message.trigger === 'Q02' && message.segments.some((s) => s.name === 'QRD');
}

/** The barcode a QRY^Q02 asks about: QRD-8. @param {Hl7Message} message */
function queriedSample(message) {
  const qrd = message.segments.find((s) => s.name === 'QRD');
  return (qrd?.fields[8] ?? '').split(message.delimiters.component)[0].trim();
}

/**
 * The two replies to one query, in order.
 * @param {Hl7Message} query
 * @param {SampleOrder | null} order
 * @returns {string[]} messages, without MLLP framing
 */
function mindrayAnswer(query, order) {
  const d = query.delimiters;
  const f = d.field;
  const found = !!order && order.codes.length > 0;
  const msa = ['MSA', 'AA', query.controlId, 'Message accepted', '', '', '0'].join(f);
  const err = ['ERR', '0'].join(f);
  const qak = ['QAK', 'SR', found ? 'OK' : 'NF'].join(f);

  const qck = [replyHeader(query, `QCK${d.component}Q02`), msa, err, qak].join('\r');
  if (!found || !order) return [qck];

  const qrd = query.segments.find((s) => s.name === 'QRD')?.line ?? '';
  const qrf = query.segments.find((s) => s.name === 'QRF')?.line ?? '';
  const patient = order.patient ?? {};
  const birth = patient.dateOfBirth ? hl7Stamp(new Date(patient.dateOfBirth)) : '';
  const sex = patient.gender === 'male' ? 'M' : patient.gender === 'female' ? 'F' : 'O';
  const stat = order.priority === 'urgent' || order.priority === 'critical' ? 'Y' : 'N';

  /** @type {string[]} the value of each DSP, from DSP-1 */
  const values = Array(28).fill('');
  values[0] = escapeHl7(patient.code ?? '', d); // 1 admission / patient number
  values[2] = escapeHl7(patient.name ?? '', d); // 3 name
  values[3] = birth; // 4 date of birth
  values[4] = sex; // 5 sex
  values[20] = escapeHl7(order.sampleId, d); // 21 barcode
  values[22] = hl7Stamp(); // 23 sample time
  values[23] = stat; // 24 STAT
  values[25] = 'serum'; // 26 sample type
  for (const code of order.codes) values.push(`${escapeHl7(code, d)}${d.component}${d.component}${d.component}`);

  const dsr = [
    replyHeader(query, `DSR${d.component}Q03`),
    msa,
    err,
    qak,
    qrd,
    qrf,
    ...values.map((value, index) => ['DSP', String(index + 1), '', value, '', '', ''].join(f)),
    ['DSC', '', ''].join(f),
  ]
    .filter(Boolean)
    .join('\r');
  return [qck, dsr];
}

module.exports = { isMindrayQuery, queriedSample, mindrayAnswer };
