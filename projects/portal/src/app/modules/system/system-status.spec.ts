import { describe, expect, it } from 'vitest';

import { SystemStatus } from './data-access/system-status.api';
import { compact, durationParts, formatBytes, FULL_WARNING, HISTORY_SIZE, meterTone, opsPerSecond, partCount, percent, withReading } from './system-status';
import { healthyStatus } from './system-status.fixture';

describe('the status page arithmetic', () => {
  it('a span of seconds in its two largest units', () => {
    expect(durationParts(3 * 86_400 + 4 * 3_600 + 59)).toEqual([
      { n: 3, unit: 'd' },
      { n: 4, unit: 'h' },
    ]);
    expect(durationParts(725)).toEqual([
      { n: 12, unit: 'm' },
      { n: 5, unit: 's' },
    ]);
    // An empty second unit is left out rather than printed as "0".
    expect(durationParts(7_200)).toEqual([{ n: 2, unit: 'h' }]);
    expect(durationParts(0)).toEqual([{ n: 0, unit: 's' }]);
    expect(durationParts(null)).toEqual([]);
  });

  it('bytes and counts as a person reads them', () => {
    // Isolated left-to-right, so an Arabic sentence cannot turn it into "GB 2.4".
    expect(formatBytes(2_537_869_312)).toBe('⁦2.4 GB⁩');
    expect(formatBytes(512)).toBe('⁦512 B⁩');
    expect(formatBytes(null)).toBe('—');
    expect(compact(1_284)).toBe('1,284');
    expect(compact(12_900)).toBe('12.9K');
    expect(compact(4_200_000)).toBe('4.2M');
  });

  it('a meter turns at the SERVER’s line, not one of its own', () => {
    expect(FULL_WARNING).toBe(0.85); // admin system-status.probes.ts FULL_WARNING
    expect(meterTone(0.849)).toBe('primary');
    expect(meterTone(0.85)).toBe('warning');
    expect(meterTone(null)).toBe('primary');
    expect(percent(0.575)).toBe(57.5);
  });

  it('operations per second from two readings — none across a restart or a long gap', () => {
    const first = healthyStatus();
    const later: SystemStatus = {
      ...first,
      checkedAt: new Date(Date.parse(first.checkedAt) + 10_000).toISOString(),
      mongo: { ...first.mongo, opcounters: { insert: 12, query: 181, update: 18, delete: 6, command: 470 } },
    };
    expect(opsPerSecond(null, first)).toBeNull();
    expect(opsPerSecond(first, later)).toBe(16); // (10 + 100 + 50) / 10 s
    const restarted = { ...later, mongo: { ...later.mongo, opcounters: { insert: 0, query: 1, update: 0, delete: 0, command: 3 } } };
    expect(opsPerSecond(first, restarted)).toBeNull();
    const muchLater = { ...later, checkedAt: new Date(Date.parse(first.checkedAt) + 600_000).toISOString() };
    expect(opsPerSecond(first, muchLater)).toBeNull();
  });

  it('keeps five minutes of answer times, a down part as a gap', () => {
    let history = {};
    for (let i = 0; i < HISTORY_SIZE + 5; i++) history = withReading(history, healthyStatus());
    const down = healthyStatus();
    down.services = down.services.map((s) => (s.key === 'lab' ? { ...s, state: 'down' as const, latencyMs: 3 } : s));
    const next = withReading(history, down);
    expect(next.lab).toHaveLength(HISTORY_SIZE);
    expect(next.lab[HISTORY_SIZE - 1].ms).toBeNull();
    expect(next.mongo[HISTORY_SIZE - 1].ms).toBe(2);
  });

  it('counts the parts that run here, and nothing this platform does not run', () => {
    const status = healthyStatus();
    expect(partCount(status)).toEqual({ up: 8, total: 8 });
    status.services = status.services.map((s) => (s.key === 'party' ? { ...s, state: 'unconfigured' as const } : s));
    status.redis = { ...status.redis, state: 'down' };
    expect(partCount(status)).toEqual({ up: 6, total: 7 });
  });
});
