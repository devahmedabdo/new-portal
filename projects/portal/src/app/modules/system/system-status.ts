import { PartState, SystemStatus, Verdict } from './data-access/system-status.api';

/**
 * The status page's arithmetic and its words for states — pure, so the page
 * stays declarative and the rules are tested without rendering.
 */

/** How often the page looks again. The server's probes give up after 3 s, so this never overlaps. */
export const REFRESH_MS = 10_000;

/** How many readings a sparkline keeps: five minutes at one look every 10 s. */
export const HISTORY_SIZE = 30;

/**
 * A disk this full is a problem — the SAME line the server draws
 * (`FULL_WARNING` in the admin's system-status.probes.ts), so the meter turns
 * the moment the verdict does, never before or after.
 */
export const FULL_WARNING = 0.85;

/** `primary` is this theme's green: `success` holds blue values (tokens.css), so "running" is not drawn with it. */
export type Tone = 'primary' | 'warning' | 'error' | 'neutral';

/** A part's colour — always shown with its icon and its word, never alone. */
export const STATE_TONE: Record<PartState, Tone> = { up: 'primary', degraded: 'warning', down: 'error', unconfigured: 'neutral' };
export const STATE_ICON: Record<PartState, string> = { up: 'circle-check', degraded: 'circle-warning', down: 'circle-error-solid', unconfigured: 'unavailable' };

export const VERDICT_TONE: Record<Verdict | 'unreachable', Tone> = { operational: 'primary', degraded: 'warning', outage: 'error', unreachable: 'neutral' };
export const VERDICT_ICON: Record<Verdict | 'unreachable', string> = {
  operational: 'circle-check',
  degraded: 'circle-warning',
  outage: 'circle-error-solid',
  unreachable: 'unavailable',
};

/** The two largest units of a span of seconds, for "3d 4h" or "12m 5s". */
export function durationParts(seconds: number | null | undefined): { n: number; unit: 'd' | 'h' | 'm' | 's' }[] {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return [];
  const units = [
    { unit: 'd' as const, size: 86_400 },
    { unit: 'h' as const, size: 3_600 },
    { unit: 'm' as const, size: 60 },
    { unit: 's' as const, size: 1 },
  ];
  let rest = Math.floor(seconds);
  const parts = units.map(({ unit, size }) => {
    const n = Math.floor(rest / size);
    rest -= n * size;
    return { n, unit };
  });
  const first = parts.findIndex((part) => part.n > 0);
  return first < 0 ? [{ n: 0, unit: 's' }] : parts.slice(first, first + 2).filter((part, i) => i === 0 || part.n > 0);
}

/** Left-to-right isolate, and its end: the text between keeps its own order inside any sentence. */
const LTR = (text: string) => `⁦${text}⁩`;

/**
 * Bytes as a person reads them: 2.4 GB, 812 MB, 64 KB — isolated left-to-right,
 * because in an Arabic sentence the number and its Latin unit are reordered to
 * "GB 2.4" ("GB 8.0 من MB 1.1" on the Redis meter), and the isolate is the one
 * fix that holds wherever the value is interpolated.
 */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return LTR(`${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`);
}

/** A large count, compact: 1,284 · 12.9K · 4.2M. */
export function compact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value < 10_000) return value.toLocaleString('en-US');
  if (value < 1_000_000) return `${(value / 1000).toFixed(value < 100_000 ? 1 : 0)}K`;
  return `${(value / 1_000_000).toFixed(1)}M`;
}

/** How full, 0–1, or null when there is no whole to measure against. */
export function fullness(used: number | null | undefined, total: number | null | undefined): number | null {
  if (used === null || used === undefined || !total) return null;
  return Math.min(1, Math.max(0, used / total));
}

/** A meter's severity: the server's own line, and nothing stricter (see FULL_WARNING). */
export function meterTone(fraction: number | null): 'primary' | 'warning' {
  return fraction !== null && fraction >= FULL_WARNING ? 'warning' : 'primary';
}

/** A percentage, multiplied before rounding (0.575 × 100 is 57.4999…). */
export const percent = (fraction: number | null) => (fraction === null ? null : Math.round(fraction * 1000) / 10);

/**
 * MongoDB's operations per second, from two readings of its running totals. Null
 * for the first reading, across a restart (the totals fall back), or a gap.
 */
export function opsPerSecond(previous: SystemStatus | null, next: SystemStatus): number | null {
  const a = previous?.mongo.opcounters;
  const b = next.mongo.opcounters;
  if (!a || !b) return null;
  const seconds = (Date.parse(next.checkedAt) - Date.parse(previous!.checkedAt)) / 1000;
  if (!(seconds > 0) || seconds > 120) return null;
  const sum = (c: typeof a) => c.insert + c.query + c.update + c.delete + c.command;
  const delta = sum(b) - sum(a);
  return delta < 0 ? null : Math.round((delta / seconds) * 10) / 10;
}

/** Redis's share of reads that found their key; null before any read. */
export function hitRate(hits: number | null, misses: number | null): number | null {
  if (hits === null || misses === null || hits + misses === 0) return null;
  return hits / (hits + misses);
}

/** One reading of one part's answer time: null when it did not answer. */
export interface Reading {
  at: string;
  ms: number | null;
}

/** The parts whose answer times the page draws over time. */
export const TIMED = ['lab', 'whatsapp', 'party', 'mongo', 'redis'] as const;
export type TimedKey = (typeof TIMED)[number];

/** Each part's answer time, read off one status. */
export function readings(status: SystemStatus): Record<TimedKey, Reading> {
  const at = status.checkedAt;
  const service = (key: string) => status.services.find((s) => s.key === key);
  const timed = (state: PartState | undefined, ms: number | null | undefined): number | null => (state === 'down' || ms === null || ms === undefined ? null : ms);
  return {
    lab: { at, ms: timed(service('lab')?.state, service('lab')?.latencyMs) },
    whatsapp: { at, ms: timed(service('whatsapp')?.state, service('whatsapp')?.latencyMs) },
    party: { at, ms: timed(service('party')?.state, service('party')?.latencyMs) },
    mongo: { at, ms: timed(status.mongo.state, status.mongo.latencyMs) },
    redis: { at, ms: timed(status.redis.state, status.redis.latencyMs) },
  };
}

/** The history with one more status: the newest last, at most HISTORY_SIZE each. */
export function withReading(history: Partial<Record<TimedKey, Reading[]>>, status: SystemStatus): Record<TimedKey, Reading[]> {
  const next = readings(status);
  return Object.fromEntries(TIMED.map((key) => [key, [...(history[key] ?? []), next[key]].slice(-HISTORY_SIZE)])) as Record<TimedKey, Reading[]>;
}

/** The parts that count toward "x of y running": every service, the two stores and the disk — not one this platform does not run. */
export function partCount(status: SystemStatus): { up: number; total: number } {
  const states: PartState[] = [...status.services.map((s) => s.state), status.mongo.state, status.redis.state, ...(status.host.disk ? [status.host.disk.state] : [])];
  const counted = states.filter((state) => state !== 'unconfigured');
  return { up: counted.filter((state) => state === 'up').length, total: counted.length };
}
