// @ts-check
'use strict';

/**
 * When the laboratory server backs itself up (D34): how often — every 6 or 12
 * hours, every day, every week — from what time of day, and whether a backup
 * is due NOW.
 *
 * "Due" is not "the clock says 02:30". Until D34 the server set a timer for the
 * next 02:30 and nothing else, so a PC switched off at night was never backed
 * up at all: the timer fired into a sleeping machine, or never, and nothing
 * made up for it at the next start. Now a backup is due when a scheduled time
 * has passed since the last good one — whenever that is noticed: at start, on
 * waking, or a minute later — and a failed attempt is tried again after
 * `RETRY_AFTER_MS`, not every minute.
 *
 * Times are the PC's local time, worked out with setHours so that a day with a
 * clock change still has its 02:30.
 */

/** @typedef {'6h' | '12h' | 'daily' | 'weekly'} Every */
/** @typedef {{ every: Every, time: string, weekday: number }} Schedule */

/** @type {Every[]} */
const EVERY = ['6h', '12h', 'daily', 'weekly'];

/** After a failed backup: the next attempt, unless someone asks for one. */
const RETRY_AFTER_MS = 30 * 60_000;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** @param {Schedule} schedule */
function slotsPerDay(schedule) {
  const [hours] = schedule.time.split(':').map(Number);
  const step = schedule.every === '6h' ? 6 : schedule.every === '12h' ? 12 : 24;
  /** @type {number[]} */
  const slots = [];
  for (let k = 0; k < 24 / step; k++) slots.push((hours + k * step) % 24);
  return slots.sort((a, b) => a - b);
}

/**
 * The scheduled times around `now`, earliest first: yesterday's, today's and
 * tomorrow's for 6h / 12h / daily; the weekday's in the weeks around it for weekly.
 *
 * @param {Schedule} schedule
 * @param {Date} now
 */
function slotsAround(schedule, now) {
  const minutes = Number(schedule.time.split(':')[1]);
  /** @type {Date[]} */
  const out = [];
  if (schedule.every === 'weekly') {
    const [hours] = schedule.time.split(':').map(Number);
    for (const weeks of [-1, 0, 1]) {
      const day = new Date(now);
      day.setDate(day.getDate() + ((schedule.weekday - day.getDay() + 7) % 7) + weeks * 7);
      day.setHours(hours, minutes, 0, 0);
      out.push(day);
    }
  } else {
    for (const days of [-1, 0, 1]) {
      for (const hours of slotsPerDay(schedule)) {
        const slot = new Date(now);
        slot.setDate(slot.getDate() + days);
        slot.setHours(hours, minutes, 0, 0);
        out.push(slot);
      }
    }
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}

/** The next scheduled time after `now`. @param {Schedule} schedule @param {Date} now */
function nextRun(schedule, now) {
  return /** @type {Date} */ (slotsAround(schedule, now).find((slot) => slot.getTime() > now.getTime()));
}

/** The last scheduled time at or before `now`. @param {Schedule} schedule @param {Date} now */
function previousRun(schedule, now) {
  return /** @type {Date} */ (slotsAround(schedule, now).filter((slot) => slot.getTime() <= now.getTime()).pop());
}

/**
 * Whether to back up now, and why: `scheduled` (a scheduled time passed since
 * the last good backup — on time, or made up after the PC was off), `first`
 * (none was ever made), or null.
 *
 * @param {{ schedule: Schedule & { enabled: boolean }, lastGood: Date | null, lastFailed: Date | null, now: Date }} input
 * @returns {'scheduled' | 'first' | null}
 */
function backupDue({ schedule, lastGood, lastFailed, now }) {
  if (!schedule.enabled) return null;
  // A failure is not tried again every minute: the reason is usually still there.
  if (lastFailed && (!lastGood || lastFailed > lastGood) && now.getTime() - lastFailed.getTime() < RETRY_AFTER_MS) return null;
  if (!lastGood) return 'first';
  return lastGood < previousRun(schedule, now) ? 'scheduled' : null;
}

/**
 * Everything wrong with the schedule part of `backup` in server.json, as sentences.
 *
 * @param {{ enabled?: unknown, every?: unknown, time?: unknown, weekday?: unknown, keep?: unknown }} backup
 */
function scheduleProblems(backup) {
  /** @type {string[]} */
  const problems = [];
  if (typeof backup.enabled !== 'boolean') problems.push('backup.enabled must be true or false');
  if (!EVERY.includes(/** @type {Every} */ (backup.every))) problems.push(`backup.every must be one of ${EVERY.join(', ')}`);
  if (typeof backup.time !== 'string' || !TIME.test(backup.time)) problems.push('backup.time must be HH:MM, 24-hour');
  if (!Number.isInteger(backup.weekday) || Number(backup.weekday) < 0 || Number(backup.weekday) > 6) problems.push('backup.weekday must be 0 (Sunday) to 6 (Saturday)');
  if (!Number.isInteger(backup.keep) || Number(backup.keep) < 1 || Number(backup.keep) > 365) problems.push('backup.keep must be 1 to 365');
  return problems;
}

module.exports = { EVERY, RETRY_AFTER_MS, nextRun, previousRun, backupDue, scheduleProblems };
