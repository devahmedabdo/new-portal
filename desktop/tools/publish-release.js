#!/usr/bin/env node
// @ts-check
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');

const { trustedKeys, verifyBundle } = require('../server/bundle');
const { findBundle, isLightBundle } = require('../src/main/server-install');
const { PRODUCT, verifyRelease, fetchRelease } = require('../src/main/updates');
const { PLATFORM_API } = require('../src/main/activation');

/**
 * Publishes a release of the desktop app: signs what it is, and puts it on
 * the platform, where every installed app finds it (D27).
 *
 *   node tools/publish-release.js --installer="<Space Lab Setup x.y.z.exe>" --key=<release key .pem> --kid=2026-1
 *        [--notes-ar="…"] [--notes-en="…"]   what changed, shown before the download
 *        [--channel=update --base=<folder>]  the LIGHT installer instead: see below
 *        [--upload]                          put it on the platform (else: only the signed files, locally)
 *        [--out=<folder>]                    where the signed files go (default: beside the installer)
 *
 * Writes `latest.json` — product, version, the installer's name, size and
 * SHA-256, the notes, the key's id — and `latest.json.sig`, Ed25519 over its
 * exact bytes with the RELEASE key: the private half of a key in
 * `server/update-keys.js` (it must be: the tool derives its public half and
 * refuses a key the app does not hold under that id). Installed apps run only
 * an installer whose size and SHA-256 that signature covers — the platform is
 * not trusted with anything, so the key is never copied there.
 *
 * `--upload` (ssh, as `npm run deploy:lab` uses it — SERVER_USER@SERVER_HOST,
 * default aabdo@45.240.11.86) into `~/desktop-releases`, the admin API's
 * DESKTOP_RELEASES_DIR, in the order that never shows a manifest without its
 * installer: the installer as `.part`, its SHA-256 checked THERE, renamed;
 * then the manifest and signature together. Installers older than the one
 * before are removed. Last, it reads the release back through the public API
 * and verifies it as an installed app would (`--no-check` skips that, for an
 * admin API without the route yet).
 *
 * Publishing does not tell anyone: the portal's *Desktop app* page does, when
 * the operator chooses.
 *
 * TWO CHANNELS (2026-11-29, the owner: "a link to update and a link to
 * download — and nothing may break for the customers on 1.0.14"):
 *
 *   latest   (default) the FULL installer: the download link, and the update
 *            every installed app checks. A light installer is REFUSED here —
 *            it cannot install a laboratory, and every new customer would get it.
 *   update   --channel=update --base=<the base release's FULL server bundle>:
 *            an installer carrying a LIGHT server (tools/light-bundle.js).
 *            Refused unless every file it leaves out is in the base with the
 *            same hash; signed with `light: { serverVersion, serverBase }`, as
 *            `update.json` and `Space-Lab-Setup-<v>-update.exe`. Apps from
 *            1.0.15 take it where their server is the base; the link
 *            `/desktop/download/update` is for the others.
 *
 * Which server an installer carries is read from electron-builder's
 * `win-unpacked` beside it (resources/server-media): the build folder as it is.
 */

const args = new Map(process.argv.slice(2).map((arg) => {
  const [flag, ...rest] = arg.replace(/^--/, '').split('=');
  return [flag, rest.join('=') || 'true'];
}));

const repo = path.resolve(__dirname, '..', '..');
/** @param {string} message @returns {never} */
const fail = (message) => {
  console.error(`\n  ✗ ${message}\n`);
  process.exit(1);
};

