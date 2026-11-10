'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { Updater, compareVersions, downloadInstaller, fetchRelease, verifyRelease } = require('../src/main/updates');
const { UPDATE_PUBLIC_KEYS } = require('../server/update-keys');

const PLATFORM = 'https://platform.test/api';

/** A throwaway release key, and another nobody trusts. */
function keyPair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  return { privateKey, spki: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') };
}
const releaseKey = keyPair();
const strangerKey = keyPair();
const KEYS = { 'test-1': releaseKey.spki };

const INSTALLER = crypto.randomBytes(300_000);
const sha256 = (/** @type {Buffer} */ bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** A manifest's text and its signature, as the release tool writes them. */
function published(over = {}, { key = releaseKey.privateKey, bytes = INSTALLER } = {}) {
  const manifest = {
    product: 'space-lab-desktop',
    version: '1.0.1',
    publishedAt: '2026-11-10T10:00:00.000Z',
    kid: 'test-1',
    file: 'Space-Lab-Setup-1.0.1.exe',
    size: bytes.length,
    sha256: sha256(bytes),
    notes: { ar: 'إصلاحات', en: 'Fixes' },
    ...over,
  };
  const text = JSON.stringify(manifest, null, 2) + '\n';
  return { text, signature: crypto.sign(null, Buffer.from(text), key).toString('base64') };
}

/**
 * The platform: `/desktop/latest` answers `latest` (wrapped like the admin API
 * may wrap it), the download serves `bytes` — honouring a Range, or not.
 */
function platform({ latest = published(), bytes = INSTALLER, ranges = true, cutAt = 0, wrap = false } = {}) {
  /** @type {{ url: string, range?: string }[]} */
  const calls = [];
  const fetchImpl = async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
    const range = init.headers?.range;
    calls.push({ url, range });
    if (url === `${PLATFORM}/desktop/latest`) {
      const body = { manifest: latest?.text ?? null, signature: latest?.signature ?? null };
      return new Response(JSON.stringify(wrap ? { success: true, data: body } : body), { status: 200 });
    }
    if (url.startsWith(`${PLATFORM}/desktop/download/`)) {
      let from = 0;
      let status = 200;
      if (range && ranges) {
        from = Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0);
        status = 206;
      }
      const slice = bytes.subarray(from, cutAt ? Math.max(from, cutAt) : bytes.length);
      // A connection that drops at `cutAt`: the body errors after what it sent.
      // (Erroring a stream drops what is still queued, so the bytes go out on one pull and the error on the next.)
      let sent = false;
      const stream = new ReadableStream({
        pull(controller) {
          if (!sent) {
            sent = true;
            controller.enqueue(new Uint8Array(slice));
          } else if (cutAt && from < cutAt) controller.error(new Error('connection reset'));
          else controller.close();
        },
      });
      return new Response(stream, { status });
    }
    return new Response('{}', { status: 404 });
  };
  return { fetchImpl: /** @type {any} */ (fetchImpl), calls };
}

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'space-lab-updates-'));

test('versions are ordered as releases are: numbers as numbers, a pre-release before its release', () => {
  assert.ok(compareVersions('1.0.10', '1.0.9') > 0);
  assert.ok(compareVersions('1.2.0', '1.10.0') < 0);
  assert.equal(compareVersions('1.0.1', '1.0.1'), 0);
  assert.ok(compareVersions('1.0.1-beta.1', '1.0.1') < 0);
  assert.ok(compareVersions('1.0.1', '1.0.1-beta.2') > 0);
  assert.ok(compareVersions('1.0.1-beta.10', '1.0.1-beta.9') > 0);
  assert.ok(compareVersions('1.0.1-beta', '1.0.1-beta.1') < 0);
});

