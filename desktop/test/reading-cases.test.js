'use strict';

/**
 * The reading cases the lab app's analyser form ALSO runs
 * (`projects/lab/src/app/modules/instruments/reading/reading-cases.json`):
 * the form previews what the connector will read, with a browser copy of these
 * readers, and this file is what holds the two copies together. A reading rule
 * changed here and not there — or there and not here — fails one of them.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { Hl7Session, VT, FS, CR } = require('../src/connector/protocols/hl7/session');
const { parseTransmission } = require('../src/connector/protocols/astm/records');

const CASES = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', 'projects', 'lab', 'src', 'app', 'modules', 'instruments', 'reading', 'reading-cases.json'), 'utf8'),
);

/** Only what the preview shows: code, value, unit, the other readings, flags. */
const shown = (record) => {
  const out = { code: record.code, value: record.value };
  if (record.unit) out.unit = record.unit;
  if (record.alternatives) out.alternatives = record.alternatives;
  if (record.flags) out.flags = record.flags;
  return out;
};

/** A tube as the preview shows it: its barcode, its records, and which histograms it carried (never their bytes). */
const shownSample = (sample) => ({
  sampleId: sample.sampleId,
  records: sample.records.map(shown),
  ...(sample.attachments?.length
    ? { attachments: sample.attachments.map((a) => ({ code: a.code, ...(a.name ? { name: a.name } : {}) })) }
    : {}),
});

/** Through the HL7 session itself — it decides what goes as unread. */
function readHl7(text, settings) {
  const results = [];
  const session = new Hl7Session(
    { encoding: 'utf8', hl7: { mllp: true, ack: true, ...settings } },
    { write: () => undefined, onResults: (samples) => results.push(...samples), onQuery: async () => [], log: () => undefined },
  );
  session.receive(Buffer.concat([Buffer.from([VT]), Buffer.from(text, 'utf8'), Buffer.from([FS, CR])]));
  return {
    samples: results.filter((s) => s.records.length).map(shownSample),
    unread: results.filter((s) => !s.records.length).length,
  };
}

function readAstm(text, settings) {
  const { samples, unread } = parseTransmission(text, settings);
  return { samples: samples.map((s) => ({ sampleId: s.sampleId, records: s.records.map(shown) })), unread: unread.length };
}

test('there are reading cases to share', () => {
  assert.ok(CASES.length >= 8);
});

for (const c of CASES) {
  test(`reading case: ${c.name}`, () => {
    const read = c.protocol === 'hl7' ? readHl7(c.text, c.settings) : readAstm(c.text, c.settings);
    assert.deepEqual(read, c.expect);
  });
}
