import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert } from '@space/ui';

import { BranchServerStatusService, BranchServerView } from './branch-server';

/** What the banner says, in one headline and one line — or nothing while the branch syncs as it should. */
export interface BranchBannerLine {
  title: string;
  detail: string;
  params: Record<string, unknown>;
  tone: 'warning' | 'error' | 'neutral';
}

/**
 * What a BRANCH SERVER's screens need to be told (D40), or null when it syncs
 * as it should — then the banner is silent: a branch works on its own at every
 * moment, and the sync is the background's business.
 *
 * @param since how to show a moment (the page's language)
 */
export function branchBannerLine(v: BranchServerView | null, since: (at: string) => string = (at) => at): BranchBannerLine | null {
  if (!v) return null;
  const count = v.pending;
  if (v.phase === 'removed' || v.removed) {
    return { title: 'lis.branchServer.banner.removed', detail: v.removed?.reason === 'replaced' ? 'lis.branchServer.banner.replacedHint' : 'lis.branchServer.banner.removedHint', params: {}, tone: 'warning' };
  }
  if (v.onItsOwn) return { title: 'lis.branchServer.banner.onItsOwn', detail: 'lis.branchServer.banner.onItsOwnHint', params: {}, tone: 'warning' };
  if (v.licence.state !== 'valid') return { title: 'lis.branchServer.banner.licence', detail: 'lis.branchServer.banner.licenceHint', params: { state: v.licence.state }, tone: 'error' };
  if (v.error?.reason === 'not-linked') return { title: 'lis.branchServer.banner.notLinked', detail: 'lis.branchServer.banner.notLinkedHint', params: {}, tone: 'warning' };
  if (v.main.unreachableSince) {
    return { title: 'lis.branchServer.banner.unreachable', detail: count ? 'lis.branchServer.banner.waiting' : 'lis.branchServer.banner.nothingWaiting', params: { count, since: since(v.main.unreachableSince) }, tone: 'warning' };
  }
  if (v.phase === 'snapshot' && v.snapshot?.again) {
    return { title: 'lis.branchServer.banner.again', detail: 'lis.branchServer.banner.againHint', params: { done: v.snapshot.done, total: v.snapshot.total }, tone: 'neutral' };
  }
  return null;
}

/**
 * Over every screen of an offline laboratory's BRANCH SERVER (D40): what it
 * needs a person to know — it cannot reach its main server (work goes on here,
 * N changes waiting), its Space Link ended (it works on its own, nothing is
 * synced), it is no longer linked with the main's Space Link, its licence is
 * not valid, or it was removed or replaced. Silent while it syncs, and
 * anywhere but a branch server.
 */
@Component({
  selector: 'app-branch-server-banner',
  imports: [TranslocoDirective, Alert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (status.isBranch() && line(); as l) {
      <ng-container *transloco="let t">
        <sa-alert [color]="l.tone" class="mb-4 block" data-branch-banner [attr.data-phase]="status.view()?.phase">
          <div class="grid gap-1">
            <strong>{{ t(l.title) }}</strong>
            <span class="text-sm">{{ t(l.detail, l.params) }}</span>
          </div>
        </sa-alert>
      </ng-container>
    }
  `,
})
export class BranchServerBanner {
  protected readonly status = inject(BranchServerStatusService);
  private readonly transloco = inject(TranslocoService);

  constructor() {
    this.status.watch(inject(DestroyRef));
  }

  protected readonly line = computed(() =>
    branchBannerLine(this.status.view(), (at) => {
      const lang = this.transloco.getActiveLang() === 'en' ? 'en-GB' : 'ar-EG';
      return new Intl.DateTimeFormat(lang, { weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(at));
    }),
  );
}
