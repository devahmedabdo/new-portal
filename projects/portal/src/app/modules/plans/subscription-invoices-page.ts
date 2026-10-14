import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Btn, Option, Select, ToastService } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { SubscriptionsApi } from './data-access/plans.api';
import { refOf, SubscriptionInvoiceRow } from './data-access/plans.models';

/**
 * Platform invoices (`/subscription-invoices`) — what the platform bills the
 * laboratories for their subscriptions.
 *
 * Deliberately NOT a lab's own `/invoices`, which bills a patient for a visit.
 * Conflating the two would put platform revenue inside a laboratory's own
 * accounting reports and daily closing.
 *
 * **Confirming a payment here is what actually moves a subscription period.** A
 * renewal on the tenant side only raises a PENDING invoice; nothing about the
 * lab's dates changes until an operator confirms it on this screen. That makes
 * confirm the single most consequential button in the portal, so it asks first
 * and says plainly what it will do — and it is irreversible: there is no
 * `unconfirm` endpoint, because un-moving a period a lab has already been
 * working inside is not a thing the backend can safely do.
 */
@Component({
  selector: 'app-subscription-invoices-page',
  templateUrl: './subscription-invoices-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<SubscriptionInvoiceRow>({
      fetch: (query) => inject(SubscriptionsApi).invoices(query),

      headerKeys: [
        { key: 'code', labelKey: 'portal.subscriptionInvoices.fields.code', fixed: true },
        { key: 'tenant', labelKey: 'portal.subscriptionInvoices.fields.tenant' },
        { key: 'plan', labelKey: 'portal.subscriptionInvoices.fields.plan', hideable: true },
        { key: 'period', labelKey: 'portal.subscriptionInvoices.fields.period' },
        { key: 'amount', labelKey: 'portal.subscriptionInvoices.fields.amount' },
        { key: 'paymentStatus', labelKey: 'portal.subscriptionInvoices.fields.paymentStatus' },
        { key: 'paidAt', labelKey: 'portal.subscriptionInvoices.fields.paidAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.subscriptionInvoices.searchPlaceholder' },
      filter: { active: true, columns: ['paymentStatus', 'period'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.subscriptionInvoices.emptyTitle',
          descriptionKey: 'portal.subscriptionInvoices.emptyHint',
        },
        filtered: {
          titleKey: 'portal.subscriptionInvoices.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class SubscriptionInvoicesPage {
  protected readonly PERM = PERM;
  protected readonly refOf = refOf;

  private readonly api = inject(SubscriptionsApi);
  private readonly store = injectDataTable<SubscriptionInvoiceRow>();
  private readonly confirmDialog = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Only a pending invoice can be confirmed; paid and cancelled are terminal. */
  protected confirmable(row: SubscriptionInvoiceRow): boolean {
    return row.paymentStatus === 'pending';
  }

  /** Jump to the laboratory this invoice bills, where its subscription lives. */
  protected openTenant(row: SubscriptionInvoiceRow): void {
    const tenant = refOf(row.tenantId);
    if (tenant) void this.router.navigate(['/tenants', tenant._id]);
  }

  /**
   * Mark the invoice paid, which activates the period it covers.
   *
   * Irreversible, and it changes what a laboratory may do — an expired lab
   * becomes writable again the moment this lands — so it confirms first.
   */
  protected confirmPayment(row: SubscriptionInvoiceRow): void {
    void this.confirmDialog
      .ask({
        titleKey: 'portal.subscriptionInvoices.confirmTitle',
        messageKey: 'portal.subscriptionInvoices.confirmMessage',
        color: 'success',
        action: () => this.api.confirm(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'badge-check',
          message: this.transloco.translate('portal.subscriptionInvoices.confirmed'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
