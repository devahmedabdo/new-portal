import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { ModalService, provideModal } from '@space/ui-modal';
import { Alert, Badge, Btn, Card, Column, Kpi, Loading, Table } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { StockLotsApi } from '../data-access/stock.api';
import { LotLabelsModal } from './lot-labels-modal';
import { MoneyPipe } from '../../../shared/money.pipe';
import {
  formatQuantity,
  LotTrace,
  movementTone,
  qcTone,
  StockLotRow,
} from '../data-access/stock.models';

/**
 * The trace (`/inventory/stock-lots/:id/trace`) — where a lot came from and what
 * came out of it.
 *
 * ## One hop per request, and the screen walks the chain
 *
 * `GET /stock-lots/:id/trace` returns the lot, its direct parents, its direct
 * children and its own movements — deliberately not the whole tree. A
 * pathological ancestry (a reel slit from a reel slit from a reel) would
 * otherwise turn one request into unbounded server recursion.
 *
 * So a parent or child here is a LINK to its own trace. Clicking one navigates,
 * and because the route param is read from `ActivatedRoute.paramMap` rather than
 * a snapshot, the component is reused and the page simply reloads on the new id.
 * A snapshot here would show the first lot forever while the URL said another —
 * exactly the bug that made two accounting screens render blank.
 *
 * ## Both directions matter, and for different questions
 *
 * - **Backward** (parents): this customer reel came from which jumbo, which came
 *   from which pulping batch, which came from which delivery of recovered paper.
 *   The question after a complaint.
 * - **Forward** (children): this suspect delivery went into which batches, which
 *   became which reels, which shipped to whom. The question that decides a
 *   recall's scope.
 *
 * The layout puts ancestors above and descendants below the lot itself, so the
 * direction of time is the direction of the page.
 */
@Component({
  selector: 'app-lot-trace-page',
  templateUrl: './lot-trace-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    NgTemplateOutlet,
    TranslocoDirective,
    RouterLink,
    LocalizedPipe,
    Btn,
    Badge,
    Alert,
    Card,
    Kpi,
    Table,
    Column,
    Loading,
    MoneyPipe,
  ],
  providers: [...provideModal()],
})
export class LotTracePage {
  protected readonly quantity = formatQuantity;
  protected readonly qcTone = qcTone;
  protected readonly movementTone = movementTone;

  private readonly api = inject(StockLotsApi);
  private readonly modalService = inject(ModalService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(false);
  protected readonly trace = signal<LotTrace | null>(null);
  protected readonly error = signal<string | null>(null);

  protected readonly lot = computed(() => this.trace()?.lot ?? null);
  protected readonly parents = computed(() => this.trace()?.parents ?? []);
  protected readonly children = computed(() => this.trace()?.children ?? []);
  protected readonly movements = computed(() => this.trace()?.movements ?? []);

  /**
   * Labels for a set of lots — the focused reel, or the whole downstream hop.
   *
   * Same dialog as the register and the cutting order, so the preview, the copy
   * count and the clamp have one implementation rather than three.
   */
  protected printLabels(lots: StockLotRow[]): void {
    if (!lots.length) return;
    this.modalService.open(LotLabelsModal, { data: { lots } }, 'top');
  }

  /** Nothing above and nothing below: a lot with no recorded ancestry either way. */
  protected readonly isIsolated = computed(
    () => !this.parents().length && !this.children().length,
  );

  constructor() {
    // `paramMap`, not `snapshot`: a parent link navigates to this same route, so
    // the component is reused and only the id changes.
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const id = params.get('id');
        if (id) this.load(id);
      });
  }

  private load(id: ObjectId): void {
    this.loading.set(true);
    this.error.set(null);

    this.api
      .trace(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (trace) => {
          this.trace.set(trace);
          this.loading.set(false);
        },
        error: () => {
          this.trace.set(null);
          this.loading.set(false);
          this.error.set('factory.lotTrace.loadFailed');
        },
      });
  }

  /** Walks one hop, in either direction. */
  protected walk(lot: StockLotRow): void {
    void this.router.navigate(['/inventory/stock-lots', lot._id, 'trace']);
  }

  /**
   * The measured actuals, one string each — what QC compares against the item's
   * spec, and what somebody looking a reel up is usually looking it up BY.
   *
   * Chips on the focused lot, joined into a line on a hop card: one source, so
   * a measurement added here appears in both rather than in whichever template
   * was remembered.
   */
  protected measurements(lot: StockLotRow): string[] {
    const measured = lot.measured;
    if (!measured) return [];

    const parts: string[] = [];
    if (measured.grade) parts.push(measured.grade);
    if (measured.gsm) parts.push(`${measured.gsm} g/m²`);
    if (measured.width) parts.push(`${measured.width} mm`);
    // `!= null` and not a truthiness check: 0% moisture is a measurement.
    if (measured.moisture != null) parts.push(`${measured.moisture}%`);
    return parts;
  }

  /** A one-line summary of a lot's actuals, for a hop card. */
  protected summary(lot: StockLotRow): string {
    return this.measurements(lot).join(' · ');
  }
}