test('a release is believed only signed by a trusted key, exactly as signed', () => {
  const good = published();
  const verified = verifyRelease(good.text, good.signature, KEYS);
  assert.equal(verified.ok, true);
  assert.equal(verified.ok && verified.release.version, '1.0.1');

  assert.deepEqual(verifyRelease(good.text, null, KEYS), { ok: false, reason: 'unsigned' });
  assert.deepEqual(verifyRelease(null, null, KEYS), { ok: false, reason: 'no-release' });
  // One byte changed — the size, a bigger installer of someone else's.
  const edited = good.text.replace(`"size": ${INSTALLER.length}`, `"size": ${INSTALLER.length + 1}`);
  assert.deepEqual(verifyRelease(edited, good.signature, KEYS), { ok: false, reason: 'bad-signature' });
  // Signed, but by a key this app does not know under that name.
  const stranger = published({}, { key: strangerKey.privateKey });
  assert.deepEqual(verifyRelease(stranger.text, stranger.signature, KEYS), { ok: false, reason: 'bad-signature' });
  const unknown = published({ kid: 'nobody' });
  assert.deepEqual(verifyRelease(unknown.text, unknown.signature, KEYS), { ok: false, reason: 'unknown-key', detail: 'nobody' });
  // `kid` naming an inherited property is not a key.
  const proto = published({ kid: 'constructor' });
  assert.equal(verifyRelease(proto.text, proto.signature, KEYS).ok, false);
});

test('a signed server bundle manifest is never a desktop release, nor a path an installer name', () => {
  const server = published({ product: 'space-lab-server' });
  assert.deepEqual(verifyRelease(server.text, server.signature, KEYS), { ok: false, reason: 'wrong-product', detail: 'space-lab-server' });
  for (const file of ['..\\..\\evil.exe', 'a/b.exe', 'setup.ps1', 'setup.exe.lnk', '.exe']) {
    const bad = published({ file });
    assert.deepEqual(verifyRelease(bad.text, bad.signature, KEYS), { ok: false, reason: 'bad-file' }, file);
  }
  const huge = published({ size: 3 * 1024 ** 3 });
  assert.deepEqual(verifyRelease(huge.text, huge.signature, KEYS), { ok: false, reason: 'bad-size' });
});

test('the installed app trusts the release keys that sign server bundles', () => {
  assert.deepEqual(Object.keys(UPDATE_PUBLIC_KEYS).sort(), ['2026-1', '2026-2']);
});

test('the platform’s answer is read wrapped or not, and an unreachable platform says so', async () => {
  assert.equal((await fetchRelease({ fetchImpl: platform({ wrap: true }).fetchImpl, platform: PLATFORM, keys: KEYS })).ok, true);
  assert.equal((await fetchRelease({ fetchImpl: platform().fetchImpl, platform: PLATFORM, keys: KEYS })).ok, true);
  const down = await fetchRelease({ fetchImpl: /** @type {any} */ (async () => { throw new Error('ENOTFOUND'); }), platform: PLATFORM, keys: KEYS });
  assert.deepEqual(down, { ok: false, reason: 'unreachable', detail: 'ENOTFOUND' });
});

test('a download is kept only whole and as signed', async () => {
  const dir = tempDir();
  const release = /** @type {any} */ (verifyRelease(published().text, published().signature, KEYS)).release;
  const got = await downloadInstaller({ fetchImpl: platform().fetchImpl, platform: PLATFORM, release, dir });
  assert.deepEqual(got, { ok: true, file: path.join(dir, release.file) });
  assert.deepEqual(fs.readFileSync(got.ok ? got.file : ''), INSTALLER);

  // Already there and whole: nothing is downloaded again.
  const again = platform();
  assert.equal((await downloadInstaller({ fetchImpl: again.fetchImpl, platform: PLATFORM, release, dir })).ok, true);
  assert.equal(again.calls.length, 0);

  // Bytes that are not the signed ones are refused and not kept.
  const other = tempDir();
  const swapped = Buffer.from(INSTALLER);
  swapped[1000] ^= 0xff;
  assert.deepEqual(await downloadInstaller({ fetchImpl: platform({ bytes: swapped }).fetchImpl, platform: PLATFORM, release, dir: other }), { ok: false, reason: 'mismatch' });
  assert.deepEqual(fs.readdirSync(other), []);

  // More than was signed is refused as it arrives.
  const longer = tempDir();
  const extra = Buffer.concat([INSTALLER, Buffer.from('x')]);
  assert.deepEqual(await downloadInstaller({ fetchImpl: platform({ bytes: extra }).fetchImpl, platform: PLATFORM, release, dir: longer }), { ok: false, reason: 'too-big' });
  assert.deepEqual(fs.readdirSync(longer), []);
});

