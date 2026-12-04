import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn } from '@space/ui';

import { DesktopService, canKeepCopy } from '../desktop/desktop';
import { BLOCK_LOW, CopyStatusService, CopyView, LEASE_LOW_HOURS } from './branch-copy';

type Tone = 'warning' | 'primary' | 'success' | 'neutral';

/**
 * Over every screen of a BRANCH COPY (D37): that this is the branch's copy,
 * and what it is doing — working without the internet with N changes waiting,
 * sending them now the internet is back, or all sent — with *Back online*
 * once the cloud answers (the desktop app's bridge: the copy sends what is
 * left, then the window shows the laboratory online). While cut off it says
 * how long the copy may still work on its own — a week from its last contact
 * with the cloud — and, once that is over or another PC keeps the branch's
 * copy, that it takes no new work. Silent anywhere else.
 */
@Component({
  selector: 'app-copy-banner',
  imports: [TranslocoDirective, Alert, Btn],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (status.isCopy() && status.view(); as v) {
      <ng-container *transloco="let t">
        <sa-alert [color]="tone()" class="mb-4 block" data-copy-banner [attr.data-phase]="v.phase">
          <div class="flex w-full flex-wrap items-center justify-between gap-3">
            <div class="grid gap-1">
              <strong>{{ t(line().title) }}</strong>
              <span class="text-sm">{{ t(line().detail, line().params) }}</span>
              @if (leaseNote(); as note) {
                <span class="text-sm" [class.font-medium]="note.low" data-copy-lease [attr.data-low]="note.low">{{ t(note.key, { until: note.until }) }}</span>
              }
              @for (low of lowBlocks(); track low.kind) {
                <span class="text-sm font-medium" data-copy-blocks-low>{{ t('lis.copy.banner.blocksLow', { kind: t('lis.copy.kinds.' + low.kind), left: low.left }) }}</span>
              }
              @if (message()) {
                <span class="text-sm font-medium" data-copy-not-yet>{{ message() }}</span>
              }
            </div>
            @if (canReturn()) {
              <sa-btn variant="primary" icon="cloud-upload" [loading]="returning()" (clicked)="backOnline()" data-copy-back-online>{{ t('lis.copy.banner.backOnline') }}</sa-btn>
            }
          </div>
        </sa-alert>
      </ng-container>
    }
  `,
})
export class CopyBanner {
  protected readonly status = inject(CopyStatusService);
  private readonly transloco = inject(TranslocoService);
  private readonly bridge = inject(DesktopService).bridge;
  protected readonly returning = signal(false);
  protected readonly message = signal('');

  constructor() {
    this.status.watch(inject(DestroyRef));
  }

  /** What to say, in one headline and one line. */
  protected readonly line = computed<{ title: string; detail: string; params: Record<string, unknown>; tone: Tone }>(() => {
    const v = this.status.view();
    if (!v) return { title: '', detail: '', params: {}, tone: 'neutral' };
    const count = v.pending;
    if (v.phase === 'removed' || v.removed) {
      return { title: 'lis.copy.banner.removed', detail: v.removed?.reason === 'replaced' ? 'lis.copy.banner.replacedHint' : 'lis.copy.banner.removedHint', params: { count }, tone: 'warning' };
    }
    if (v.phase === 'local') {
      if (!v.cloud.reachable) {
        const refused = leaseRefusal(v);
        if (refused) return { title: 'lis.copy.banner.leaseOver', detail: 'lis.copy.banner.lease.' + refused, params: { count }, tone: 'warning' };
        return { title: 'lis.copy.banner.offline', detail: count ? 'lis.copy.banner.waiting' : 'lis.copy.banner.nothingWaiting', params: { count }, tone: 'warning' };
      }
      return count
        ? { title: 'lis.copy.banner.back', detail: 'lis.copy.banner.sending', params: { count }, tone: 'primary' }
        : { title: 'lis.copy.banner.back', detail: 'lis.copy.banner.allSent', params: {}, tone: 'success' };
    }
    if (v.phase === 'following') return { title: 'lis.copy.banner.following', detail: 'lis.copy.banner.followingHint', params: {}, tone: 'primary' };
    const snap = v.snapshot;
    return { title: 'lis.copy.banner.taking', detail: 'lis.copy.banner.takingHint', params: { done: snap?.done ?? 0, total: snap?.total ?? 0 }, tone: 'neutral' };
  });
  protected readonly tone = computed(() => this.line().tone);

  /** Until when the copy may still take work on its own, while it does — said louder in its last day. */
  protected readonly leaseNote = computed(() => {
    const v = this.status.view();
    const until = v?.lease?.state === 'valid' ? v.lease.until : null;
    if (!v || v.phase !== 'local' || v.cloud.reachable || v.removed || !until) return null;
    const low = new Date(until).getTime() - Date.now() < LEASE_LOW_HOURS * 3600_000;
    const lang = this.transloco.getActiveLang() === 'en' ? 'en-GB' : 'ar-EG';
    const text = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(until));
    return { key: low ? 'lis.copy.banner.leaseLow' : 'lis.copy.banner.leaseUntil', until: text, low };
  });

  /** Kinds of code running out while the branch is still cut off: bring the internet back while there is room. */
  protected readonly lowBlocks = computed(() => {
    const v = this.status.view();
    if (!v || v.phase !== 'local') return [];
    return ['visits', 'patients', 'invoices']
      .map((kind) => ({ kind, left: v.blocks?.[kind] ?? 0 }))
      .filter((row) => row.left < BLOCK_LOW);
  });

  /** In the desktop app, once the cloud answers this copy. */
  protected readonly canReturn = computed(() => canKeepCopy(this.bridge) && !!this.status.view()?.cloud.reachable);

  protected async backOnline(): Promise<void> {
    if (!canKeepCopy(this.bridge)) return;
    this.returning.set(true);
    this.message.set('');
    try {
      const result = await this.bridge.returnToCloud();
      // On success the window leaves this page for the laboratory online.
      if (!result.ok) {
        const reason = ['unreachable', 'pending'].includes(result.reason ?? '') ? result.reason : 'other';
        this.message.set(this.transloco.translate(`lis.copy.banner.notYet.${reason}`, { count: result.pending ?? 0 }));
      }
    } finally {
      this.returning.set(false);
    }
  }
}

/** Why a copy cut off takes no new work, as `lis.copy.banner.lease.*` words it; null while it may. */
function leaseRefusal(v: CopyView): 'expired' | 'missing' | 'clock' | 'plan' | null {
  const state = v.lease?.state;
  if (!state || state === 'valid') return null;
  if (state === 'clock') return 'clock';
  if (state === 'read-only' || state === 'suspended') return 'plan';
  return state === 'expired' ? 'expired' : 'missing';
}
