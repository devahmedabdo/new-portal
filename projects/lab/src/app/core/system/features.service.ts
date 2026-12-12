import { computed, inject, Injectable, Injector, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Subscription } from 'rxjs';
import { LocalizedText } from '@space/core-translate';
import { ToastService } from '@space/ui';
import { ApiService } from '../services/api.service';
import type { CopyView } from '../copy/branch-copy';
import type { BranchServerView } from '../copy/branch-server';

/**
 * Plan feature codes (API guide section 15.2, backend `Feature` enum). The only
 * place the raw strings appear, as `PERM` is for permissions.
 *
 * A feature is not a permission: a permission asks "may THIS USER do it" and is
 * set by the lab's own administrator (403); a feature asks "does THIS LAB'S PLAN
 * include it" and is set by billing (402). Both must pass — so a screen gated on
 * a feature is also gated on its permission, never instead of it.
 */
export const FEATURE = {
  labsCore: 'labs.core',
  labsResults: 'labs.results',
  labsCriticalAlerts: 'labs.criticalAlerts',
  labsReports: 'labs.reports',

  accountingInvoices: 'accounting.invoices',
  accountingInsurance: 'accounting.insurance',
  accountingDailyClosing: 'accounting.dailyClosing',

  opsBranches: 'ops.branches',
  opsExport: 'ops.export',
  opsBulkImport: 'ops.bulkImport',
  opsCatalogueImport: 'ops.catalogueImport',
  opsActivityLog: 'ops.activityLog',

  /** Linking the lab's WhatsApp number and sending results over it. */
  whatsapp: 'integrations.whatsapp',
  sms: 'integrations.sms',
  api: 'integrations.api',
  instruments: 'integrations.instruments',
  /** Space Link (D38): an offline laboratory reached from phones — and from its branch servers (D40). */
  link: 'integrations.link',
} as const;

export type FeatureCode = (typeof FEATURE)[keyof typeof FEATURE];

/** What `/init` says this server is. */
export type Deployment = 'cloud' | 'offline' | 'copy' | 'branch';

/** `subscription.status` on `/init`. */
export type SubscriptionStatus = 'trial' | 'active' | 'grace' | 'expired' | 'suspended';

/**
 * `GET /init` (API guide section 15.1) — the shell's bootstrap call. Typed as
 * far as the dashboard reads it; every block is optional because a lab with no
 * subscription row answers with less.
 */
export interface InitResponse {
  /**
   * 'offline': a laboratory's own server, licensed instead of subscribed.
   * 'copy': an online laboratory's BRANCH COPY on one of its PCs (D37) —
   * read-only while the cloud answers, the day's work while the branch works on it.
   * 'branch': an offline laboratory's BRANCH SERVER (D40) — it works on its own
   * and syncs with its main server in the background.
   */
  deployment?: Deployment;
  /** On a branch copy: how it stands (`GET /copy`). */
  copy?: CopyView;
  /** On a branch server: how it syncs (`GET /branch`). */
  branch?: BranchServerView;
  tenant?: {
    _id: string;
    name: LocalizedText;
    code: string;
    logo?: string | null;
    isActive?: boolean;
  } | null;
  subscription?: {
    plan: { code: string; name: LocalizedText } | null;
    status: SubscriptionStatus;
    startsAt?: string | null;
    endsAt?: string | null;
    /** Null when unlimited. */
    daysRemaining: number | null;
    /** True → every write answers 402; reads keep working. */
    isReadOnly: boolean;
  } | null;
  /** A MAP: a code that is absent is not in the plan. There is no `false`. */
  features?: Readonly<Record<string, boolean>>;
  /** Null on a quota means UNLIMITED — deliberately not 0. */
  limits?: Readonly<Record<string, number | null>>;
  counters?: Readonly<Record<string, number>>;
  branches?: readonly { _id: string; name: LocalizedText; code: string; isDefault?: boolean }[];
  /** Authoritative. Lab machines drift. */
  serverTime?: string;
}

