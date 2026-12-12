import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { LocalizedText } from '@space/core-translate';
import { Observable } from 'rxjs';

import { ApiService } from '../services/api.service';
import { FeaturesService } from '../system/features.service';

/**
 * A BRANCH COPY of an online laboratory (D37): one PC of a branch holds the
 * laboratory the cloud holds, kept current with every change, and the branch
 * works on it while the internet is cut. What was done there goes to the
 * laboratory online by itself once the cloud answers again.
 *
 * Contract: the lab API's `apps/lab/src/copy/FRONTEND.md` — `/branch-copies`
 * online (the laboratory's copies and what an outage left changed on both
 * sides), `/copy` on the copy itself.
 */

/** `removed`: the laboratory removed it, or registered another PC for its branch (one copy per branch) — it takes nothing. */
export type CopyPhase = 'new' | 'snapshot' | 'following' | 'local' | 'removed';

/**
 * How long the copy may work on its own: a lease the cloud SIGNS at every
 * contact, for a week from then (or until the subscription stops allowing
 * writes, if sooner). `expired`: the week is over; `clock`: the PC's clock is
 * behind what it has seen; `missing`: it never got one; `read-only` /
 * `suspended`: the plan allows no new work.
 */
export type CopyLeaseState = 'valid' | 'expired' | 'read-only' | 'suspended' | 'clock' | 'other-copy' | 'missing';

/** `GET /copy` on the copy, and `copy` on its `/init` and `/health`. */
export interface CopyView {
  enabled: true;
  /** `local`: the branch works on it (writable for the day's work); anything else: read-only. */
  phase: CopyPhase;
  writable: boolean;
  laboratory: { id: string; code: string };
  copyName: string | null;
  cloud: { reachable: boolean; lastContactAt: string | null; unreachableSince: string | null };
  /** When it first held the laboratory whole; null until then. */
  firstSyncedAt: string | null;
  syncedAt: string | null;
  snapshot: { collection: string | null; done: number; total: number; rows: number } | null;
  local: { since: string; reason: 'unreachable' | 'asked' } | null;
  /** Rows changed here and not yet taken online. */
  pending: number;
  filesWaiting: number;
  sent: { applied: number; same: number; conflict: number; refused: number };
  lastPush: { at: string; applied: number; same: number; conflict: number; refused: number } | null;
  /** Codes left in the blocks the cloud reserved, by kind: `patients`, `visits`, `invoices`, `expenses`. */
  blocks: Partial<Record<string, number>>;
  /** Absent on a copy from before the lease. */
  lease?: { state: CopyLeaseState; until: string | null };
  /** Why it takes nothing (`phase: 'removed'`): removed, or `replaced` by another PC's copy of the branch. */
  removed?: { reason: 'removed' | 'replaced'; at: string } | null;
  error: { reason: string; message: string; at: string } | null;
}

/** A copy of the laboratory, as `GET /branch-copies` lists it. */
export interface BranchCopyRow {
  _id: string;
  name: string;
  installation: string;
  createdAt: string;
  revokedAt: string | null;
  lastSeenAt: string | null;
  version: string | null;
  /** The phase it last said it was in — a branch SERVER of an offline laboratory says `syncing` (D40). */
  mode: CopyPhase | 'syncing' | null;
  pending: number | null;
  lastPushAt: string | null;
  /** How many blocks of numbers it was given. */
  blocks: number;
  /** The branch it carries: one copy per branch, a new one replaces the old. */
  branch?: { _id: string; name: LocalizedText | string | null } | null;
  /** Why it no longer counts: removed by a person, or `replaced` by a newer copy of its branch. */
  revokeReason?: 'removed' | 'replaced' | null;
}

/** `POST /branch-copies`: the copy, and those of its branch it replaced. */
export interface RegisteredCopy extends BranchCopyRow {
  replaced: { _id: string; name: string }[];
}

/** A row changed on both sides while a branch was cut off: both versions, the cloud's in force until a person chooses. */
export interface CopyConflict {
  _id: string;
  collection: string;
  id: string;
  copyName: string;
  at: string;
  resolvedAt: string | null;
  resolution: 'branch' | 'cloud' | null;
  cloud: Record<string, unknown> | null;
  branch: Record<string, unknown> | null;
  /**
   * On a MAIN server (D40): `both` — changed on both sides; `own` — changed on a branch server
   * while it worked on its own (its Space Link ended), sent when it was renewed. Absent: `both`.
   */
  kind?: 'both' | 'own';
}

