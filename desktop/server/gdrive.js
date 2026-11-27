// @ts-check
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

/**
 * The laboratory's own Google Drive as a backup destination (D34) — the few
 * calls of Google's Drive API v3 the server needs, on node:https (no SDK in the
 * bundle, and no fetch: see local-http.js on fetch and process.exit).
 *
 * The laboratory links its Drive once, from the desktop app (the person signs
 * in in their browser; src/main/google-drive-link.js), and the server keeps
 * what it needs to go on uploading without anyone signed in:
 * `secrets\backup-drive.json` = { clientId, clientSecret, refreshToken, account }.
 *
 * The scope is `drive.file`: the app sees only the files it made itself — its
 * folder and the backups in it — never the rest of the laboratory's Drive. A
 * backup there is the same encrypted file as on this PC: Google, and we, hold
 * a file nobody opens without the recovery passphrase.
 *
 * Errors carry a `reason` the app words: `relink` (the laboratory withdrew the
 * access, or the link is broken — link again), `full` (no space left on the
 * Drive), `unreachable` (no internet), `failed`.
 */

const ENDPOINTS = {
  token: 'https://oauth2.googleapis.com/token',
  api: 'https://www.googleapis.com/drive/v3',
  upload: 'https://www.googleapis.com/upload/drive/v3',
};
/** The folder made in the laboratory's Drive. */
const FOLDER_NAME = 'Space Lab backups';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';
/** Long enough for a large backup on a slow line; a stalled connection ends long before. */
const IDLE_TIMEOUT_MS = 120_000;

/** @typedef {{ clientId: string, clientSecret: string, refreshToken: string, account: string }} DriveLink */
/** @typedef {typeof ENDPOINTS} Endpoints */
/** @typedef {{ id: string, name: string, size: number, at: string }} DriveFile */

class DriveError extends Error {
  /** @param {'relink' | 'full' | 'unreachable' | 'failed'} reason @param {string} message @param {number | null} [status] */
  constructor(reason, message, status = null) {
    super(message);
    this.reason = reason;
    this.status = status;
  }
}

/**
 * One HTTP request. `body` a string or a file to stream; `toFile` streams the
 * answer into a file instead of reading it.
 *
 * @param {string} url
 * @param {{ method?: string, headers?: Record<string, string | number>, body?: string, bodyFile?: string, toFile?: string }} [options]
 * @returns {Promise<{ status: number, headers: import('node:http').IncomingHttpHeaders, text: string }>}
 */
function request(url, { method = 'GET', headers = {}, body, bodyFile, toFile } = {}) {
  const target = new URL(url);
  const transport = target.protocol === 'http:' ? http : https;
  return new Promise((resolve, reject) => {
    const req = transport.request(target, { method, headers }, (res) => {
      const status = res.statusCode ?? 0;
      if (toFile && status >= 200 && status < 300) {
        const out = fs.createWriteStream(toFile);
        res.pipe(out);
        out.on('finish', () => resolve({ status, headers: res.headers, text: '' }));
        out.on('error', reject);
        res.on('error', reject);
        return;
      }
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => resolve({ status, headers: res.headers, text }));
      res.on('error', reject);
    });
    req.setTimeout(IDLE_TIMEOUT_MS, () => req.destroy(new Error('the connection stalled')));
    req.on('error', (error) => reject(new DriveError('unreachable', `Google Drive could not be reached: ${error.message}`)));
    if (bodyFile) {
      const stream = fs.createReadStream(bodyFile);
      stream.on('error', (error) => req.destroy(error));
      stream.pipe(req);
    } else {
      req.end(body);
    }
  });
}

/** @param {{ status: number, text: string }} answer @param {string} what */
function refusal(answer, what) {
  let reason = '';
  let message = '';
  try {
    const body = JSON.parse(answer.text);
    reason = body.error?.errors?.[0]?.reason ?? (typeof body.error === 'string' ? body.error : '');
    message = body.error?.message ?? body.error_description ?? '';
  } catch {
    message = answer.text.slice(0, 200);
  }
  if (reason === 'invalid_grant' || reason === 'unauthorized_client' || answer.status === 401) return new DriveError('relink', `${what}: the access to this Google Drive was withdrawn or has expired — link it again${message ? ` (${message})` : ''}`, answer.status);
  // The link was made with the Drive box left unticked on Google's page: link again, ticking it.
  if (answer.status === 403 && (reason === 'insufficientPermissions' || /insufficient authentication scopes/i.test(message))) {
    return new DriveError('relink', `${what}: Google Drive was not allowed when it was linked — link it again and tick the Google Drive box`, answer.status);
  }
  if (reason === 'storageQuotaExceeded' || reason === 'quotaExceeded') return new DriveError('full', `${what}: this Google Drive is full`, answer.status);
  return new DriveError('failed', `${what}: Google Drive answered ${answer.status}${message ? ` (${message})` : ''}`, answer.status);
}

