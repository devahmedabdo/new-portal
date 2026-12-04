'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const printing = require('../src/main/printing');
const schema = require('../src/main/config/schema');
const { ConfigStore } = require('../src/main/config/store');

// Printing straight to a printer chosen on this PC (D31): which printer a job
// goes to, on what paper, and what is kept in the settings.

const installed = [
  { name: 'HP LaserJet M211', displayName: 'HP LaserJet M211', description: 'A4' },
  { name: 'ZDesigner GK420t', displayName: 'Zebra GK420t (labels)', description: '' },
];

test('a job goes to the printer chosen for its kind', () => {
  const printers = { report: 'HP LaserJet M211', labels: 'ZDesigner GK420t' };
  assert.deepEqual(printing.route(printers, 'report', installed), { printer: 'HP LaserJet M211' });
  assert.deepEqual(printing.route(printers, 'labels', installed), { printer: 'ZDesigner GK420t' });
});

test('no printer chosen for a kind: the dialog, as in a browser', () => {
  assert.deepEqual(printing.route(printing.noPrinters(), 'report', installed), { reason: 'ask' });
});

test('a printer chosen that is not installed any more: the dialog, and the page is told which', () => {
  assert.deepEqual(printing.route({ report: 'Old printer', labels: '' }, 'report', installed), { reason: 'missing', printer: 'Old printer' });
});

test('a kind this version does not know is never printed silently', () => {
  assert.deepEqual(printing.route({ report: 'HP LaserJet M211', labels: '' }, 'envelope', installed), { reason: 'unknown-kind' });
  assert.deepEqual(printing.route({ report: 'HP LaserJet M211', labels: '' }, undefined, installed), { reason: 'unknown-kind' });
});

test('the job\'s paper reaches the printer: a named size, or a label in microns', () => {
  assert.equal(printing.pageSize('A4'), 'A4');
  assert.equal(printing.pageSize('letter'), 'Letter');
  assert.deepEqual(printing.pageSize('50mm 25mm'), { width: 50000, height: 25000 });
  assert.deepEqual(printing.pageSize('2in 1in'), { width: 50800, height: 25400 });
  assert.equal(printing.pageSize('auto'), null);
  assert.equal(printing.pageSize(undefined), null);
  // Under Chromium's smallest page: left to the printer's own paper.
  assert.equal(printing.pageSize('0.1mm 0.1mm'), null);
});

test('silent, to the named printer, with backgrounds, in the job\'s orientation', () => {
  assert.deepEqual(printing.printOptions('HP LaserJet M211', { size: 'A4', orientation: 'landscape' }), {
    silent: true,
    deviceName: 'HP LaserJet M211',
    printBackground: true,
    pageSize: 'A4',
    landscape: true,
  });
  assert.deepEqual(printing.printOptions('ZDesigner GK420t', undefined), { silent: true, deviceName: 'ZDesigner GK420t', printBackground: true });
});

test('what a page sends is cleaned: known kinds only, names trimmed, anything else is "ask"', () => {
  assert.deepEqual(printing.cleanPrinters({ report: '  HP LaserJet M211 ', labels: 42, invoice: ' POS-80 ', envelope: 'x' }), { report: 'HP LaserJet M211', labels: '', invoice: 'POS-80' });
  assert.deepEqual(printing.cleanPrinters(null), { report: '', labels: '', invoice: '' });
});

test('the printers a page sees: the spooler\'s name and the name people know, sorted', () => {
  const list = printing.describePrinters([installed[1], installed[0], { name: '' }, null]);
  assert.deepEqual(list.map((p) => p.displayName), ['HP LaserJet M211', 'Zebra GK420t (labels)']);
  assert.equal(list[1].name, 'ZDesigner GK420t');
});

test('a fresh install chooses no printer: every job asks', () => {
  assert.deepEqual(schema.defaults().preferences.printers, { report: '', labels: '', invoice: '' });
});

test('a settings file from before printers reads as "no printer chosen", and is still valid', () => {
  const stored = { schemaVersion: 2, deployment: { profile: 'online', cloudUrl: 'https://lab.example.com' }, connector: { serverUrl: '' }, preferences: { language: 'ar', openAtLogin: false, startHidden: false } };
  const config = schema.fromStored(stored, '');
  assert.deepEqual(config.preferences.printers, { report: '', labels: '', invoice: '' });
  assert.deepEqual(schema.validate(config, { packaged: true }).filter((p) => p.path.startsWith('preferences.')), []);
});

test('printers saved before the invoice kind keep their choice, and the invoice asks', () => {
  const stored = {
    schemaVersion: 2,
    deployment: { profile: 'online', cloudUrl: 'https://lab.example.com' },
    connector: { serverUrl: '' },
    preferences: { language: 'ar', openAtLogin: false, startHidden: false, printers: { report: 'HP LaserJet M211', labels: 'ZDesigner GK420t' } },
  };
  const config = schema.fromStored(stored, '');
  assert.deepEqual(config.preferences.printers, { report: 'HP LaserJet M211', labels: 'ZDesigner GK420t', invoice: '' });
  assert.deepEqual(schema.validate(config, { packaged: true }).filter((p) => p.path.startsWith('preferences.')), []);
  assert.deepEqual(printing.route(config.preferences.printers, 'invoice', installed), { reason: 'ask' });
});

test('a wrong printer value is named, not quietly turned into "ask"', () => {
  const config = schema.defaults();
  config.preferences.printers = { report: 'bad\nname', labels: 7 };
  const paths = schema.validate(config, { packaged: false }).map((p) => p.path);
  assert.ok(paths.includes('preferences.printers.report'));
  assert.ok(paths.includes('preferences.printers.labels'));
});

test('saved printers survive a restart, and the page sees them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-printers-'));
  const vault = { isEncryptionAvailable: () => false };
  const first = new ConfigStore(dir, vault, { packaged: false });
  first.load();
  first.savePreferences({ printers: printing.cleanPrinters({ report: 'HP LaserJet M211', labels: 'ZDesigner GK420t' }) });
  const again = new ConfigStore(dir, vault, { packaged: false });
  again.load();
  assert.deepEqual(again.config.preferences.printers, { report: 'HP LaserJet M211', labels: 'ZDesigner GK420t', invoice: '' });
  assert.deepEqual(again.public().printers, { report: 'HP LaserJet M211', labels: 'ZDesigner GK420t', invoice: '' });
  // The other preferences are untouched by a printers save.
  assert.equal(again.config.preferences.language, 'ar');
});
