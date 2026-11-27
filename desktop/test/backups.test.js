'use strict';

/**
 * Backups on the laboratory's schedule and in its other places (D34): when one
 * is due — including the one a PC switched off at night used to miss for
 * ever — a USB stick found again under another letter, Google Drive spoken to
 * as Google speaks (a local server stands in for it), and the settings as
 * admin.js writes them.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { backupDue, nextRun, previousRun, scheduleProblems, RETRY_AFTER_MS } = require('../server/backup-schedule');
const { backupsIn, copyInto, destinationProblems, locateFolder, prepareFolder, pruneFolder } = require('../server/backup-targets');
const { DriveError, downloadBackup, syncDrive, accessToken } = require('../server/gdrive');
const { DEFAULTS, apiEntry, loadServerConfig, paths, validateServerConfig, writeServerConfig } = require('../server/config');
const { admin } = require('../server/admin');

const at = (/** @type {number[]} */ ...parts) => new Date(parts[0], parts[1] - 1, parts[2], parts[3] ?? 0, parts[4] ?? 0);
const daily = { enabled: true, every: /** @type {const} */ ('daily'), time: '02:30', weekday: 5 };

test('the next and the last scheduled time: daily, every 6 or 12 hours, weekly', () => {
  const now = at(2026, 11, 26, 9, 0); // a Thursday
  assert.deepEqual(nextRun(daily, now), at(2026, 11, 27, 2, 30));
  assert.deepEqual(previousRun(daily, now), at(2026, 11, 26, 2, 30));
  assert.deepEqual(nextRun({ ...daily, every: '6h' }, now), at(2026, 11, 26, 14, 30), '02:30, 08:30, 14:30, 20:30');
  assert.deepEqual(previousRun({ ...daily, every: '6h' }, now), at(2026, 11, 26, 8, 30));
  assert.deepEqual(nextRun({ ...daily, every: '12h', time: '21:00' }, now), at(2026, 11, 26, 21, 0), '09:00 and 21:00 — 09:00 is now, so not next');
  assert.deepEqual(previousRun({ ...daily, every: '12h', time: '21:00' }, now), at(2026, 11, 26, 9, 0), 'exactly now counts as passed');
  assert.deepEqual(nextRun({ ...daily, every: 'weekly', weekday: 5 }, now), at(2026, 11, 27, 2, 30), 'Friday');
  assert.deepEqual(previousRun({ ...daily, every: 'weekly', weekday: 5 }, now), at(2026, 11, 20, 2, 30));
  assert.deepEqual(nextRun({ ...daily, every: 'weekly', weekday: 4, time: '20:00' }, now), at(2026, 11, 26, 20, 0), 'later today when today is the day');
});

test('a PC switched off at night is backed up when it is next on — the 02:30 it slept through is made up for', () => {
  const lastGood = at(2026, 11, 25, 9, 5); // yesterday's, made at 09:05
  // 09:00 today: 02:30 passed since yesterday's backup → due.
  assert.equal(backupDue({ schedule: daily, lastGood, lastFailed: null, now: at(2026, 11, 26, 9, 0) }), 'scheduled');
  // Made at 09:02: nothing more until tomorrow's 02:30 — or the morning after, if the PC sleeps through it again.
  assert.equal(backupDue({ schedule: daily, lastGood: at(2026, 11, 26, 9, 2), lastFailed: null, now: at(2026, 11, 26, 18, 0) }), null);
  assert.equal(backupDue({ schedule: daily, lastGood: at(2026, 11, 26, 9, 2), lastFailed: null, now: at(2026, 11, 27, 8, 0) }), 'scheduled');
  // None ever: the first one now.
  assert.equal(backupDue({ schedule: daily, lastGood: null, lastFailed: null, now: at(2026, 11, 26, 9, 0) }), 'first');
  // Switched off: none.
  assert.equal(backupDue({ schedule: { ...daily, enabled: false }, lastGood: null, lastFailed: null, now: at(2026, 11, 26, 9, 0) }), null);
});

