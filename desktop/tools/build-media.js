// @ts-check
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { verifyBundle, trustedKeys } = require('../server/bundle');

/**
 * Offline installation media — one folder to copy to a USB stick for a
 * laboratory with no internet:
 *
 *   node tools/build-media.js --installer=<release\Space Lab Setup x.y.z.exe> --bundle=<server bundle>
 *        --out=<new folder> [--winsw=<WinSW-x64.exe>] [--keys=<JSON { kid: spki }>] [--allow-unsigned]
 *
 *   Space Lab Setup x.y.z.exe   the desktop app — on EVERY PC of the laboratory
 *   server\                     the server bundle — on the server PC only (signed;
 *                               verified again when installed)
 *   server\SpaceLabServer-WinSW.exe   the service wrapper, when given
 *   README.txt                  what goes where, in Arabic and English
 *   SHA256SUMS.txt              every file, to check a copy before trusting it
 *
 * MongoDB comes inside the server bundle when it was built with --mongodb
 * (its version in the signed manifest); a bundle without one needs MongoDB 8.0
 * installed on the server PC first, and the README says so. The bundle must verify with the release keys (or --keys), so media is
 * never built around a bundle a laboratory's server would then refuse.
 */

function flags(/** @type {string[]} */ argv) {
  /** @type {Map<string, string>} */
  const values = new Map();
  for (const arg of argv) {
    const [flag, ...rest] = arg.replace(/^--/, '').split('=');
    values.set(flag, rest.join('=') || 'true');
  }
  return values;
}

async function sha256(/** @type {string} */ file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function* walk(/** @type {string} */ dir, base = dir) {
  for (const entry of (await fs.promises.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full, base);
    else if (entry.isFile()) yield path.relative(base, full).split(path.sep).join('/');
  }
}

const README = (/** @type {string} */ installer, /** @type {string} */ version, /** @type {string | null} */ mongodb) => `Space Lab ${version} — installation media / وسيط التثبيت

العربية
-------
1. على كل كمبيوتر في المعمل: شغّل «${installer}».
2. على كمبيوتر السيرفر فقط:
${mongodb ? `   - MongoDB ${mongodb} مضمّن في الوسيط: لا حاجة لتثبيته.` : '   - ثبّت MongoDB 8.0 أولاً.'}
   - من البرنامج: الإعدادات ← إعداد هذا الكمبيوتر كسيرفر المعمل، واختر مجلد «server» من هذا الوسيط.
   - احتفظ بعبارة الاسترداد في مكان آمن: بدونها لا يمكن فتح أي نسخة احتياطية.
3. على باقي الكمبيوترات: الإعدادات ← الربط بسيرفر المعمل، بالكود الذي يظهر على السيرفر.
تحقق من سلامة النسخة قبل الاستخدام: SHA256SUMS.txt يحتوي بصمة كل ملف.

English
-------
1. On every PC of the laboratory: run "${installer}".
2. On the server PC only:
${mongodb ? `   - MongoDB ${mongodb} comes with this media: nothing to install first;` : '   - install MongoDB 8.0 first;'}
   - in the app: Settings → Set this PC up as the laboratory's server, and choose the "server" folder of this media;
   - keep the recovery passphrase somewhere safe: without it no backup can ever be opened.
3. On the other PCs: Settings → Pair with the laboratory's server, with the code the server shows.
Check a copy before trusting it: SHA256SUMS.txt holds every file's fingerprint.
`;

async function main() {
  const values = flags(process.argv.slice(2));
  const need = (/** @type {string} */ name) => {
    const value = values.get(name);
    if (!value || value === 'true') throw new Error(`Missing --${name}=…`);
    return value;
  };
  const installer = path.resolve(need('installer'));
  const bundle = path.resolve(need('bundle'));
  const out = path.resolve(need('out'));
  if (fs.existsSync(out)) throw new Error(`${out} exists: media is built into a new folder.`);
  if (!fs.existsSync(installer)) throw new Error(`No installer at ${installer}: run "npm run dist".`);
  const keys = values.has('keys') ? JSON.parse(need('keys')) : trustedKeys();
  const checked = await verifyBundle(bundle, { keys, allowUnsigned: values.has('allow-unsigned') });
  if (!checked.ok) throw new Error(`The server bundle does not verify (${checked.reason}${checked.detail ? `: ${checked.detail}` : ''}); a laboratory's server would refuse it.`);
  if (!checked.signed) console.warn('WARNING: the server bundle is UNSIGNED — for testing only.');

  await fs.promises.mkdir(out, { recursive: true });
  await fs.promises.copyFile(installer, path.join(out, path.basename(installer)));
  await fs.promises.cp(bundle, path.join(out, 'server'), { recursive: true });
  const winsw = values.get('winsw');
  // Beside the bundle, not in it: it is not part of what the manifest signs.
  if (winsw) await fs.promises.copyFile(path.resolve(winsw), path.join(out, 'SpaceLabServer-WinSW.exe'));
  await fs.promises.writeFile(path.join(out, 'README.txt'), README(path.basename(installer), checked.manifest.version, typeof checked.manifest.mongodb === 'string' ? checked.manifest.mongodb : null), 'utf8');

  const lines = [];
  for await (const name of walk(out)) {
    if (name === 'SHA256SUMS.txt') continue;
    lines.push(`${await sha256(path.join(out, ...name.split('/')))}  ${name}`);
  }
  await fs.promises.writeFile(path.join(out, 'SHA256SUMS.txt'), lines.join('\n') + '\n');
  console.log(JSON.stringify({ out, version: checked.manifest.version, signed: checked.signed, files: lines.length, winsw: !!winsw, mongodb: checked.manifest.mongodb ?? null }));
}

main().catch((error) => {
  console.error(`build-media: ${error.message}`);
  process.exit(1);
});