/** The reasons a copy's 402 gives (`errors.copy`), each worded in `lis.copy.refused.*`. */
export const COPY_REFUSALS = ['following', 'online-only', 'no-numbers', 'lease', 'removed'] as const;

/**
 * The reasons an offline laboratory's BRANCH server (D40) gives a 402 (`errors.branch`), each
 * worded in `lis.branchServer.refused.*`: not holding the laboratory yet, removed or replaced
 * by another server for its branch, or a change that is the main server's (the catalogue,
 * prices, users, settings — and, always, the platform's library and moving the laboratory).
 */
export const BRANCH_SERVER_REFUSALS = ['new', 'removed', 'main-only'] as const;

/** The banner warns when the copy has fewer than this many hours of its week left. */
export const LEASE_LOW_HOURS = 24;

/** Below this many codes of a kind, the banner says to bring the internet back while there is still room. */
export const BLOCK_LOW = 50;

/** The fields a conflict's two versions differ in — what a person compares — leaving the bookkeeping out. */
export function differingFields(cloud: Record<string, unknown> | null, branch: Record<string, unknown> | null): string[] {
  const skip = new Set(['_id', '__v', 'updatedAt', 'createdAt', 'tenantId']);
  const keys = new Set([...Object.keys(cloud ?? {}), ...Object.keys(branch ?? {})]);
  return [...keys].filter((key) => !skip.has(key) && JSON.stringify(cloud?.[key] ?? null) !== JSON.stringify(branch?.[key] ?? null)).sort();
}

@Injectable({ providedIn: 'root' })
export class BranchCopiesApi {
  private readonly api = inject(ApiService);

  /** Online: the laboratory's copies, and how many conflicts wait. */
  list(): Observable<{ copies: BranchCopyRow[]; conflicts: { open: number } }> {
    return this.api.get('branch-copies');
  }

  /**
   * Online: a copy registered with ITS signed request (the desktop app's `copyRequest()`),
   * for a branch — required when the laboratory has branches; it REPLACES that branch's copy.
   */
  register(request: unknown, name?: string, branch?: string): Observable<RegisteredCopy> {
    return this.api.post('branch-copies', { request, ...(name ? { name } : {}), ...(branch ? { branch } : {}) });
  }

  revoke(id: string): Observable<BranchCopyRow> {
    return this.api.delete(`branch-copies/${id}`);
  }

  conflicts(state: 'open' | 'all' = 'open'): Observable<CopyConflict[]> {
    return this.api.get(`branch-copies/conflicts?state=${state}`);
  }

  resolve(id: string, take: 'branch' | 'cloud'): Observable<{ resolved: true; resolution: 'branch' | 'cloud' }> {
    return this.api.post(`branch-copies/conflicts/${id}/resolve`, { take });
  }

  /** On the copy: how it stands. */
  status(): Observable<CopyView> {
    return this.api.get('copy');
  }
}

/**
 * How the copy this page runs on stands — for the banner. Asks `GET /copy`
 * every five seconds, and only on a copy (`/init` says `deployment: 'copy'`).
 */
@Injectable({ providedIn: 'root' })
export class CopyStatusService {
  private readonly api = inject(BranchCopiesApi);
  private readonly features = inject(FeaturesService);
  private timer: ReturnType<typeof setInterval> | null = null;

  /** Whether this page runs on a branch copy, as `/init` says. */
  readonly isCopy = computed(() => this.features.init()?.deployment === 'copy');
  private readonly latest = signal<CopyView | null>(null);
  /** The copy's own account: what `/init` said, then every five seconds. */
  readonly view = computed(() => this.latest() ?? this.features.init()?.copy ?? null);

  /** Starts asking while `destroyRef`'s owner lives. */
  watch(destroyRef: DestroyRef): void {
    if (this.timer) return;
    const ask = () => {
      if (!this.isCopy()) return;
      this.api.status().subscribe({ next: (view) => this.latest.set(view), error: () => undefined });
    };
    ask();
    this.timer = setInterval(ask, 5000);
    destroyRef.onDestroy(() => {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    });
  }
}