test('a failed backup is tried again after half an hour, not every minute', () => {
  const now = at(2026, 11, 26, 9, 0);
  const lastGood = at(2026, 11, 25, 2, 30);
  assert.equal(backupDue({ schedule: daily, lastGood, lastFailed: new Date(now.getTime() - 60_000), now }), null);
  assert.equal(backupDue({ schedule: daily, lastGood, lastFailed: new Date(now.getTime() - RETRY_AFTER_MS - 1), now }), 'scheduled');
  // A failure older than the last good backup is history.
  assert.equal(backupDue({ schedule: daily, lastGood: at(2026, 11, 26, 2, 31), lastFailed: at(2026, 11, 26, 2, 30), now }), null);
});

test('the schedule and the destinations are checked; server.json from before D34 still loads and validates', () => {
  assert.deepEqual(scheduleProblems(DEFAULTS.backup), []);
  const bad = scheduleProblems({ enabled: 'yes', every: 'hourly', time: '24:00', weekday: 7, keep: 0 }).join(' | ');
  for (const field of ['enabled', 'every', 'time', 'weekday', 'keep']) assert.match(bad, new RegExp(`backup\\.${field}`));

  const data = 'C:\\ProgramData\\SpaceLab\\server';
  assert.deepEqual(destinationProblems([{ id: 'usb', kind: 'folder', path: 'E:\\Space Lab backups', keep: 7 }, { id: 'gdrive', kind: 'gdrive', account: 'lab@example.com', keep: 14 }], { dataDir: data }), []);
  const problems = destinationProblems(
    [
      { id: 'a', kind: 'folder', path: '\\\\nas\\share', keep: 7 },
      { id: 'a', kind: 'folder', path: `${data}\\copies`, keep: 7 },
      { id: 'BAD', kind: 'ftp', keep: 0 },
    ],
    { dataDir: data },
  ).join(' | ');
  for (const expected of ["this PC's drives", 'used twice', 'inside the server', 'lowercase', 'keep', 'kind']) assert.match(problems, new RegExp(expected));

  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-backups-'));
  try {
    fs.mkdirSync(base, { recursive: true });
    // A server.json written before D34: no every, weekday or destinations.
    fs.writeFileSync(path.join(base, 'server.json'), JSON.stringify({ schemaVersion: 1, backup: { enabled: true, time: '03:00', keep: 10 } }));
    const loaded = loadServerConfig(base);
    assert.deepEqual(loaded.backup, { enabled: true, every: 'daily', time: '03:00', weekday: 5, keep: 10, destinations: [] });
    const valid = { ...loaded, serverRoot: 'C:/srv', node: 'C:/node.exe', mongod: { ...loaded.mongod, binary: 'C:/mongod.exe' } };
    assert.deepEqual(validateServerConfig(valid, { exists: () => true }), []);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a folder destination: copied through a .partial name, pruned to its own keep, and found again under another drive letter', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-targets-'));
  try {
    const local = path.join(base, 'backups');
    fs.mkdirSync(local);
    for (const day of ['20', '21', '22', '23']) fs.writeFileSync(path.join(local, `space-lab-2026-11-${day}T02-30-00-000Z.slbackup`), `backup ${day}`);
    fs.writeFileSync(path.join(local, 'notes.txt'), 'not a backup');
    assert.deepEqual(backupsIn(local).map((b) => b.name.slice(10, 20)), ['2026-11-23', '2026-11-22', '2026-11-21', '2026-11-20'], 'newest first, nothing else');

    const stick = path.join(base, 'E', 'Space Lab backups');
    assert.equal(prepareFolder(stick, 'usb', { grant: false }).granted, 'skipped');
    for (const backup of backupsIn(local).reverse()) await copyInto(stick, backup.file);
    fs.writeFileSync(path.join(stick, 'mine.docx'), 'someone else’s');
    assert.deepEqual(pruneFolder(stick, 2), ['space-lab-2026-11-21T02-30-00-000Z.slbackup', 'space-lab-2026-11-20T02-30-00-000Z.slbackup']);
    assert.deepEqual(fs.readdirSync(stick).sort(), ['.space-lab-backups.json', 'mine.docx', 'space-lab-2026-11-22T02-30-00-000Z.slbackup', 'space-lab-2026-11-23T02-30-00-000Z.slbackup']);
    assert.ok(!fs.readdirSync(stick).some((n) => n.endsWith('.partial')));

    // Where it was: found there. Under another letter: found there, by its marker — and never a folder marked for another destination.
    const destination = { id: 'usb', kind: /** @type {const} */ ('folder'), path: stick, keep: 2 };
    assert.equal(locateFolder(destination, { roots: () => [] }), stick);
    if (process.platform === 'win32') {
      const moved = { ...destination, path: 'Q:\\Space Lab backups' };
      const root = path.join(base, 'E');
      assert.equal(locateFolder(moved, { roots: () => [`${root}\\`] }), path.win32.join(`${root}\\`, 'Space Lab backups'));
      assert.equal(locateFolder({ ...moved, id: 'other' }, { roots: () => [`${root}\\`] }), null);
    }
    assert.equal(locateFolder({ ...destination, path: path.join(base, 'nowhere') }, { roots: () => [] }), null, 'not connected');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/**
 * Google's token endpoint and Drive API v3, as far as gdrive.js uses them:
 * refresh tokens, a folder, a resumable upload, listing, deleting, downloading.
 */
function fakeGoogle() {
  /** @type {Map<string, { id: string, name: string, parents: string[], mimeType: string, body: Buffer, createdTime: string, trashed?: boolean }>} */
  const files = new Map();
  let next = 1;
  const calls = [];
  const state = { refreshToken: 'refresh-1', quotaFull: false };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const send = (status, value, headers = {}) => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(typeof value === 'string' ? value : JSON.stringify(value));
      };
      calls.push(`${req.method} ${url.pathname}`);
      if (url.pathname === '/token') {
        const form = new URLSearchParams(body.toString());
        if (form.get('refresh_token') !== state.refreshToken) return send(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
        return send(200, { access_token: 'access-1', expires_in: 3599 });
      }
      if (req.headers.authorization !== 'Bearer access-1' && !url.pathname.startsWith('/session/')) return send(401, { error: { message: 'Invalid Credentials' } });
      const fileMatch = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
      if (req.method === 'GET' && url.pathname === '/drive/v3/files') {
        const q = url.searchParams.get('q') ?? '';
        const parent = /'([^']+)' in parents/.exec(q)?.[1];
        const name = /name = '([^']+)'/.exec(q)?.[1];
        const found = [...files.values()].filter((f) => !f.trashed && (!parent || f.parents.includes(parent)) && (!name || f.name === name));
        found.sort((a, b) => b.name.localeCompare(a.name));
        return send(200, { files: found.map((f) => ({ id: f.id, name: f.name, size: String(f.body.length), createdTime: f.createdTime })) });
      }
      if (req.method === 'POST' && url.pathname === '/drive/v3/files') {
        const meta = JSON.parse(body.toString());
        const id = `folder${String(next++).padStart(8, '0')}`;
        files.set(id, { id, name: meta.name, parents: [], mimeType: meta.mimeType, body: Buffer.alloc(0), createdTime: new Date().toISOString() });
        return send(200, { id });
      }
      if (fileMatch && req.method === 'GET' && url.searchParams.get('alt') === 'media') {
        const f = files.get(decodeURIComponent(fileMatch[1]));
        if (!f) return send(404, { error: { message: 'File not found' } });
        res.writeHead(200, { 'content-type': 'application/octet-stream' });
        return res.end(f.body);
      }
      if (fileMatch && req.method === 'GET') {
        const f = files.get(decodeURIComponent(fileMatch[1]));
        return f ? send(200, { id: f.id, trashed: !!f.trashed }) : send(404, { error: { message: 'File not found' } });
      }
      if (fileMatch && req.method === 'DELETE') {
        files.delete(decodeURIComponent(fileMatch[1]));
        res.writeHead(204);
        return res.end();
      }
      if (req.method === 'POST' && url.pathname === '/upload/drive/v3/files') {
        if (state.quotaFull) return send(403, { error: { errors: [{ reason: 'storageQuotaExceeded' }], message: 'The user’s Drive storage quota has been exceeded.' } });
        const meta = JSON.parse(body.toString());
        const session = `s${next++}`;
        files.set(`pending-${session}`, { id: '', name: meta.name, parents: meta.parents, mimeType: 'application/octet-stream', body: Buffer.alloc(0), createdTime: '' });
        return send(200, {}, { location: `http://127.0.0.1:${server.address().port}/session/${session}` });
      }
      const session = /^\/session\/(s\d+)$/.exec(url.pathname)?.[1];
      if (req.method === 'PUT' && session) {
        const pending = files.get(`pending-${session}`);
        files.delete(`pending-${session}`);
        const id = `file${String(next++).padStart(8, '0')}`;
        const createdTime = new Date().toISOString();
        files.set(id, { ...pending, id, body, createdTime });
        return send(200, { id, name: pending.name, size: String(body.length), createdTime });
      }
      send(404, { error: { message: `no route ${req.method} ${url.pathname}` } });
    });
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      resolve({ server, files, calls, state, endpoints: { token: `${base}/token`, api: `${base}/drive/v3`, upload: `${base}/upload/drive/v3` } });
    }),
  );
}