/** @param {string} file */
function sha256Of(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

const REMOTE_DIR = 'desktop-releases';
const SERVER = `${process.env.SERVER_USER || 'aabdo'}@${process.env.SERVER_HOST || '45.240.11.86'}`;
const SSH_OPTS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20'];

/** Runs a command on the server; its output, or the tool stops. @param {string} command */
function remote(command) {
  const run = spawnSync('ssh', [...SSH_OPTS, SERVER, command], { encoding: 'utf8' });
  if (run.status !== 0) fail(`On the server: ${command}\n    ${(run.stderr || run.error?.message || '').trim()}`);
  return run.stdout.trim();
}

/** Sends a local file to the server through ssh's input — no scp, which reads `C:` as a host. @param {string} local @param {string} remotePath */
function send(local, remotePath) {
  return new Promise((resolve, reject) => {
    const input = fs.openSync(local, 'r');
    const child = spawn('ssh', [...SSH_OPTS, SERVER, `cat > ${remotePath}`], { stdio: [input, 'inherit', 'inherit'] });
    child.on('error', reject);
    child.on('exit', (code) => {
      fs.closeSync(input);
      code === 0 ? resolve(undefined) : reject(new Error(`ssh exited with ${code}`));
    });
  });
}

/** A command on the server, or null when it could not be run (the connection dropped). @param {string} command */
function tryRemote(command) {
  const run = spawnSync('ssh', [...SSH_OPTS, SERVER, command], { encoding: 'utf8' });
  return run.status === 0 ? run.stdout.trim() : null;
}

/**
 * Sends the installer, carrying on from what already arrived when the
 * connection drops — the internet here is weak, and on 2026-12-05 it reset
 * twice in the first minutes of a 130 MB upload. What is on the server under
 * `remotePath` is taken as the start of this file; the sha256 check after it
 * is what proves the whole (a `.part` left by ANOTHER build fails it, is
 * removed, and the next run starts from nothing).
 *
 * @param {string} local @param {string} remotePath @param {number} size
 */
async function sendResuming(local, remotePath, size) {
  const ATTEMPTS = 12;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const answer = tryRemote(`stat -c %s ${remotePath} 2>/dev/null || echo 0`);
    const had = answer === null ? NaN : Number(answer);
    if (had === size) return;
    if (Number.isFinite(had)) {
      if (had > size) tryRemote(`rm -f ${remotePath}`);
      const from = had > 0 && had < size ? had : 0;
      if (from) console.log(`  … carrying on from ${(from / 1024 ** 2).toFixed(1)} of ${(size / 1024 ** 2).toFixed(1)} MB`);
      try {
        await new Promise((resolve, reject) => {
          const child = spawn('ssh', [...SSH_OPTS, SERVER, `cat >> ${remotePath}`], { stdio: ['pipe', 'inherit', 'inherit'] });
          const source = fs.createReadStream(local, { start: from });
          child.stdin.on('error', () => {}); // the exit code says what happened
          source.pipe(child.stdin);
          child.on('error', reject);
          child.on('exit', (code) => {
            source.destroy();
            code === 0 ? resolve(undefined) : reject(new Error(`ssh exited with ${code}`));
          });
        });
        continue; // read the size back before calling it done
      } catch (error) {
        console.log(`  ✗ ${/** @type {Error} */ (error).message} — trying again (${attempt}/${ATTEMPTS})`);
      }
    } else {
      console.log(`  ✗ the server did not answer — trying again (${attempt}/${ATTEMPTS})`);
    }
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
  if (Number(tryRemote(`stat -c %s ${remotePath} 2>/dev/null || echo 0`)) === size) return;
  fail(`The installer did not get through in ${ATTEMPTS} tries; run the same command again — it carries on from what arrived.`);
}

(async () => {
  const version = String(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version);
  const installer = path.resolve(args.get('installer') ?? path.join(__dirname, '..', 'release', `Space Lab Setup ${version}.exe`));
  const keyFile = args.get('key');
  const kid = args.get('kid');
  if (!fs.existsSync(installer)) fail(`No installer at ${installer} (--installer=…). Build it first: npm run dist.`);
  if (!keyFile || !kid) fail('Sign with the release key: --key=<its .pem, from its media> --kid=<its id in server/update-keys.js>.');
  const keyPath = path.resolve(/** @type {string} */ (keyFile));
  if (keyPath.toLowerCase().startsWith(repo.toLowerCase() + path.sep)) fail('The release key must not be inside the repository.');

  // The version is the INSTALLER's, which electron-builder names after package.json.
  const named = /Setup[ -](\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.exe$/.exec(path.basename(installer));
  if (!named) fail(`Cannot read a version from "${path.basename(installer)}" (expected "Space Lab Setup x.y.z.exe").`);
  const released = /** @type {RegExpExecArray} */ (named)[1];
  if (released !== version) console.warn(`  ! package.json says ${version}; publishing the installer's ${released}.`);

  const channel = args.get('channel') ?? 'latest';
  if (channel !== 'latest' && channel !== 'update') fail(`--channel is latest or update, not "${channel}".`);

  // What server the installer carries, from its build folder — checked before anything is signed.
  const media = path.join(path.dirname(installer), 'win-unpacked', 'resources', 'server-media');
  const carried = fs.existsSync(media) ? findBundle(media) : null;
  if (!carried) fail(`No server found in ${media}: publish from the build folder (win-unpacked beside the installer), so the tool can see what it carries.`);
  const carriedCheck = await verifyBundle(/** @type {{ bundle: string }} */ (carried).bundle, { contents: false });
  if (!carriedCheck.ok) fail(`The server the installer carries does not verify (${carriedCheck.reason}).`);
  const carriedManifest = /** @type {{ ok: true, manifest: any }} */ (carriedCheck).manifest;
  const light = isLightBundle(/** @type {{ bundle: string }} */ (carried).bundle, carriedManifest);
  /** @type {{ serverVersion: string, serverBase: string } | null} */
  let lightInfo = null;
  if (channel === 'latest' && light) {
    fail(`This installer carries a LIGHT server (${carriedManifest.version}): it cannot install a laboratory, and the download link must. Publish it with --channel=update --base=<base server bundle>.`);
  }
  if (channel === 'update') {
    if (!light) fail('This installer carries a FULL server: publish it on the latest channel (no --channel).');
    const baseDir = args.get('base');
    if (!baseDir) fail('--channel=update needs --base=<the FULL server bundle of the release it updates>, e.g. C:\\SpaceLab-release\\2026-11-26\\server-1.1.11.');
    const base = await verifyBundle(path.resolve(/** @type {string} */ (baseDir)), { contents: false });
    if (!base.ok) fail(`The base does not verify (${base.reason}).`);
    const baseFiles = /** @type {{ ok: true, manifest: any }} */ (base).manifest.files ?? {};
    const left = Object.keys(carriedManifest.files).filter((name) => !fs.existsSync(path.join(/** @type {{ bundle: string }} */ (carried).bundle, ...name.split('/'))));
    const unfit = left.filter((name) => baseFiles[name] !== carriedManifest.files[name]);
    if (unfit.length) fail(`The light server leaves out ${unfit.length} file(s) the base ${base.ok ? /** @type {any} */ (base).manifest.version : ''} does not have as signed (first: ${unfit[0]}). Cut the light bundle over this base.`);
    lightInfo = { serverVersion: String(carriedManifest.version), serverBase: String(/** @type {any} */ (base).manifest.version) };
    console.log(`  ✓ light server ${lightInfo.serverVersion} over ${lightInfo.serverBase}: ${left.length} files taken from the base`);
  }
  const MANIFEST_NAME = channel === 'update' ? 'update.json' : 'latest.json';

  const trusted = trustedKeys();
  const expected = trusted[/** @type {string} */ (kid)];
  if (!expected) fail(`No key "${kid}" in server/update-keys.js: an installed app would refuse the release.`);
  const privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath));
  const derived = crypto.createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).toString('base64');
  if (derived !== expected) fail(`That key is not "${kid}" — its public half is not the one in server/update-keys.js.`);

  console.log(`\n▸ Measuring ${path.basename(installer)}`);
  const size = fs.statSync(installer).size;
  const sha256 = /** @type {string} */ (await sha256Of(installer));
  const file = channel === 'update' ? `Space-Lab-Setup-${released}-update.exe` : `Space-Lab-Setup-${released}.exe`;
  const manifest = {
    product: PRODUCT,
    version: released,
    publishedAt: new Date().toISOString(),
    kid,
    file,
    size,
    sha256,
    notes: { ar: args.get('notes-ar') ?? '', en: args.get('notes-en') ?? '' },
    ...(lightInfo ? { light: lightInfo } : {}),
  };
  const text = JSON.stringify(manifest, null, 2) + '\n';
  const signature = crypto.sign(null, Buffer.from(text), privateKey).toString('base64');
  // Checked exactly as an installed app will check it, before it goes anywhere.
  const check = verifyRelease(text, signature, trusted);
  if (!check.ok) fail(`The signed release does not verify: ${check.reason}`);

  const out = path.resolve(args.get('out') ?? path.join(path.dirname(installer), `publish-${released}`));
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, MANIFEST_NAME), text);
  fs.writeFileSync(path.join(out, `${MANIFEST_NAME}.sig`), signature + '\n');
  console.log(`  ✓ ${released} (${channel}): ${size} bytes, sha256 ${sha256.slice(0, 16)}…, signed by ${kid}`);
  console.log(`  ✓ ${path.join(out, MANIFEST_NAME)} (+ .sig)`);

  if (!args.has('upload')) {
    console.log('\n  Not uploaded (add --upload).\n');
    return;
  }

  console.log(`\n▸ Uploading to ${SERVER}:~/${REMOTE_DIR}`);
  remote(`mkdir -p ~/${REMOTE_DIR}`);
  const freeKb = Number(remote(`df -Pk ~/${REMOTE_DIR} | awk 'NR==2 {print $4}'`));
  if (!(freeKb * 1024 > size * 1.2 + 200 * 1024 ** 2)) fail(`Not enough room on the server: ${Math.round(freeKb / 1024)} MB free for a ${Math.round(size / 1024 ** 2)} MB installer.`);
  const fileOf = (/** @type {string} */ name) => {
    try {
      return String(JSON.parse(remote(`cat ~/${REMOTE_DIR}/${name} 2>/dev/null || true`)).file ?? '');
    } catch {
      return '';
    }
  };
  // This channel's previous installer is kept one round; the OTHER channel's current one is never touched.
  const previousFile = fileOf(MANIFEST_NAME);
  const otherChannelFile = fileOf(channel === 'update' ? 'latest.json' : 'update.json');

  const started = Date.now();
  await sendResuming(installer, `~/${REMOTE_DIR}/${file}.part`, size);
  const there = remote(`sha256sum ~/${REMOTE_DIR}/${file}.part | cut -d' ' -f1`);
  if (there !== sha256) {
    remote(`rm -f ~/${REMOTE_DIR}/${file}.part`);
    fail(`The installer arrived different (sha256 ${there}); removed. Try again.`);
  }
  remote(`mv -f ~/${REMOTE_DIR}/${file}.part ~/${REMOTE_DIR}/${file}`);
  console.log(`  ✓ installer, ${Math.round((Date.now() - started) / 1000)} s, its sha256 checked on the server`);

  await send(path.join(out, MANIFEST_NAME), `~/${REMOTE_DIR}/${MANIFEST_NAME}.new`);
  await send(path.join(out, `${MANIFEST_NAME}.sig`), `~/${REMOTE_DIR}/${MANIFEST_NAME}.sig.new`);
  remote(`cd ~/${REMOTE_DIR} && mv -f ${MANIFEST_NAME}.sig.new ${MANIFEST_NAME}.sig && mv -f ${MANIFEST_NAME}.new ${MANIFEST_NAME}`);
  console.log(`  ✓ ${MANIFEST_NAME} and its signature`);

  const keep = new Set([file, previousFile, otherChannelFile].filter(Boolean));
  const removed = remote(
    `cd ~/${REMOTE_DIR} && for f in *.exe *.part; do [ -e "$f" ] || continue; case " ${[...keep].join(' ')} " in *" $f "*) ;; *) rm -f -- "$f"; echo "$f";; esac; done`,
  );
  if (removed) console.log(`  ✓ removed older: ${removed.split('\n').join(', ')}`);

  if (args.has('no-check')) return;
  console.log(`\n▸ Reading it back through ${PLATFORM_API}/desktop/${channel}`);
  const back = await fetchRelease({ fetchImpl: fetch, platform: PLATFORM_API, keys: trusted, channel });
  if (!back.ok) fail(`The platform does not serve it as an installed app needs: ${back.reason}. (Is the admin API deployed with /desktop?)`);
  if (back.release.version !== released || back.release.sha256 !== sha256) fail(`The platform serves ${back.release.version}, not ${released}.`);
  console.log(`  ✓ installed apps will find ${released}`);
  if (channel === 'update') {
    console.log(`\n  Update link (PCs whose server is ${lightInfo?.serverBase}): ${PLATFORM_API}/desktop/download/update`);
    console.log(`  The download link is unchanged: ${PLATFORM_API}/desktop/download/latest\n`);
    return;
  }
  console.log(`\n  Download: ${PLATFORM_API}/desktop/download/latest`);
  console.log('  To tell every customer: the portal → Desktop app → Notify all customers.\n');
})().catch((error) => fail(error instanceof Error ? error.message : String(error)));
