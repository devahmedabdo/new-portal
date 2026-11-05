import { SystemStatus } from './data-access/system-status.api';

/** A whole platform, every part up — for the specs, which change what they need. */
export function healthyStatus(): SystemStatus {
  return {
    checkedAt: '2026-11-05T13:06:21.819Z',
    tookMs: 37,
    verdict: 'operational',
    problems: [],
    services: [
      { key: 'admin', url: null, state: 'up', latencyMs: 0, httpStatus: 200, uptimeSec: 83 },
      { key: 'lab', url: 'http://lab:5000', state: 'up', latencyMs: 6, httpStatus: 200, health: { status: 'ok', database: { reachable: true, primary: true } } },
      { key: 'whatsapp', url: 'http://whatsapp:5003', state: 'up', latencyMs: 4, httpStatus: 404, health: null },
      { key: 'party', url: 'http://party:5004', state: 'up', latencyMs: 3, httpStatus: 200, health: { ok: true } },
      { key: 'worker', url: null, state: 'up', latencyMs: null, httpStatus: null, workers: 1 },
    ],
    mongo: {
      state: 'up',
      latencyMs: 2,
      version: '7.0.14',
      uptimeSec: 6336,
      connections: { current: 21, available: 819 },
      opcounters: { insert: 2, query: 81, update: 18, delete: 6, command: 420 },
      replicaSet: { name: 'rs0', members: [{ name: 'mongo:27017', state: 'PRIMARY', healthy: true, self: true }] },
      database: { name: 'space', collections: 57, objects: 50_311, dataBytes: 33_268_296, storageBytes: 23_003_136, indexBytes: 45_289_472 },
    },
    redis: {
      state: 'up',
      latencyMs: 1,
      version: '7.2.4',
      uptimeSec: 6335,
      memory: { usedBytes: 1_178_504, peakBytes: 1_202_704, maxBytes: 8_589_934_592 },
      clients: 6,
      opsPerSec: 4,
      keys: 238,
      hits: 4,
      misses: 28,
    },
    queues: {
      state: 'up',
      items: [
        { name: 'notification', workers: 1, waiting: 0, active: 0, delayed: 0, failed: 9, completed: 39, paused: 0 },
        { name: 'export', workers: 1, waiting: 2, active: 1, delayed: 0, failed: 0, completed: 33, paused: 0 },
        { name: 'general', workers: 1, waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0, paused: 0 },
        { name: 'bulk-import', workers: 1, waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0, paused: 0 },
      ],
    },
    host: {
      hostname: 'space-1',
      platform: 'linux',
      release: '6.8.0',
      arch: 'x64',
      node: 'v24.2.0',
      uptimeSec: 864_000,
      cpus: 4,
      loadAvg: [0.42, 0.38, 0.3],
      memory: { totalBytes: 17_053_687_808, freeBytes: 4_242_669_568 },
      disk: { path: '/app', totalBytes: 72_868_687_872, freeBytes: 30_537_869_312, state: 'up' },
      process: { pid: 1, uptimeSec: 83, rssBytes: 132_345_856, heapUsedBytes: 71_958_792 },
    },
  };
}
