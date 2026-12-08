'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const location = require('../server/data-location');
const { SUGGEST_FREE_BYTES, dataPlaces, parseDrives, suggestedDrive, usable } = require('../src/main/data-drives');
const { install, protectedFolder } = require('../server/install');
const { setup } = require('../server/setup');

// D39: the laboratory's data on another drive than Windows', found again after a reinstall.

/** A throwaway %ProgramData% for the duration of `body`: the module reads it at every call. */
function withProgramData(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-programdata-'));
  const saved = process.env.ProgramData;
  process.env.ProgramData = dir;
  try {
    return body(dir);
  } finally {
    if (saved === undefined) delete process.env.ProgramData;
    else process.env.ProgramData = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const GB = 1024 ** 3;
const drive = (letter, more = {}) => ({ letter, label: '', fileSystem: 'NTFS', freeBytes: 50 * GB, sizeBytes: 200 * GB, system: false, external: false, ...more });

test('with nothing recorded, the data folder is the classic one — every server before D39', () => {
  withProgramData((dir) => {
    assert.equal(location.defaultDataDir(), path.join(dir, 'SpaceLab', 'server'));
    assert.equal(location.classicDataDir(), path.join(dir, 'SpaceLab', 'server'));
  });
});

test('the folder install.js records is the one every script takes after — a relative or broken record is not', () => {
  withProgramData((dir) => {
    location.rememberDataDir('D:\\SpaceLab\\server');
    assert.equal(location.defaultDataDir(), 'D:\\SpaceLab\\server');
    assert.ok(fs.existsSync(location.locationFile()));
    fs.writeFileSync(location.locationFile(), JSON.stringify({ dataDir: 'SpaceLab\\server' }));
    assert.equal(location.defaultDataDir(), path.join(dir, 'SpaceLab', 'server'));
    fs.writeFileSync(location.locationFile(), '{ not json');
    assert.equal(location.defaultDataDir(), path.join(dir, 'SpaceLab', 'server'));
  });
});

test('the folder on a drive: the classic one on Windows\' drive, `<X>:\\SpaceLab\\server` on any other', () => {
  withProgramData((dir) => {
    assert.equal(location.dataDirOnDrive('d', 'C:'), 'D:\\SpaceLab\\server');
    assert.equal(location.dataDirOnDrive('G:\\', 'C:'), 'G:\\SpaceLab\\server');
    assert.equal(location.dataDirOnDrive('C:', 'c:'), path.join(dir, 'SpaceLab', 'server'));
    assert.equal(location.isClassic(path.join(dir, 'SpaceLab', 'server')), true);
    assert.equal(location.isClassic(path.join(dir, 'SpaceLab', 'server', 'restored')), true);
    assert.equal(location.isClassic('D:\\SpaceLab\\server'), false);
    assert.equal(location.isClassic(path.join(dir, 'SpaceLab', 'server.held')), false);
  });
});

test('a folder names the laboratory its server last saw — and a branch copy, or nothing, is not one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-found-'));
  try {
    assert.equal(location.laboratoryIn(dir), null, 'an empty folder');
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ serverRoot: 'C:\\gone\\api' }));
    assert.deepEqual(location.laboratoryIn(dir), { folder: path.resolve(dir), id: null, code: null, lastSeen: null }, 'set up, never run: still a laboratory\'s');
    fs.writeFileSync(
      path.join(dir, 'status.json'),
      JSON.stringify({ at: '2026-12-05T09:00:00.000Z', api: { health: { at: '2026-12-05T08:59:45.000Z', laboratory: { id: '6ae9f3c1281c400c58e9d518', code: 'alazhary' } } } }),
    );
    assert.deepEqual(location.laboratoryIn(dir), { folder: path.resolve(dir), id: '6ae9f3c1281c400c58e9d518', code: 'alazhary', lastSeen: '2026-12-05T08:59:45.000Z' });
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ serverRoot: 'x', copy: { cloud: 'https://lab.example.com/api', tenantId: 'a', code: 'b', name: 'c' } }));
    assert.equal(location.laboratoryIn(dir), null, 'a copy is installed again from the cloud, never continued');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the service is told THIS PC\'s data folder — for its argument and its logs — and the XML stays XML', () => {
  const xml = fs.readFileSync(path.join(__dirname, '..', 'server', 'winsw', 'SpaceLabServer.xml'), 'utf8');
  const written = location.serviceDefinition(xml, 'D:\\SpaceLab\\server');
  assert.match(written, /<arguments>"%BASE%\\current\\server\\main\.js" --data-dir="D:\\SpaceLab\\server"<\/arguments>/);
  assert.match(written, /<logpath>D:\\SpaceLab\\server\\logs\\service<\/logpath>/);
  assert.doesNotMatch(written, /%ProgramData%\\SpaceLab\\server/);
  assert.match(location.serviceDefinition(xml, 'E:\\R&D <lab>'), /--data-dir="E:\\R&amp;D &lt;lab&gt;"/);
});

test('the permissions go on `<X>:\\SpaceLab` when the data is in it — the folder above cannot be renamed away — else on the data folder', () => {
  assert.equal(protectedFolder('D:\\SpaceLab\\server'), 'D:\\SpaceLab');
  assert.equal(protectedFolder('D:\\Lab\\data'), 'D:\\Lab\\data');
  assert.equal(protectedFolder('D:\\Work\\SpaceLab\\server'), 'D:\\Work\\SpaceLab\\server');
});