test('a broken download resumes where it stopped, or starts over when the server cannot resume', async () => {
  const release = /** @type {any} */ (verifyRelease(published().text, published().signature, KEYS)).release;
  for (const ranges of [true, false]) {
    const dir = tempDir();
    const first = await downloadInstaller({ fetchImpl: platform({ cutAt: 120_000 }).fetchImpl, platform: PLATFORM, release, dir });
    assert.equal(first.ok, false);
    assert.equal(fs.statSync(path.join(dir, `${release.file}.part`)).size, 120_000);

    const rest = platform({ ranges });
    const second = await downloadInstaller({ fetchImpl: rest.fetchImpl, platform: PLATFORM, release, dir });
    assert.equal(second.ok, true, `ranges: ${ranges}`);
    assert.equal(rest.calls[0].range, 'bytes=120000-');
    assert.deepEqual(fs.readFileSync(path.join(dir, release.file)), INSTALLER);
    assert.deepEqual(fs.readdirSync(dir), [release.file]);
  }
});

test('the updater: only a newer release is offered, downloaded, and handed over measured', async () => {
  const dir = tempDir();
  const seen = /** @type {string[]} */ ([]);
  const updater = new Updater({ fetchImpl: platform().fetchImpl, platform: PLATFORM, current: '1.0.0', keys: KEYS, dir });
  updater.on('status', (s) => seen.push(s.state));

  assert.equal((await updater.check()).state, 'available');
  assert.equal(updater.status().release?.version, '1.0.1');
  assert.equal(await updater.installerToRun(), null, 'nothing to run before the download');

  const done = await updater.download();
  assert.equal(done.state, 'ready');
  const installer = await updater.installerToRun();
  assert.equal(installer, path.join(dir, 'Space-Lab-Setup-1.0.1.exe'));

  // Changed on disk after it was checked: not run.
  fs.appendFileSync(/** @type {string} */ (installer), 'x');
  assert.equal(await updater.installerToRun(), null);
  assert.equal(updater.status().state, 'error');
  assert.deepEqual(updater.status().error, { during: 'download', reason: 'mismatch' });
  assert.deepEqual(seen.slice(0, 3), ['checking', 'available', 'downloading']);

  // The same version, or an older one replayed: up to date.
  for (const current of ['1.0.1', '1.0.2']) {
    const same = new Updater({ fetchImpl: platform().fetchImpl, platform: PLATFORM, current, keys: KEYS, dir: tempDir() });
    assert.equal((await same.check()).state, 'up-to-date', current);
  }
});

test('the updater: nothing published is up to date; a refused release is an error with its reason', async () => {
  const none = new Updater({ fetchImpl: platform({ latest: /** @type {any} */ (null) }).fetchImpl, platform: PLATFORM, current: '1.0.0', keys: KEYS, dir: tempDir() });
  assert.equal((await none.check()).state, 'up-to-date');

  const forged = published({}, { key: strangerKey.privateKey });
  const refused = new Updater({ fetchImpl: platform({ latest: forged }).fetchImpl, platform: PLATFORM, current: '1.0.0', keys: KEYS, dir: tempDir() });
  const status = await refused.check();
  assert.equal(status.state, 'error');
  assert.deepEqual(status.error, { during: 'check', reason: 'bad-signature' });
  assert.equal(status.release, null);
  assert.equal((await refused.download()).state, 'error', 'nothing to download');
});

test('the updater: older downloads are cleared once a newer release is known', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'Space-Lab-Setup-1.0.0.exe'), 'old');
  fs.writeFileSync(path.join(dir, 'Space-Lab-Setup-0.9.0.exe.part'), 'old');
  const updater = new Updater({ fetchImpl: platform().fetchImpl, platform: PLATFORM, current: '1.0.0', keys: KEYS, dir });
  await updater.check();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(fs.readdirSync(dir), []);
});