test('Google Drive: the newest backup uploaded once into the app’s own folder, the oldest beyond keep removed, a copy downloaded intact', async () => {
  const google = await fakeGoogle();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-drive-'));
  try {
    const link = { clientId: 'client', clientSecret: 'secret', refreshToken: 'refresh-1', account: 'lab@example.com' };
    const local = path.join(base, 'backups');
    fs.mkdirSync(local);
    let folderId = null;
    for (const day of ['21', '22', '23']) {
      const file = path.join(local, `space-lab-2026-11-${day}T02-30-00-000Z.slbackup`);
      fs.writeFileSync(file, `encrypted backup of the ${day}th — ${'x'.repeat(1000)}`);
      const round = await syncDrive({ link, folderId, newest: { name: path.basename(file), file }, keep: 2, endpoints: google.endpoints });
      folderId = round.folderId;
      assert.equal(round.uploaded?.name, path.basename(file));
    }
    // Again with nothing new: nothing uploaded, the same folder.
    const again = await syncDrive({ link, folderId, newest: { name: 'space-lab-2026-11-23T02-30-00-000Z.slbackup', file: path.join(local, 'space-lab-2026-11-23T02-30-00-000Z.slbackup') }, keep: 2, endpoints: google.endpoints });
    assert.equal(again.uploaded, null);
    assert.equal(again.folderId, folderId);
    assert.deepEqual(again.backups.map((b) => b.name.slice(10, 20)), ['2026-11-23', '2026-11-22']);
    assert.equal([...google.files.values()].filter((f) => f.mimeType === 'application/vnd.google-apps.folder').length, 1, 'one folder, made once');

    const copy = path.join(base, 'restored.slbackup');
    await downloadBackup('access-1', again.backups[0].id, copy, google.endpoints);
    assert.equal(fs.readFileSync(copy, 'utf8'), fs.readFileSync(path.join(local, 'space-lab-2026-11-23T02-30-00-000Z.slbackup'), 'utf8'));

    // A full Drive and a withdrawn access are named for what they are.
    google.state.quotaFull = true;
    fs.writeFileSync(path.join(local, 'space-lab-2026-11-24T02-30-00-000Z.slbackup'), 'more');
    await assert.rejects(
      syncDrive({ link, folderId, newest: { name: 'space-lab-2026-11-24T02-30-00-000Z.slbackup', file: path.join(local, 'space-lab-2026-11-24T02-30-00-000Z.slbackup') }, keep: 2, endpoints: google.endpoints }),
      (error) => error instanceof DriveError && error.reason === 'full',
    );
    google.state.refreshToken = 'refresh-2';
    await assert.rejects(accessToken(link, google.endpoints), (error) => error instanceof DriveError && error.reason === 'relink');
    await assert.rejects(accessToken(link, { ...google.endpoints, token: 'http://127.0.0.1:1/token' }), (error) => error instanceof DriveError && error.reason === 'unreachable');
  } finally {
    google.server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

/** A server as install.js lays it, for admin.js. */
function installed() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-backup-admin-'));
  const current = path.join(base, 'root', 'current');
  const dataDir = path.join(base, 'data');
  const touch = (file) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
  };
  touch(apiEntry(path.join(current, 'api')));
  touch(path.join(current, 'node', 'node.exe'));
  touch(path.join(current, 'mongodb', 'bin', 'mongod.exe'));
  fs.mkdirSync(paths(dataDir).secrets, { recursive: true });
  writeServerConfig(dataDir, {
    ...DEFAULTS,
    serverRoot: path.join(current, 'api'),
    node: path.join(current, 'node', 'node.exe'),
    programDir: path.join(current, 'server'),
    mongod: { ...DEFAULTS.mongod, binary: path.join(current, 'mongodb', 'bin', 'mongod.exe') },
  });
  return { base, dataDir };
}

test('admin.js: the settings saved from This PC — checked, the folder made a destination, a backup asked for; a Drive linked and unlinked', async () => {
  const { base, dataDir } = installed();
  const where = paths(dataDir);
  const hand = (/** @type {object} */ value) => {
    const file = path.join(base, `in-${Math.random()}.json`);
    fs.writeFileSync(file, JSON.stringify(value));
    return file;
  };
  try {
    const stick = path.join(base, 'E', 'Space Lab backups');
    const settings = hand({ enabled: true, every: '12h', time: '08:00', weekday: 5, keep: 10, destinations: [{ id: 'usb', kind: 'folder', path: stick, keep: 5 }] });
    if (process.platform === 'win32') {
      const saved = await admin(['backup-settings', `--data-dir=${dataDir}`, `--settings=${settings}`, '--now', '--no-acl']);
      assert.deepEqual(saved.backup, { enabled: true, every: '12h', time: '08:00', weekday: 5, keep: 10, destinations: [{ id: 'usb', kind: 'folder', path: stick, keep: 5 }] });
      assert.equal(saved.requested, true);
      assert.ok(!fs.existsSync(settings), 'the file handed over is gone');
      assert.ok(fs.existsSync(where.backupRequest), 'a backup asked for');
      assert.ok(fs.existsSync(path.join(stick, '.space-lab-backups.json')), 'the folder marked');
      assert.deepEqual(loadServerConfig(dataDir).backup, saved.backup);
    }

    // Refused with the reasons, nothing written: a bad time, and a Drive that is not linked.
    const before = fs.readFileSync(where.config, 'utf8');
    await assert.rejects(admin(['backup-settings', `--data-dir=${dataDir}`, `--settings=${hand({ time: '25:00', destinations: [{ kind: 'gdrive' }] })}`]), /backup\.time.*Google Drive is not linked|Google Drive is not linked.*backup\.time/s);
    assert.equal(fs.readFileSync(where.config, 'utf8'), before);

    // Linked: the token in the secrets folder, Google Drive a destination, and a first copy asked for at once.
    fs.rmSync(where.backupRequest, { force: true });
    const linkFile = hand({ clientId: 'c', clientSecret: 's', refreshToken: 'r', account: 'lab@example.com' });
    const linked = await admin(['backup-drive-link', `--data-dir=${dataDir}`, `--link=${linkFile}`]);
    assert.equal(linked.account, 'lab@example.com');
    assert.ok(!fs.existsSync(linkFile));
    assert.equal(JSON.parse(fs.readFileSync(where.backupDrive, 'utf8')).refreshToken, 'r');
    assert.deepEqual(loadServerConfig(dataDir).backup.destinations.at(-1), { id: 'gdrive', kind: 'gdrive', account: 'lab@example.com', keep: 14 });
    assert.ok(fs.existsSync(where.backupRequest));
    assert.ok(!JSON.stringify(linked).includes('"r"'), 'the token is not in the answer');

    // Saved again from the page: the Drive keeps its account, whatever the page sent.
    const kept = await admin(['backup-settings', `--data-dir=${dataDir}`, `--settings=${hand({ destinations: [{ id: 'gdrive', kind: 'gdrive', account: 'someone@else', keep: 30 }] })}`, '--no-acl']);
    assert.deepEqual(kept.backup.destinations, [{ id: 'gdrive', kind: 'gdrive', account: 'lab@example.com', keep: 30 }]);

    const unlinked = await admin(['backup-drive-unlink', `--data-dir=${dataDir}`]);
    assert.equal(unlinked.unlinked, true);
    assert.ok(!fs.existsSync(where.backupDrive));
    assert.deepEqual(loadServerConfig(dataDir).backup.destinations, []);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('the supervisor: the backup a sleeping PC missed is made at its first look, "back up now" is taken once, and the copy lands in the folder', async () => {
  const { Supervisor } = require('../server/supervisor');
  const { base, dataDir } = installed();
  try {
    const stick = path.join(base, 'E', 'Space Lab backups');
    prepareFolder(stick, 'usb', { grant: false });
    writeServerConfig(dataDir, { ...loadServerConfig(dataDir), backup: { ...DEFAULTS.backup, destinations: [{ id: 'usb', kind: 'folder', path: stick, keep: 3 }] } });
    let now = at(2026, 11, 26, 9, 0);
    const supervisor = new Supervisor({ dataDir, config: loadServerConfig(dataDir), driver: {}, now: () => now, verify: null });
    const where = paths(dataDir);
    let made = 0;
    const makeAt = (/** @type {Date} */ when) => {
      const file = path.join(where.backups, `space-lab-${when.toISOString().replace(/[:.]/g, '-')}.slbackup`);
      fs.mkdirSync(where.backups, { recursive: true });
      fs.writeFileSync(file, `backup at ${when.toISOString()}`);
      fs.utimesSync(file, when, when);
      return file;
    };
    supervisor.makeBackup = async () => {
      made++;
      supervisor.lastBackup = { at: now.toISOString(), ok: true, file: makeAt(now) };
    };
    const settled = async () => {
      while (supervisor.copying) await new Promise((resolve) => setTimeout(resolve, 10));
    };

    // Yesterday's backup at 09:05; the PC was off at 02:30 today.
    makeAt(at(2026, 11, 25, 9, 5));
    await supervisor.backupTick();
    await settled();
    assert.equal(made, 1, 'made up for');
    const status = supervisor.backupStatus();
    assert.equal(status.destinations[0].last.ok, true);
    assert.equal(status.destinations[0].last.file, path.basename(supervisor.lastBackup.file));
    assert.ok(fs.existsSync(path.join(stick, path.basename(supervisor.lastBackup.file))), 'copied to the stick');
    assert.equal(status.next, at(2026, 11, 27, 2, 30).toISOString());

    // A minute later: nothing due.
    now = at(2026, 11, 26, 9, 1);
    await supervisor.backupTick();
    assert.equal(made, 1);

    // Asked for from This PC: made, and the request gone.
    fs.writeFileSync(where.backupRequest, 'now');
    now = at(2026, 11, 26, 9, 2);
    await supervisor.backupTick();
    await settled();
    assert.equal(made, 2);
    assert.ok(!fs.existsSync(where.backupRequest));

    // The stick pulled out: the next backup is not lost there — it says not connected, and copies when the stick is back.
    const away = `${stick}-away`;
    fs.renameSync(stick, away);
    now = at(2026, 11, 27, 2, 30);
    await supervisor.backupTick();
    await settled();
    assert.equal(made, 3);
    assert.equal(supervisor.backupStatus().destinations[0].last.reason, 'not-connected');
    fs.renameSync(away, stick);
    now = at(2026, 11, 27, 2, 31);
    await supervisor.backupTick();
    await settled();
    assert.equal(supervisor.backupStatus().destinations[0].last.ok, true);
    assert.ok(fs.existsSync(path.join(stick, path.basename(supervisor.lastBackup.file))));

    // New settings in server.json are taken without a restart.
    writeServerConfig(dataDir, { ...loadServerConfig(dataDir), backup: { ...loadServerConfig(dataDir).backup, every: '6h' } });
    fs.utimesSync(where.config, new Date(), new Date(Date.now() + 5000));
    supervisor.reloadBackupSettings();
    assert.equal(supervisor.backupStatus().every, '6h');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