test('install.js --existing refuses a folder with no laboratory before it installs anything', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'space-root-'));
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'space-empty-'));
  try {
    await assert.rejects(install({ argv: ['--existing', '--bundle=nowhere', `--install-root=${root}`, `--data-dir=${empty}`], log: () => undefined }), /holds no laboratory server to continue with/);
    assert.deepEqual(fs.readdirSync(root), [], 'no version laid down');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(empty, { recursive: true, force: true });
  }
});

test('setup --existing refuses what cannot be continued — and asks for no password or passphrase, because it makes nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-existing-'));
  const args = ['--existing', `--data-dir=${dir}`, '--server-root=C:\\none', '--mongod=C:\\none\\mongod.exe'];
  try {
    await assert.rejects(setup(args, () => undefined), /holds no laboratory server to continue with/);
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ serverRoot: 'x', copy: { cloud: 'https://lab.example.com/api', tenantId: 'a', code: 'branch', name: 'b' } }));
    await assert.rejects(setup(args, () => undefined), /branch copy of branch/);
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify({ serverRoot: 'x' }));
    await assert.rejects(setup(args, () => undefined), /lost its secrets/, 'a folder without its keys cannot open its database: restore a backup instead');
    await assert.rejects(setup([...args, '--copy-of=https://lab.example.com/api'], () => undefined), /--existing continues a laboratory server/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the drives as Windows reports them: one or many, USB disks marked, sorted, nonsense dropped', () => {
  const one = parseDrives(JSON.stringify({ letter: 'c:', label: ' ', fs: 'NTFS', free: 7e9, size: 2.4e11, bus: 'SCSI', media: 'Fixed hard disk media' }), 'C:');
  assert.deepEqual(one, [{ letter: 'C:', label: '', fileSystem: 'NTFS', freeBytes: 7e9, sizeBytes: 2.4e11, system: true, external: false }]);
  const many = parseDrives(
    JSON.stringify([
      { letter: 'G:', label: 'Data', fs: 'NTFS', free: 9.8e10, size: 2.1e11, bus: 'IDE', media: 'Fixed hard disk media' },
      { letter: 'E:', label: 'Backup', fs: 'NTFS', free: 9e11, size: 1e12, bus: 'USB', media: 'External hard disk media' },
      { letter: 'D:', label: 'Stick', fs: 'exFAT', free: 3e10, size: 6.4e10, bus: '', media: 'Removable Media' },
      { letter: '', fs: 'NTFS' },
      { letter: 'C:', fs: 'NTFS', free: -1, size: 'x' },
    ]),
    'C:',
  );
  assert.deepEqual(many.map((d) => d.letter), ['C:', 'D:', 'E:', 'G:']);
  assert.deepEqual(many.map((d) => d.external), [false, true, true, false]);
  assert.equal(many[0].freeBytes, null);
  assert.deepEqual(parseDrives('', 'C:'), []);
});

test('the data goes on a local NTFS disk — never a USB disk or a FAT one — and Windows\' drive is always offered', () => {
  assert.equal(usable(drive('D:')), true);
  assert.equal(usable(drive('E:', { external: true })), false);
  assert.equal(usable(drive('F:', { fileSystem: 'EXFAT' })), false);
  assert.equal(usable(drive('C:', { system: true, fileSystem: 'FAT32' })), true);
  const places = dataPlaces([drive('D:'), drive('E:', { external: true })], { systemDrive: 'C:', find: () => null, free: () => 12 * GB });
  assert.deepEqual(places.map((p) => [p.letter, p.system]), [['C:', true], ['D:', false]], 'Windows\' drive added when the listing missed it');
  assert.equal(places[0].freeBytes, 12 * GB);
  assert.equal(places[1].folder, 'D:\\SpaceLab\\server');
});

test('the drive picked: the one holding a laboratory; else the roomiest other drive with room enough; else Windows\'', () => {
  const found = (lastSeen) => ({ folder: 'x', id: 'i', code: 'c', lastSeen });
  const place = (letter, more = {}) => ({ ...drive(letter), folder: `${letter}\\SpaceLab\\server`, found: null, ...more });
  const windows = place('C:', { system: true, freeBytes: 200 * GB });
  assert.equal(suggestedDrive([windows, place('D:', { freeBytes: 30 * GB }), place('G:', { freeBytes: 98 * GB })]), 'G:');
  assert.equal(suggestedDrive([windows, place('D:', { freeBytes: SUGGEST_FREE_BYTES - 1 })]), 'C:', 'too little room on D: — Windows\' drive, and the screen says why');
  assert.equal(suggestedDrive([windows]), 'C:');
  assert.equal(
    suggestedDrive([windows, place('D:', { freeBytes: 1 * GB, found: found('2026-11-01T00:00:00Z') }), place('G:', { freeBytes: 98 * GB }), place('H:', { found: found('2026-12-05T00:00:00Z') })]),
    'H:',
    'a laboratory beats room — the latest one seen',
  );
  assert.equal(suggestedDrive([]), null);
});
