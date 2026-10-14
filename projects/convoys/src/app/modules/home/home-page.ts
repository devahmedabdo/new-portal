import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalService } from '@space/ui-modal';
import { Badge, Btn, Card, Icon } from '@space/ui';

import { ConvoysStore } from '../../core/data/convoys.store';
import { convoyTotals, testBreakdown, visitTotals } from '../../core/data/money';
import { TestsStore } from '../../core/data/tests.store';
import { VisitsStore } from '../../core/data/visits.store';
import { PwaService } from '../../core/pwa/pwa.service';
import { MoneyPipe } from '../../shared/money.pipe';
import { StatTile } from '../../shared/stat-tile';
import { StatusBadge } from '../../shared/status-badge';
import { ConvoyFormModal } from '../convoys/convoy-form-modal';

/**
 * Home (`/`) — the convoy at a glance.
 *
 * The old app opened straight onto the registration form, which is defensible
 * during a convoy and useless before or after one. This is the answer to "how
 * are we doing": the money, the delivery backlog, who was registered last, and
 * what is being ordered most.
 *
 * Everything is derived from the same `money.ts` functions the accounts screen
 * and the printed report use, so the three cannot disagree.
 */
@Component({
  selector: 'app-home-page',
  templateUrl: './home-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    Card,
    Btn,
    Badge,
    Icon,
    MoneyPipe,
    StatTile,
    StatusBadge,
  ],
})
export class HomePage {
  private readonly visits = inject(VisitsStore);
  private readonly convoys = inject(ConvoysStore);
  private readonly tests = inject(TestsStore);
  private readonly modals = inject(ModalService);

  protected readonly pwa = inject(PwaService);

  protected readonly convoy = this.convoys.active;
  protected readonly rows = this.visits.current;
  protected readonly catalogueSize = computed(() => this.tests.active().length);

  protected readonly totals = computed(() => convoyTotals(this.rows()));

  /** The five most recent registrations, with their money worked out. */
  protected readonly recent = computed(() =>
    this.rows()
      .slice(0, 5)
      .map((visit) => ({ visit, totals: visitTotals(visit) })),
  );

  protected readonly topTests = computed(() => testBreakdown(this.rows()).slice(0, 5));

  protected createConvoy(): void {
    this.modals.open(ConvoyFormModal, { data: { value: 'new' } }, 'top');
  }

  protected async install(): Promise<void> {
    await this.pwa.install();
  }
}
