import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';

import { ObjectId } from '../../../core/models/admin.models';
import { CountryCode } from '../../../core/models/countries';
import { AdminResource } from '../../../core/services/admin-resource';
import { ApiService } from '../../../core/services/api.service';
import {
  FeatureGroup,
  PlanPayload,
  PlanRow,
  SetSubscriptionPayload,
  SetSubscriptionStatusPayload,
  SubscriptionInvoiceRow,
  SubscriptionRecord,
  TenantSubscription,
} from './plans.models';

/**
 * `apps/admin/src/modules/plans` — the platform's whole billing surface.
 *
 * One controller serves three resources that share the `plans:` permission
 * prefix: the plan catalogue, one laboratory's subscription, and the platform
 * invoices. They are split into two clients here only because their paths
 * differ — `PlansApi` is a normal `/plans` collection, while the subscription
 * and invoice calls hang off `/tenants/:id` and `/subscription-invoices`.
 *
 * Note the endpoints this deliberately does NOT offer: there is no
 * `/plans/deleted` and no `/plans/:id/restore` on the server, because a plan is
 * retired by clearing `isPublic` rather than deleted — existing subscribers must
 * keep a working reference.
 */
@Injectable({ providedIn: 'root' })
export class PlansApi extends AdminResource<PlanRow, PlanPayload> {
  static readonly PATH = 'plans';
  readonly path = PlansApi.PATH;

  /**
   * The feature catalogue, grouped and bilingually labelled — the server's own
   * `FEATURES`. Fetched rather than mirrored so the editor can never offer a
   * code `Plan.features` would reject, and a feature added on the backend
   * becomes sellable without a frontend release.
   */
  featureCatalogue(): Observable<FeatureGroup[]> {
    return this.api.get<FeatureGroup[]>(`${this.path}/features`);
  }

  /** The offline packages a licence is issued from: the customer's country's, offered, active, in their order. */
  offlinePackages(country: CountryCode): Observable<PlanRow[]> {
    return this.list({ limit: 50, filters: { hosting: 'offline', country } } as ListQuery).pipe(
      map((page) => (page.items ?? []).filter((plan) => plan.isPublic && plan.status !== 'inactive')),
    );
  }
}

/**
 * Subscriptions and the platform's invoices.
 *
 * Kept apart from `PlansApi` because `AdminResource` models one collection and
 * these are three paths on two roots. Everything here is guarded by the same
 * `plans:` codes — `plans:view` to read, `plans:update` to move a subscription
 * or confirm a payment.
 */
@Injectable({ providedIn: 'root' })
export class SubscriptionsApi {
  private readonly api = inject(ApiService);

  /** The resolved entitlements for one lab, plus its last 20 platform invoices. */
  forTenant(tenantId: ObjectId): Observable<TenantSubscription> {
    return this.api.get<TenantSubscription>(`tenants/${tenantId}/subscription`);
  }

  /**
   * Assign or replace a lab's plan — also how a trial is started by hand.
   *
   * This takes effect immediately: unlike the tenant-side `change-plan`, which
   * raises a pending invoice and waits for the money, an operator setting a plan
   * here IS the authority.
   */
  setPlan(tenantId: ObjectId, payload: SetSubscriptionPayload): Observable<SubscriptionRecord> {
    return this.api.post<SubscriptionRecord>(`tenants/${tenantId}/subscription`, payload);
  }

  /**
   * The manual override.
   *
   * `suspended` is the only status that blocks a laboratory's login, and it is
   * deliberately reachable only from here — an expiry degrades to read-only and
   * never locks anybody out on its own.
   */
  setStatus(
    tenantId: ObjectId,
    payload: SetSubscriptionStatusPayload,
  ): Observable<SubscriptionRecord> {
    return this.api.patch<SubscriptionRecord>(
      `tenants/${tenantId}/subscription/status`,
      payload,
    );
  }

  /** Every platform invoice, across all labs. */
  invoices(query?: ListQuery): Observable<Paginated<SubscriptionInvoiceRow>> {
    return this.api.list<SubscriptionInvoiceRow>('subscription-invoices', query);
  }

  /**
   * Mark an invoice paid. THIS is what moves the subscription period — a
   * renewal only raises a PENDING invoice, and nothing about the lab's dates
   * changes until the money is confirmed here. A payment gateway's webhook
   * would call the same service method.
   */
  confirm(invoiceId: ObjectId): Observable<SubscriptionInvoiceRow> {
    return this.api.patch<SubscriptionInvoiceRow>(
      `subscription-invoices/${invoiceId}/confirm`,
      {},
    );
  }
}
