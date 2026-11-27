import { computed, inject, Injectable, signal } from '@angular/core';
import { LocalizedText } from '@space/core-translate';

import { AuthService } from '../auth/auth.service';
import { FeaturesService } from '../system/features.service';

/** A branch as the chip and the forms need it. */
export interface BranchRef {
  _id: string;
  name?: LocalizedText;
  code?: string;
}

/** What this device remembers, per laboratory. */
interface Stored {
  id: string;
  name?: LocalizedText;
  code?: string;
}

const KEY = (tenantId: string) => `space-lab-branch:${tenantId}`;

const valid = (value: unknown): value is Stored =>
  !!value && typeof (value as Stored).id === 'string' && /^[0-9a-f]{24}$/.test((value as Stored).id);

/**
 * The branch THIS DEVICE works in — the one a visit, an expense or a supplier
 * bill starts on, so nobody has to remember to pick it.
 *
 * A PC sits in one branch; the people at it move between branches. So the
 * choice belongs to the device, not the user: it is kept in this browser's
 * storage for this laboratory — on the desktop app, that is this PC's own
 * profile, whatever the laboratory's address (the cloud, its own server, the
 * LAN host); in a browser, this browser. Chosen once from the header's branch
 * chip, remembered after.
 *
 * In order:
 *   1. this device's choice — while it is still a branch this user may use
 *      (`/init`'s active branches, narrowed to the user's own when pinned);
 *   2. the only branch this user may use;
 *   3. none — the field stays empty and the chip asks for a choice.
 *
 * A convenience, not a boundary: the server refuses a branch outside the
 * user's own (`BranchAccess`) whatever a screen sends.
 */
@Injectable({ providedIn: 'root' })
export class CurrentBranchService {
  private readonly auth = inject(AuthService);
  private readonly features = inject(FeaturesService);

  /** Bumped when this device's choice changes, so the reads below run again. */
  private readonly changes = signal(0);
  /** Where a choice lives when the browser refuses storage: for this page only. */
  private readonly memory = new Map<string, Stored>();

  private readonly key = computed(() => {
    const tenant = this.auth.tenantInfo()?._id;
    return tenant ? KEY(String(tenant)) : null;
  });

  /** The user's pins; empty means the whole laboratory. */
  private readonly pins = computed(() => (this.auth.user()?.branchesIds ?? []).map(String));

  /** The branches this user may record on, or null until `/init` has answered. */
  readonly usable = computed<BranchRef[] | null>(() => {
    const branches = this.features.init()?.branches;
    if (!branches) return null;
    const pins = this.pins();
    const all = branches.map((b) => ({ _id: String(b._id), name: b.name, code: b.code }));
    return pins.length ? all.filter((b) => pins.includes(b._id)) : all;
  });

  /** This device's choice, as stored. */
  readonly chosen = computed<Stored | null>(() => {
    this.changes();
    const key = this.key();
    if (!key) return null;
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (valid(value)) return value;
    } catch {
      // Unreadable or refused: fall through to this page's memory.
    }
    return this.memory.get(key) ?? null;
  });

  readonly current = computed<BranchRef | null>(() => {
    const usable = this.usable();
    const chosen = this.chosen();
    const pins = this.pins();
    if (usable === null) {
      // Before /init: trust the device's choice, the server checks it anyway.
      if (chosen && (!pins.length || pins.includes(chosen.id))) return { _id: chosen.id, name: chosen.name, code: chosen.code };
      return pins.length === 1 ? { _id: pins[0] } : null;
    }
    if (chosen) {
      const branch = usable.find((b) => b._id === chosen.id);
      if (branch) return branch;
    }
    return usable.length === 1 ? usable[0] : null;
  });

  /** The id a new record starts on, or null. */
  readonly id = computed(() => this.current()?._id ?? null);

  /** More than one to choose from: the chip offers the choice. */
  readonly choosable = computed(() => (this.usable()?.length ?? 0) > 1);

  /** Remember `branch` as this device's, for this laboratory; null forgets it. */
  choose(branch: BranchRef | null): void {
    const key = this.key();
    if (!key) return;
    const stored: Stored | null = branch ? { id: branch._id, name: branch.name, code: branch.code } : null;
    if (stored) this.memory.set(key, stored);
    else this.memory.delete(key);
    try {
      if (stored) localStorage.setItem(key, JSON.stringify(stored));
      else localStorage.removeItem(key);
    } catch {
      // Storage refused (private mode): the choice lasts this page.
    }
    this.changes.update((n) => n + 1);
  }
}
