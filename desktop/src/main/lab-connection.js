// @ts-check
'use strict';

/**
 * Whether this PC can reach its laboratory — what the tray and the settings
 * window show, and what is worth a notice. The lab window has no bridge to the
 * app (D16), so this is where a person sees that the server went away before
 * every screen of the lab starts failing.
 *
 * Pure: main.js probes (the cloud's address, the host through its pinned
 * connection, or this PC's server's status file) and hands the result here.
 */

/**
 * @typedef {'not-set-up' | 'connected' | 'unreachable' | 'refused' | 'degraded' | 'starting' | 'no-server'} ConnectionState
 * @typedef {'damaged' | 'read-only' | 'expiring' | 'backup-failed' | 'moving' | 'moved' | 'disk-low'} Warning
 * @typedef {{ state: ConnectionState, warnings: Warning[] }} Connection
 */

/**
 * @param {{
 *   profile: string | null,
 *   probe?: { ok: boolean, status?: number } | null,
 *   status?: any,
 * }} seen
 * @returns {Connection}
 */
function connectionState({ profile, probe, status }) {
  if (!profile) return { state: 'not-set-up', warnings: [] };
  if (profile === 'online' || profile === 'client') {
    if (!probe || !probe.ok) return { state: 'unreachable', warnings: [] };
    // The host answers, but no longer knows this PC: it was removed from the paired PCs.
    if (profile === 'client' && (probe.status === 401 || probe.status === 403)) return { state: 'refused', warnings: [] };
    if (profile === 'client' && probe.status === 503) return { state: 'degraded', warnings: [] };
    return { state: 'connected', warnings: [] };
  }
  if (!status || status.state === 'uninstalled') return { state: 'no-server', warnings: [] };
  /** @type {Warning[]} */
  const warnings = [];
  // Program files that no longer match their release: the server will not run them (server/integrity.js).
  if (status.state === 'damaged') warnings.push('damaged');
  const license = status.license;
  if (license && license.state !== 'valid' && license.state !== 'grace') warnings.push('read-only');
  else if (license && (license.state === 'grace' || (typeof license.daysRemaining === 'number' && license.daysRemaining <= 14))) warnings.push('expiring');
  if (status.backup?.enabled && status.backup?.last && status.backup.last.ok === false) warnings.push('backup-failed');
  if (status.disk?.low) warnings.push('disk-low');
  if (status.migration?.stage === 'completed') warnings.push('moved');
  else if (status.migration?.frozen) warnings.push('moving');
  const state = status.state === 'running' ? 'connected' : status.state === 'starting' ? 'starting' : 'degraded';
  return { state, warnings };
}

/**
 * What changed that a person should be told about, once: the laboratory going
 * away or coming back, and a warning appearing. Nothing on the first look, and
 * nothing for a change of setting (`not-set-up`).
 *
 * @param {Connection | null} before
 * @param {Connection} after
 * @returns {{ kind: string, level: 'info' | 'warning' | 'error' }[]}
 */
function notices(before, after) {
  if (!before || before.state === 'not-set-up' || after.state === 'not-set-up') return [];
  /** @type {{ kind: string, level: 'info' | 'warning' | 'error' }[]} */
  const out = [];
  const bad = (/** @type {ConnectionState} */ s) => s === 'unreachable' || s === 'refused' || s === 'degraded' || s === 'no-server';
  if (!bad(before.state) && bad(after.state)) out.push({ kind: after.state, level: 'error' });
  if (bad(before.state) && after.state === 'connected') out.push({ kind: 'back', level: 'info' });
  for (const warning of after.warnings) if (!before.warnings.includes(warning)) out.push({ kind: warning, level: warning === 'moved' || warning === 'moving' ? 'info' : 'warning' });
  return out;
}

/** The words, in both languages: [ar, en]. */
const WORDS = {
  'not-set-up': ['لم يُضبط بعد', 'Not set up'],
  connected: ['متصل بالمعمل', 'Connected to the laboratory'],
  unreachable: ['لا يصل إلى المعمل', 'The laboratory cannot be reached'],
  refused: ['سيرفر المعمل لم يعد يعرف هذا الكمبيوتر — اربطه من جديد', 'The laboratory’s server no longer knows this PC — pair it again'],
  degraded: ['سيرفر المعمل يعمل بمشكلة', 'The laboratory’s server has a problem'],
  starting: ['سيرفر المعمل يبدأ…', 'The laboratory’s server is starting…'],
  'no-server': ['سيرفر المعمل غير مثبت على هذا الكمبيوتر', 'The laboratory server is not installed on this PC'],
  back: ['عاد الاتصال بالمعمل', 'The laboratory is back'],
  damaged: ['ملفات برنامج السيرفر تغيّرت أو تلفت، فلن يشغّلها — يلزم إصلاح التثبيت', 'The server’s program files were changed or damaged, so it will not run them — the installation needs repairing'],
  'read-only': ['الترخيص غير صالح: المعمل للقراءة فقط', 'The licence is not valid: the laboratory is read-only'],
  expiring: ['الترخيص ينتهي قريباً', 'The licence ends soon'],
  'backup-failed': ['فشلت آخر نسخة احتياطية', 'The last backup failed'],
  'disk-low': ['المساحة على القرص قليلة', 'Low disk space'],
  moving: ['المعمل ينتقل إلى الأونلاين', 'The laboratory is moving online'],
  moved: ['انتقل المعمل إلى الأونلاين', 'The laboratory has moved online'],
};

/** @param {string} kind @param {'ar' | 'en'} language */
const say = (kind, language) => (WORDS[/** @type {keyof typeof WORDS} */ (kind)] ?? [kind, kind])[language === 'ar' ? 0 : 1];

/** One line for the tray or a card: the state, then each warning. */
function describe(/** @type {Connection} */ connection, /** @type {'ar' | 'en'} */ language) {
  return [say(connection.state, language), ...connection.warnings.map((w) => say(w, language))].join(' · ');
}

module.exports = { connectionState, notices, describe, say };
