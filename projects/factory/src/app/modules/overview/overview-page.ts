import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LangService, localize } from '@space/core-translate';
import { Btn, Color, Kpi } from '@space/ui';
import { catchError, of } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { ObjectId } from '../../core/models/erp.models';
import { PERM } from '../../core/permissions/perm-keys';
import { Chart } from '../../shared/chart/chart';
import { ChartData } from '../../shared/chart/chart.models';
import { categoryText, lineName, productionLineNames } from '../dashboards/data-access/chart-labels';
import { DashboardsApi } from '../dashboards/data-access/dashboards.api';
import { FactoryOverview, OverviewChart } from '../dashboards/data-access/dashboards.models';
import { DecimalPipe } from '@angular/common';

/** One headline number on the overview. */
interface Tile {
  key: string;
  labelKey: string;
  icon: string;
  /** Tone behind the icon only — the number itself stays ink at every colour. */
  color: Color;
  value: number | null;
  link: string;
}

/**
 * The ERP's landing page.
 *
 * ## One request, and why it used to be eight
 *
 * The counts come from `GET /dashboards/overview`. They used to come from the
 * list endpoints themselves — one page of one row each, read off
 * `pagination.total` — which kept the payload small but paid for eight round
 * trips, and fetched eight rows only to throw them away.
 *
 * The endpoint that replaced them is still not a "god" endpoint: it declares no
 * permissions and reports them per key, so a role lacking `erp_roles:view` gets
 * `{ value: null, permitted: false }` for that one tile and a 200 for the rest.
 * The old behaviour — a dash, never an error page — is preserved exactly; what
 * changed is where the check happens.
 *
 * **`null` is not zero.** A tile the reader may not see shows a dash; a tile
 * that is genuinely empty shows `0`. `sa-kpi` already draws that distinction,
 * and conflating them would put a confident zero where a question belongs.
 *
 * ## The operational tiles lead, and the master-data counts trail
 *
 * The foundation counts (items, warehouses, staff) are interesting occasionally.
 * What somebody opening this page at seven in the morning wants is whether
 * anything is broken: **machines down right now**, reels waiting on the
 * laboratory, orders running, deliveries expected. Those come first, and they
 * are the only tiles that ever carry a colour that means something.
 *
 * **"Machines down now" is red when it is non-zero and neutral when it is
 * zero** — the one tile on this page whose tone is a fact rather than
 * decoration. Every other tile's colour is a category, which is why a count of
 * zero items is not red: nothing is wrong with a factory that has not keyed its
 * catalogue yet.
 *
 * The deeper questions — yield, waste, customer margin — are the DASHBOARDS,
 * not this page. This one answers "how is today going"; that one answers a
 * question somebody came with.
 */
@Component({
  selector: 'app-overview-page',
  templateUrl: './overview-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, Kpi, Btn, HasPermDirective, Chart],
providers:[
  DecimalPipe
]
})
export class OverviewPage {
  protected readonly PERM = PERM;