/** @param {{ status: number }} answer */
const ok = (answer) => answer.status >= 200 && answer.status < 300;

/**
 * A short-lived access token from the stored refresh token.
 *
 * @param {DriveLink} link
 * @param {Endpoints} [endpoints]
 */
async function accessToken(link, endpoints = ENDPOINTS) {
  const body = new URLSearchParams({ client_id: link.clientId, client_secret: link.clientSecret, refresh_token: link.refreshToken, grant_type: 'refresh_token' }).toString();
  const answer = await request(endpoints.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) }, body });
  if (!ok(answer)) throw refusal(answer, 'Signing in to Google Drive');
  const token = JSON.parse(answer.text).access_token;
  if (typeof token !== 'string') throw new DriveError('failed', 'Google gave no access token');
  return token;
}

/** @param {string} token */
const bearer = (token) => ({ authorization: `Bearer ${token}` });

/** A query value, quoted as Drive's search language wants it. @param {string} text */
const quoted = (text) => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/**
 * The app's folder in the Drive: the one it made before (`knownId`, while it
 * is still there and not in the bin), else the one by that name, else a new one.
 *
 * @param {string} token
 * @param {string | null} knownId
 * @param {Endpoints} [endpoints]
 * @param {string} [name] the folder's name — the platform's own backups use another (tools/cloud-backup)
 */
async function ensureFolder(token, knownId, endpoints = ENDPOINTS, name = FOLDER_NAME) {
  if (knownId) {
    const answer = await request(`${endpoints.api}/files/${encodeURIComponent(knownId)}?fields=id,trashed`, { headers: bearer(token) });
    if (ok(answer) && JSON.parse(answer.text).trashed !== true) return knownId;
    if (!ok(answer) && answer.status !== 404) throw refusal(answer, 'Finding the backups folder');
  }
  const q = `name = ${quoted(name)} and mimeType = ${quoted(FOLDER_TYPE)} and trashed = false`;
  const found = await request(`${endpoints.api}/files?${new URLSearchParams({ q, fields: 'files(id)', spaces: 'drive', pageSize: '1' })}`, { headers: bearer(token) });
  if (!ok(found)) throw refusal(found, 'Finding the backups folder');
  const existing = JSON.parse(found.text).files?.[0]?.id;
  if (typeof existing === 'string') return existing;
  const body = JSON.stringify({ name, mimeType: FOLDER_TYPE });
  const made = await request(`${endpoints.api}/files?fields=id`, { method: 'POST', headers: { ...bearer(token), 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) }, body });
  if (!ok(made)) throw refusal(made, 'Making the backups folder');
  return JSON.parse(made.text).id;
}

/** @param {any} file @returns {DriveFile} */
const asFile = (file) => ({ id: String(file.id), name: String(file.name), size: Number(file.size ?? 0), at: String(file.createdTime ?? '') });

/**
 * The backups in the folder, newest first.
 *
 * @param {string} token
 * @param {string} folderId
 * @param {Endpoints} [endpoints]
 * @param {RegExp} [names] which files are backups — a laboratory's own by default
 * @returns {Promise<DriveFile[]>}
 */
async function listBackups(token, folderId, endpoints = ENDPOINTS, names = /^space-lab-[0-9TZ-]+\.slbackup$/) {
  const q = `${quoted(folderId)} in parents and trashed = false`;
  const answer = await request(`${endpoints.api}/files?${new URLSearchParams({ q, fields: 'files(id,name,size,createdTime)', orderBy: 'name desc', spaces: 'drive', pageSize: '200' })}`, { headers: bearer(token) });
  if (!ok(answer)) throw refusal(answer, 'Listing the backups');
  return (JSON.parse(answer.text).files ?? []).map(asFile).filter((/** @type {DriveFile} */ f) => names.test(f.name));
}