/**
 * What this lab's plan includes, from `GET /init`.
 *
 * ## Optimistic until told otherwise
 *
 * `has()` answers TRUE before `/init` has answered, and for good if it fails.
 * That is deliberate: the server enforces every feature with 402 regardless of
 * what the UI drew, so a missing answer can only cost a button that is refused
 * when pressed — whereas hiding everything on a failed bootstrap would take the
 * WhatsApp menu, the send buttons and whatever else is gated away from a lab
 * that has paid for them, with nothing on screen saying why.
 *
 * `has()` reads a signal, so a `computed` over it — the sidebar — redraws the
 * moment `/init` arrives.
 *
 * Loaded once per session by `SystemInitService.load()` and dropped by its
 * `reset()`; nothing else should call `load()`.
 *
 * ## Kept current
 *
 * A plan changes under an open session — a package assigned in the portal, a
 * renewal paid, a suspension, an offline server's new licence. The server
 * enforces it at once; the screens used to learn of it only on a reload, so a
 * menu kept offering what the plan no longer had and hid what it now had.
 * `refresh()` asks again — on the server's `subscription.changed` nudge, when
 * the tab is looked at again, and after a 402 — and the menus redraw.
 */
@Injectable({ providedIn: 'root' })
export class FeaturesService {
  private readonly api = inject(ApiService);
  // Looked up only when a change is announced: everything that reads a feature
  // (the sidebar, guards, their specs) should not need translations to exist.
  private readonly injector = inject(Injector);
  private refreshing: Subscription | null = null;

  private readonly initState = signal<InitResponse | null>(null);
  private request: Subscription | null = null;

  /** The whole `/init` answer, or null until it arrives (and after a failure). */
  readonly init = this.initState.asReadonly();

  /** The plan's feature map, or null while unknown. Prefer `has()`. */
  readonly features = computed<Readonly<Record<string, boolean>> | null>(() => {
    const init = this.initState();
    return init ? (init.features ?? {}) : null;
  });

  /** `/init` has answered — `has()` is now the plan's answer, not the optimistic one. */
  readonly loaded = computed(() => this.initState() !== null);

  /** The subscription block, for a read-only banner; null while unknown. */
  readonly subscription = computed(() => this.initState()?.subscription ?? null);

  /** Does the lab's plan include `code`? TRUE while unknown — see the class note. */
  has(code: FeatureCode | string): boolean {
    const features = this.features();
    return features === null ? true : features[code] === true;
  }

  /** Every one of `codes` (an empty list passes). */
  hasAll(codes: readonly (FeatureCode | string)[]): boolean {
    return codes.every((code) => this.has(code));
  }

  /** Fetch `/init` once. A second call while one is in flight or answered is a no-op. */
  load(): void {
    if (this.initState() || (this.request && !this.request.closed)) return;
    this.request = this.api.get<InitResponse>('init').subscribe({
      next: (init) => this.initState.set(init ?? {}),
      // Stay optimistic. A failed request is closed, so a later load() retries.
      error: () => undefined,
    });
  }

  /**
   * Ask `/init` again: the plan may have changed. The current answer stands
   * until the new one arrives, one request at a time, and nothing happens before
   * the first load (that is `load()`'s, within a session). When what the lab
   * may do did change, a short notice says so — the menu just moved.
   */
  refresh(): void {
    const before = this.initState();
    if (!before || (this.refreshing && !this.refreshing.closed)) return;
    this.refreshing = this.api.get<InitResponse>('init').subscribe({
      next: (init) => {
        // A sign-out while it was on its way: the answer belongs to no session.
        if (!this.initState()) return;
        const after = init ?? {};
        this.initState.set(after);
        if (planChanged(before, after)) {
          const transloco = this.injector.get(TranslocoService);
          this.injector.get(ToastService).show({
            type: 'primary',
            icon: 'bell',
            header: transloco.translate('lis.plan.changedTitle'),
            message: transloco.translate('lis.plan.changed'),
          });
        }
      },
      error: () => undefined,
    });
  }

  /** The session ended: forget the plan, and drop an answer still on its way. */
  reset(): void {
    this.request?.unsubscribe();
    this.request = null;
    this.refreshing?.unsubscribe();
    this.refreshing = null;
    this.initState.set(null);
  }
}

/** What the lab may do, as one comparable string: its features, its status, read-only or not. */
function planKey(init: InitResponse): string {
  const features = Object.keys(init.features ?? {})
    .filter((code) => init.features?.[code])
    .sort()
    .join(',');
  const sub = init.subscription;
  return [features, sub?.plan?.code ?? '', sub?.status ?? '', sub?.isReadOnly ? 'ro' : 'rw'].join('|');
}

/** Did what the lab may do change between two `/init` answers? */
export function planChanged(before: InitResponse, after: InitResponse): boolean {
  return planKey(before) !== planKey(after);
}
