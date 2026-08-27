import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService, ModalService, provideModal } from '@space-ui/modal';
import { Badge, Btn, Color, ToastService } from '@space-ui/ui';
import { DataTable, Toolbar, injectDataTable, provideDataTable } from '@space-ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { CertifyRequestModal } from './certify-request-modal';
import { ResendEmailModal } from './resend-email-modal';
import { SalesApi } from './data-access/sales.api';
import { REQUEST_STATUS, SalesRequestRow } from './data-access/sales.models';

/**
 * Sales (`/sales`) — the pipeline of signup requests.
 *
 * A request is a workflow, not a record: it is raised, approved (اعتماد), and
 * then the client activates. So the row actions are verbs, and there is no
 * edit — a wrong request is cancelled and raised again, which is the only
 * thing the API supports.
 */
@Component({
  selector: 'app-sales-page',
  templateUrl: './sales-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    LocalizedPipe,
    Toolbar,
    DataTable,
    Btn,
    Badge,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<SalesRequestRow>({
      fetch: (query) => inject(SalesApi).list(query),
      headerKeys: [
        { key: 'name', labelKey: 'hd.sales.fields.client', fixed: true },
        { key: 'activity', labelKey: 'hd.sales.fields.activity' },
        { key: 'phone', labelKey: 'hd.sales.fields.phone' },
        { key: 'createdAt', labelKey: 'hd.sales.fields.registeredAt' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions' },
      ],
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.sales.emptyTitle',
          descriptionKey: 'hd.sales.emptyHint',
        },
      },
    }),
  ],
})
export class SalesPage {
  protected readonly PERM = PERM;
  protected readonly STATUS = REQUEST_STATUS;

  private readonly api = inject(SalesApi);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly router = inject(Router);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly store = injectDataTable<SalesRequestRow>();
  private readonly destroyRef = inject(DestroyRef);

  protected statusColor(status: number): Color {
    return status === REQUEST_STATUS.awaitingApproval ? 'warning' : 'success';
  }

  protected add(): void {
    void this.router.navigate(['/sales/new']);
  }

  /**
   * Opens the request — from a row click, or from the اعتماد button.
   *
   * Approving is what lets a client activate and start being billed, and the
   * five columns on the row say nothing about the plan, the total, or whether
   * the money was collected. The modal fetches the request and approves from
   * there, so the decision is made against the whole thing; on an already
   * approved request it is just the detail view.
   *
   * Bound to the table's `(rowClick)` output rather than declared as
   * `onRowClick`, so the row and the button share this one implementation
   * instead of the provider holding a second copy of it.
   */
  protected review(row: SalesRequestRow): void {
    this.modals
      .open(CertifyRequestModal, { data: { row } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((certified) => {
        if (certified) this.store.revalidate();
      });
  }

  protected cancel(row: SalesRequestRow): void {
    void this.confirm
      .ask({
        titleKey: 'hd.sales.cancelTitle',
        messageKey: 'hd.sales.cancelMessage',
        color: 'error',
        action: () => this.api.cancel(row.uuid),
      })
      .then((ok) => {
        if (!ok) return;
        this.announce('hd.sales.cancelled', 'x', 'error');
      });
  }

  protected resend(row: SalesRequestRow): void {
    this.modals
      .open(ResendEmailModal, { data: { row } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((sent) => {
        if (sent) this.store.revalidate();
      });
  }

  /**
   * Say it happened and refresh the list.
   *
   * The request itself is the confirm dialog's job now — it holds the wait so
   * the button can spin — leaving only the aftermath here.
   */
  private announce(messageKey: string, icon: string, type: 'success' | 'error'): void {
    this.toaster.show({
      message: this.transloco.translate(messageKey),
      icon,
      type,
      // A red toast over a message saying it worked would otherwise be headed
      // 'an error occurred', which is the default for the error type. This one
      // covers cancelling as well as deleting, so the header stays neutral.
      ...(type === 'error' ? { header: this.transloco.translate('common.done') } : {}),
    });
    this.store.revalidate();
  }
}
