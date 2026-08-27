import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ModalService, provideModal } from '@space-ui/modal';
import { Badge, Btn, Card, Icon, Loading } from '@space-ui/ui';

import { deriveVisitStatus } from './data-access/visits.models';
import { PERM } from '../../core/permissions/perm-keys';
import { ObjectId } from '../../core/models/lis.models';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { MoneyPipe } from '../../shared/money/money.pipe';
import { ResultEntryModal } from '../results/result-entry-modal';
import { VisitsApi } from './data-access/visits.api';
import { VisitItem, VisitRow, canCollect, canEnterResult, visitPatient } from './data-access/visits.models';
import { CollectSampleModal } from './collect-sample-modal';

/**
 * One visit (`/visits/:id`) — the screen the lab actually works on.
 *
 * The visit record itself is read-only; every action happens on its ITEMS:
 * collect the sample (while `pending`), then enter results (once collected).
 * Item ids — not the visit id — address both of those endpoints.
 *
 * The header status is recomputed locally from the items after each action so
 * the page reflects the change without a second round trip; the next fetch
 * confirms it, because the backend derives it the same way.
 */
@Component({
  selector: 'app-visit-detail-page',
  templateUrl: './visit-detail-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Card,
    Btn,
    Icon,
    Badge,
    Loading,
    HasPermDirective,
    LocalizedPipe,
    DatePipe,
    MoneyPipe,
    StatusBadge,
  ],
  providers: [...provideModal()],
})
export class VisitDetailPage {
  protected readonly PERM = PERM;
  protected readonly canCollect = canCollect;
  protected readonly canEnterResult = canEnterResult;

  private readonly api = inject(VisitsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly modalService = inject(ModalService);

  protected readonly visit = signal<VisitRow | null>(null);
  protected readonly items = signal<VisitItem[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly patient = computed(() => visitPatient(this.visit()));

  /** Derived exactly as the backend derives it, from the loaded items. */
  protected readonly derivedStatus = computed(() => deriveVisitStatus(this.items()));

  /** Everything still waiting on a sample — what the collection desk needs. */
  protected readonly pendingCollection = computed(
    () => this.items().filter((item) => canCollect(item)).length,
  );

  private get id(): ObjectId {
    return this.route.snapshot.paramMap.get('id') ?? '';
  }

  constructor() {
    this.reload();
  }

  protected reload(): void {
    const id = this.id;
    if (!id) return;

    this.loading.set(true);
    this.error.set(null);

    this.api.get(id).subscribe({
      next: (visit) => this.visit.set(visit),
      error: (err: Error) => this.error.set(err.message),
    });

    this.api.items(id).subscribe({
      next: (items) => {
        this.items.set(items ?? []);
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      },
    });
  }

  /** Record sample collection — valid only while the item is `pending`. */
  protected collect(item: VisitItem): void {
    this.modalService
      .open(CollectSampleModal, { data: { item } }, 'top')
      .closed.subscribe((updated) => {
        if (updated) this.reload();
      });
  }

  /** Enter or amend the results for one test. */
  protected enterResult(item: VisitItem): void {
    this.modalService
      .open(ResultEntryModal, { data: { item } }, 'top')
      .closed.subscribe((saved) => {
        if (saved) this.reload();
      });
  }
}
