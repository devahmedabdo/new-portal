import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ModalShell } from '@space-ui/modal';
import { Badge, Btn, Loading, ToastService } from '@space-ui/ui';

import { PERM } from '../../core/permissions/perm-keys';
import { SalesApi } from './data-access/sales.api';
import {
  ApiName,
  REQUEST_STATUS,
  SalesRequestDetail,
  SalesRequestLimit,
  SalesRequestRow,
  flattenRequest,
} from './data-access/sales.models';

/** One add-on line, ready to render. */
interface AddOn {
  key: string;
  name?: ApiName;
  count: number;
  amount: number;
}

/**
 * `limits` keyed by feature id, from whichever form it arrived in.
 *
 * The payload sends a map keyed by module; an array is tolerated because the
 * response shape has not been pinned down and either is cheap to accept.
 */
function limitsById(raw: SalesRequestDetail['limits']): Map<string, SalesRequestLimit> {
  const entries = Array.isArray(raw) ? raw : Object.values(raw ?? {});
  return new Map(
    entries.filter(Boolean).map((limit) => [String(limit.id), limit] as const),
  );
}

export interface CertifyRequestData {
  row: SalesRequestRow;
}

/**
 * Review a signup request, then approve it (اعتماد).
 *
 * Approving is what lets a client activate and start being billed, so this
 * replaced a bare yes/no confirm: the list row carries five columns, and the
 * things worth checking before approving — which plan, what total, whether the
 * money was collected, whether a receipt is attached — are none of them. The
 * request is re-fetched rather than read off the row for the same reason.
 */
@Component({
  selector: 'app-certify-request-modal',
  templateUrl: './certify-request-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    LocalizedPipe,
    ModalShell,
    Btn,
    Badge,
    Loading,
    HasPermDirective,
  ],
})
export class CertifyRequestModal {
  protected readonly PERM = PERM;
  private readonly request = signal<SalesRequestRow | null>(null);

  /**
   * The request with `data` folded into the top level.
   *
   * The list row and the detail response put the same fields in different
   * places — the row has no `data` at all, the detail keeps the submitted
   * payload inside it — so the template reads this instead of picking a level
   * and being wrong for one of the two.
   */
  protected readonly detail = computed<SalesRequestDetail | null>(() => {
    const row = this.request();
    return row ? flattenRequest(row) : null;
  });
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly certifying = signal(false);

  private readonly api = inject(SalesApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly data = inject<CertifyRequestData>(DIALOG_DATA);

  /** Only a request still awaiting approval can be approved. */
  protected readonly pending = this.data.row.status === REQUEST_STATUS.awaitingApproval;

  constructor() {
    this.api
      .get(this.data.row.uuid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (request) => {
          // The row is the fallback rather than the source: it has the client
          // block and the status, which is enough to render something useful
          // if the detail call is the thing that failed.
          this.request.set(request ?? this.data.row);
          this.loading.set(false);
        },
        error: () => {
          this.request.set(this.data.row);
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  /**
   * The plan's add-ons, with what this request took of each.
   *
   * The plan is the source of the list, because it is the only thing that
   * carries names — `limits` records id, count and amount and nothing a person
   * can read. Counts come from `limits` where it is present and from the
   * feature itself otherwise, since which of the two the detail response fills
   * in has not been pinned down.
   *
   * Every feature is listed, not only the bought ones: on an approval screen
   * "KDS: 0" is information, not noise. When the plan comes back without its
   * features there is nothing to name, so it falls back to the recorded lines
   * and shows only those with a count.
   */
  protected readonly addOns = computed<AddOn[]>(() => {
    const req = this.detail();
    if (!req) return [];

    const limits = limitsById(req.limits);
    const features = req.plan?.features ?? [];

    if (features.length) {
      return features.map((feature) => {
        const limit = limits.get(String(feature.id));
        return {
          key: String(feature.module ?? feature.id),
          name: feature.name,
          count: Number(limit?.count ?? feature.selectedCounter ?? 0),
          amount: Number(limit?.amount ?? feature.extra_price ?? 0),
        };
      });
    }

    return [...limits].map(([key, limit]) => ({
      key,
      count: Number(limit.count ?? 0),
      amount: Number(limit.amount ?? 0),
    })).filter((line) => line.count > 0);
  });

  /** `is_paid` comes back as a boolean from some endpoints and 0/1 from others. */
  protected get isPaid(): boolean {
    return Boolean(Number(this.detail()?.is_paid ?? 0));
  }

  protected certify(): void {
    if (this.certifying()) return;
    this.certifying.set(true);

    this.api
      .certify(this.data.row.uuid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.certifying.set(false);
          this.toaster.show({
            message: this.transloco.translate('hd.sales.certified'),
            icon: 'circle-check',
            type: 'success',
          });
          this.dialogRef.close(true);
        },
        error: () => this.certifying.set(false),
      });
  }

  protected close(): void {
    this.dialogRef.close(false);
  }
}
