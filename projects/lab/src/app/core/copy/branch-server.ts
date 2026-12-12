import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { LocalizedText } from '@space/core-translate';
import { Observable } from 'rxjs';

import { ApiService } from '../services/api.service';
import { FeaturesService } from '../system/features.service';

/**
 * An offline laboratory's BRANCH SERVER (D40): a server of the same
 * laboratory in another place, that works on its own at every moment and syncs
 * with the MAIN server in the background, through the main's Space Link — its
 * day's work goes up, everyone else's comes down, the main's row in force on a
 * conflict. When its own Space Link subscription ends it works ON ITS OWN:
 * everything writable, nothing synced, until it is renewed.
 *
 * Contract: the lab API's `apps/lab/src/copy/FRONTEND.md` — *On a branch
 * server* (`/branch` there) and *BRANCH servers* (`/branch-copies` on the main).
 */

/**
 *   new        installed, not holding the laboratory yet (nobody can sign in)
 *   snapshot   taking the laboratory whole — again, after the main lost its place in the feed, it keeps working
 *   syncing    working; its own work sent and the main's taken in the background
 *   removed    the main removed it, or another server keeps its branch now: it takes no new work
 */
export type BranchServerPhase = 'new' | 'snapshot' | 'syncing' | 'removed';

/** `GET /branch` on a branch server, and `branch` on its `/init` and `/health`. */
export interface BranchServerView {
  enabled: true;
  phase: BranchServerPhase;
  writable: boolean;
  /** Its Space Link ended: everything is written here, nothing is sent. */
  onItsOwn: boolean;
  laboratory: { id: string; code: string };
  /** What the main calls this server. */
  name: string | null;
  /** The main's branch this server is — once registered. */
  branch: { id: string; code: string } | null;
  main: { reachable: boolean; lastContactAt: string | null; unreachableSince: string | null };
  /** `through`: its main is behind Space Link; `linked`: linked there (never the credential). */
  link: { through: boolean; linked: boolean; at: string | null };
  /** Its OWN licence (`offline-branch`): `valid`, or why not (`missing`, `other-machine`, `not-a-branch` …). */
  licence: { state: string; linkUntil: string | null; expiresAt: string | null; maySync: boolean };
  firstSyncedAt: string | null;
  syncedAt: string | null;
  snapshot: { collection: string | null; done: number; total: number; rows: number; again: boolean } | null;
  /** Its own changes the main has not taken yet. */
  pending: number;
  filesWaiting: number;
  sent: { applied: number; same: number; conflict: number; refused: number };
  lastPush: { at: string; applied: number; same: number; conflict: number; refused: number } | null;
  removed: { reason: 'removed' | 'replaced'; at: string } | null;
  /** `licence`, `link-ended`, `not-linked`, `format` … — never `unreachable` (that is `main`). */
  error: { reason: string; message: string; at: string } | null;
}

/** A branch of the main server, to register this server as (`POST /branch/main-branches`). */
export interface MainBranch {
  _id: string;
  name: LocalizedText | string;
  code: string;
}

@Injectable({ providedIn: 'root' })
export class BranchServerApi {
  private readonly api = inject(ApiService);

  status(): Observable<BranchServerView> {
    return this.api.get('branch');
  }
}

/** How often the banner looks at the branch server: a sync is minutes, not seconds. */
const LOOK_EVERY_MS = 15_000;

/**
 * How the branch server this page runs on stands — for the banner. Asks
 * `GET /branch` every fifteen seconds, and only on a branch server (`/init`
 * says `deployment: 'branch'`).
 */
@Injectable({ providedIn: 'root' })
export class BranchServerStatusService {
  private readonly api = inject(BranchServerApi);
  private readonly features = inject(FeaturesService);
  private timer: ReturnType<typeof setInterval> | null = null;

  readonly isBranch = computed(() => this.features.init()?.deployment === 'branch');
  private readonly latest = signal<BranchServerView | null>(null);
  /** The server's own account: what `/init` said, then every fifteen seconds. */
  readonly view = computed(() => this.latest() ?? this.features.init()?.branch ?? null);

  /** Starts asking while `destroyRef`'s owner lives. */
  watch(destroyRef: DestroyRef): void {
    if (this.timer) return;
    const ask = () => {
      if (!this.isBranch()) return;
      this.api.status().subscribe({ next: (view) => this.latest.set(view), error: () => undefined });
    };
    ask();
    this.timer = setInterval(ask, LOOK_EVERY_MS);
    destroyRef.onDestroy(() => {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    });
  }
}
