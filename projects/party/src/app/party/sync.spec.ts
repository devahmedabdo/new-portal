import { describe, expect, it } from 'vitest';

import { blobSite } from './blob-url';
import { clockOffset, driftCorrection, expectedPosition, formatTime, needsSeek, normalizeRoomCode, serverNow } from './sync';

/** The arithmetic every player in a room shares. */
describe('keeping time with the server', () => {
  it('trusts the ping with the shortest round trip, at its midpoint', () => {
    const offset = clockOffset([
      { sentAt: 1_000, receivedAt: 1_900, serverTime: 6_200 }, // slow: 900 ms round trip
      { sentAt: 2_000, receivedAt: 2_040, serverTime: 7_020 }, // fast: midpoint 2_020 → +5_000
    ]);
    expect(offset).toBe(5_000);
    expect(serverNow(offset, 10_000)).toBe(15_000);
  });

  it('assumes the same clock when it could not measure', () => {
    expect(clockOffset([])).toBe(0);
  });
});

describe('where the video should be', () => {
  const at = (iso: string) => Date.parse(iso);
  const playback = (playing: boolean) => ({ playing, position: 60, updatedAt: '2026-10-05T20:00:00.000Z' });

  it('is where it stopped while paused, however long ago', () => {
    expect(expectedPosition(playback(false), at('2026-10-05T21:00:00.000Z'))).toBe(60);
  });

  it('moves on with the server clock while playing', () => {
    expect(expectedPosition(playback(true), at('2026-10-05T20:00:12.500Z'))).toBe(72.5);
  });

  it('stops at the end of the video, not past it', () => {
    expect(expectedPosition(playback(true), at('2026-10-05T23:00:00.000Z'), 5400)).toBe(5400);
  });

  it('seeks only when a player is off by more than the tolerance', () => {
    expect(needsSeek(70.5, 71, 1)).toBe(false);
    expect(needsSeek(68, 71, 1)).toBe(true);
    expect(needsSeek(Number.NaN, 0, 1)).toBe(true);
  });
});

describe('drift while everyone is playing', () => {
  it('is left alone when tiny, nudged when small, and jumped when large', () => {
    expect(driftCorrection(0.1)).toEqual({ seek: false, rate: 1 });
    expect(driftCorrection(0.6)).toEqual({ seek: false, rate: 0.95 });
    expect(driftCorrection(-0.6)).toEqual({ seek: false, rate: 1.05 });
    expect(driftCorrection(-2)).toEqual({ seek: true, rate: 1 });
  });
});

describe('the clock under the video', () => {
  it('writes minutes and seconds, and hours when there are any', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65.9)).toBe('1:05');
    expect(formatTime(3723)).toBe('1:02:03');
    expect(formatTime(Number.NaN)).toBe('0:00');
  });
});

describe('a typed room code', () => {
  it('is taken as people type it', () => {
    expect(normalizeRoomCode(' ab3 k-9q ')).toBe('AB3K9Q');
  });

  it('is refused when it cannot be one — wrong length, or a look-alike letter the server never uses', () => {
    expect(normalizeRoomCode('AB3K9')).toBeNull();
    expect(normalizeRoomCode('AB3K9O')).toBeNull();
    expect(normalizeRoomCode('AB3K91')).toBeNull();
  });
});

describe('a blob: address', () => {
  it('is recognised, and names the site whose player made it', () => {
    expect(blobSite('blob:https://vipserver.liiivideo.com/1a492135-8956-4a7b-b06e-895f5df0587a')).toBe('vipserver.liiivideo.com');
    expect(blobSite('  BLOB:https://example.com/x ')).toBe('example.com');
  });

  it('names no site when it does not say, and is not mistaken for a real address', () => {
    expect(blobSite('blob:1a492135')).toBe('');
    expect(blobSite('https://cdn.example.com/a.m3u8')).toBeNull();
  });
});
