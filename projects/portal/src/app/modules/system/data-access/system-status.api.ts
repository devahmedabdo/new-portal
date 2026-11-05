import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/**
 * `GET /system/status` (admin `apps/admin/src/modules/system-status`, its
 * FRONTEND.md) — the platform's own servers as the admin API sees them, live.
 * Needs `system:view`.
 *
 * The types mirror the server's word for word: a renamed field here would read
 * `undefined` forever and draw an empty card, with nothing to say why.
 */

/** One part of the platform. `unconfigured`: this platform runs no such service. */
export type PartState = 'up' | 'degraded' | 'down' | 'unconfigured';

/** The platform in a word: an outage is the lab API or its database gone. */
export type Verdict = 'operational' | 'degraded' | 'outage';

export type ServiceKey = 'admin' | 'lab' | 'whatsapp' | 'party' | 'worker';

export interface ServiceStatus {
  key: ServiceKey;
  url: string | null;
  state: PartState;
  latencyMs: number | null;
  httpStatus: number | null;
  health?: Record<string, unknown> | null;
  error?: string;
  uptimeSec?: number;
  workers?: number;
}

export interface MongoStatus {
  state: PartState;
  latencyMs: number | null;
  version: string | null;
  uptimeSec: number | null;
  connections: { current: number; available: number } | null;
  opcounters: { insert: number; query: number; update: number; delete: number; command: number } | null;
  replicaSet: { name: string; members: { name: string; state: string; healthy: boolean; self: boolean }[] } | null;
  database: { name: string; collections: number; objects: number; dataBytes: number; storageBytes: number; indexBytes: number } | null;
  error?: string;
}

export interface RedisStatus {
  state: PartState;
  latencyMs: number | null;
  version: string | null;
  uptimeSec: number | null;
  memory: { usedBytes: number; peakBytes: number; maxBytes: number | null } | null;
  clients: number | null;
  opsPerSec: number | null;
  keys: number | null;
  hits: number | null;
  misses: number | null;
  error?: string;
}

export interface QueueStatus {
  name: string;
  workers: number;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
  paused: number;
}

export interface HostStatus {
  hostname: string;
  platform: string;
  release: string;
  arch: string;
  node: string;
  uptimeSec: number;
  cpus: number;
  loadAvg: [number, number, number] | null;
  memory: { totalBytes: number; freeBytes: number };
  disk: { path: string; totalBytes: number; freeBytes: number; state: PartState } | null;
  process: { pid: number; uptimeSec: number; rssBytes: number; heapUsedBytes: number };
}

export interface SystemStatus {
  checkedAt: string;
  tookMs: number;
  verdict: Verdict;
  /** Keys of the parts not up: a service's key, `mongo`, `redis` or `disk`. */
  problems: string[];
  services: ServiceStatus[];
  mongo: MongoStatus;
  redis: RedisStatus;
  queues: { state: PartState; items: QueueStatus[]; error?: string };
  host: HostStatus;
}

@Injectable({ providedIn: 'root' })
export class SystemStatusApi {
  private readonly api = inject(ApiService);

  status(): Observable<SystemStatus> {
    return this.api.get<SystemStatus>('system/status');
  }
}