  private readonly dashboards = inject(DashboardsApi);
  private readonly permissions = inject(PermissionsService);
  private readonly auth = inject(AuthService);
  private readonly lang = inject(LangService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly tiles = signal<Tile[]>([]);

  /** The two chart blocks as the endpoint sent them. */
  private readonly productionBlock = signal<OverviewChart | null>(null);
  private readonly wasteBlock = signal<OverviewChart | null>(null);
  private readonly lineNames = productionLineNames();

  /**
   * The two charts, named.
   *
   * The server sends the shape `<app-chart>` reads except for the categories:
   * a line arrives as its id and a waste type as its `{ ar, en }` name, which
   * drew a hex string under the column and `[object Object]` beside every bar.
   * Both are named here. Switching language reloads the app, so the lookup's
   * labels are always in the language on screen. `wasteByType` arrives
   * worst-first, which the chart must not re-sort.
   */
  protected readonly productionChart = computed<ChartData | null>(() => {
    const block = this.productionBlock();
    if (!block?.categories?.length) return null;
    const unassigned = this.transloco.translate('factory.dashboards.unassignedLine');
    const names = this.lineNames();
    return {
      categories: block.categories.map((id) => lineName(names, id as ObjectId, unassigned)),
      series: this.seriesNamed(block, 'factory.dashboards.fields.produced'),
    };
  });

  protected readonly wasteChart = computed<ChartData | null>(() => {
    const block = this.wasteBlock();
    const lang = this.lang.lang();
    if (!block?.categories?.length) return null;
    return {
      categories: block.categories.map((name) => categoryText(name, lang)),
      series: this.seriesNamed(block, 'factory.dashboards.fields.totalWaste'),
    };
  });

  /** The server names its one series `produced` / `quantity` — a key, not copy. */
  private seriesNamed(block: OverviewChart, key: string): ChartData['series'] {
    return block.series.map((series) => ({ ...series, name: this.transloco.translate(key) }));
  }

  protected readonly userName = computed(() => {
    const user = this.auth.user();
    if (!user) return '';
    return localize(user.name, this.lang.lang()) || user.username;
  });

  constructor() {
    this.load();
  }

  /**
   * One request for the whole page.
   *
   * ## Why the failure path is a shrug and not an error
   *
   * A landing page that renders an error banner because one aggregate could not
   * be computed is a landing page people stop trusting. `catchError` yields
   * `null`, the tiles stay empty, and the quick actions below still work — the
   * same degradation the eight-call version had, arrived at in one place
   * instead of eight.
   *
   * ## The window is only for the charts
   *
   * The counts are "right now" and take none; the endpoint requires both ends
   * anyway, as every dashboard here does, because a window nobody chose gives a
   * different answer each time the same figure is checked.
   */
  private load(): void {
    const to = new Date();
    const from = new Date(to);
    from.setDate(from.getDate() - 30);

    this.dashboards
      .overview({ from: from.toISOString(), to: to.toISOString() })
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((overview) => {
        this.loading.set(false);
        if (!overview) return;

        this.tiles.set(this.tilesFrom(overview));
        this.productionBlock.set(overview.charts.productionByLine);
        this.wasteBlock.set(overview.charts.wasteByType);
      });
  }

  /**
   * The eight tiles, in the order somebody at seven in the morning wants them.
   *
   * Declared HERE and not on the server, deliberately: which tiles exist, what
   * they are called and where they link is a screen's business, and moving it
   * into the response would make the endpoint a second source of truth for the
   * layout. The server sends numbers.
   *
   * `count.value` is passed through untouched — `null` for a figure the caller
   * may not see, `0` for one that is genuinely empty. `sa-kpi` renders the
   * first as a dash and the second as a zero, which is the distinction the
   * whole `{ value, permitted }` shape exists to preserve.
   */
  private tilesFrom(overview: FactoryOverview): Tile[] {
    const c = overview.counts;

    return [
      {
        // The one tile whose colour is a FACT: red while anything is stopped,
        // neutral when nothing is. Every other tile's tone is a category,
        // which is why a count of zero elsewhere is not alarming.
        key: 'down',
        labelKey: 'factory.overview.machinesDown',
        icon: 'pause',
        color: c.machinesDown.value ? 'error' : 'neutral',
        value: c.machinesDown.value,
        link: '/maintenance/downtime-events',
      },
      {
        key: 'pendingQc',
        labelKey: 'factory.overview.pendingQc',
        icon: 'flask',
        color: 'warning',
        value: c.pendingQc.value,
        link: '/inventory/stock-lots',
      },
      {
        key: 'runningOrders',
        labelKey: 'factory.overview.runningOrders',
        icon: 'workflow',
        color: 'primary',
        value: c.runningOrders.value,
        link: '/production/production-orders',
      },
      {
        key: 'expectedDeliveries',
        labelKey: 'factory.overview.expectedDeliveries',
        icon: 'shipping-truck',
        color: 'secondary',
        value: c.expectedDeliveries.value,
        link: '/purchasing/purchase-orders',
      },
      {
        key: 'items',
        labelKey: 'factory.overview.items',
        icon: 'cube',
        color: 'primary',
        value: c.items.value,
        link: '/inventory/items',
      },
      {
        key: 'warehouses',
        labelKey: 'factory.overview.warehouses',
        icon: 'warehouse',
        color: 'success',
        value: c.warehouses.value,
        link: '/inventory/warehouses',
      },
      {
        key: 'users',
        labelKey: 'factory.overview.users',
        icon: 'users',
        color: 'secondary',
        value: c.users.value,
        link: '/users',
      },
      {
        key: 'roles',
        labelKey: 'factory.overview.roles',
        icon: 'lock-password',
        color: 'warning',
        value: c.roles.value,
        link: '/roles',
      },
    ];
  }
}