/**
 * Uploads one backup into the folder (a resumable upload, sent in one go).
 *
 * @param {string} token
 * @param {string} folderId
 * @param {string} file
 * @param {Endpoints} [endpoints]
 * @returns {Promise<DriveFile>}
 */
async function uploadBackup(token, folderId, file, endpoints = ENDPOINTS) {
  const size = fs.statSync(file).size;
  const metadata = JSON.stringify({ name: path.basename(file), parents: [folderId], appProperties: { spaceLab: 'backup' } });
  const started = await request(`${endpoints.upload}/files?uploadType=resumable&fields=id,name,size,createdTime`, {
    method: 'POST',
    headers: {
      ...bearer(token),
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(metadata),
      'x-upload-content-type': 'application/octet-stream',
      'x-upload-content-length': size,
    },
    body: metadata,
  });
  if (!ok(started)) throw refusal(started, 'Starting the upload');
  const location = started.headers.location;
  if (typeof location !== 'string') throw new DriveError('failed', 'Google gave no upload address');
  const sent = await request(location, { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'content-length': size }, bodyFile: file });
  if (!ok(sent)) throw refusal(sent, 'Uploading the backup');
  return asFile(JSON.parse(sent.text));
}

/** @param {string} token @param {string} id @param {Endpoints} [endpoints] */
async function removeFile(token, id, endpoints = ENDPOINTS) {
  const answer = await request(`${endpoints.api}/files/${encodeURIComponent(id)}`, { method: 'DELETE', headers: bearer(token) });
  if (!ok(answer) && answer.status !== 404) throw refusal(answer, 'Removing an old backup');
}

/**
 * Downloads a backup to `toFile` (through a `.partial` name: a broken download never looks whole).
 *
 * @param {string} token
 * @param {string} id
 * @param {string} toFile
 * @param {Endpoints} [endpoints]
 */
async function downloadBackup(token, id, toFile, endpoints = ENDPOINTS) {
  const partial = `${toFile}.partial`;
  const answer = await request(`${endpoints.api}/files/${encodeURIComponent(id)}?alt=media`, { headers: bearer(token), toFile: partial });
  if (!ok(answer)) {
    fs.rmSync(partial, { force: true });
    throw refusal(answer, 'Downloading the backup');
  }
  fs.renameSync(partial, toFile);
  return toFile;
}

/**
 * One round for the destination: the newest local backup there (uploaded when
 * it is not), the oldest beyond `keep` removed, and what the folder holds now.
 *
 * @param {{ link: DriveLink, folderId: string | null, newest: { name: string, file: string } | null, keep: number, endpoints?: Endpoints }} input
 * @returns {Promise<{ folderId: string, uploaded: DriveFile | null, removed: string[], backups: DriveFile[] }>}
 */
async function syncDrive({ link, folderId, newest, keep, endpoints = ENDPOINTS }) {
  const token = await accessToken(link, endpoints);
  const folder = await ensureFolder(token, folderId, endpoints);
  let backups = await listBackups(token, folder, endpoints);
  /** @type {DriveFile | null} */
  let uploaded = null;
  if (newest && !backups.some((b) => b.name === newest.name)) {
    uploaded = await uploadBackup(token, folder, newest.file, endpoints);
    backups = [uploaded, ...backups].sort((a, b) => b.name.localeCompare(a.name));
  }
  const removed = [];
  for (const old of backups.slice(keep)) {
    await removeFile(token, old.id, endpoints);
    removed.push(old.name);
  }
  return { folderId: folder, uploaded, removed, backups: backups.slice(0, keep) };
}

/** The stored link, or null when the Drive is not linked. @param {string} file */
function readLink(file) {
  try {
    const link = JSON.parse(fs.readFileSync(file, 'utf8'));
    return ['clientId', 'clientSecret', 'refreshToken'].every((k) => typeof link[k] === 'string' && link[k]) ? /** @type {DriveLink} */ ({ account: '', ...link }) : null;
  } catch {
    return null;
  }
}

module.exports = { ENDPOINTS, FOLDER_NAME, DriveError, accessToken, ensureFolder, listBackups, uploadBackup, removeFile, downloadBackup, syncDrive, readLink };
