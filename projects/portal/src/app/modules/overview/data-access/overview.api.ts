import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/** A name as the API stores it — `{ ar, en }`, or a plain string. */
type Name = { ar: string; en: string } | string;

export interface Money {
  currency: string;
  amount: number;
  count: number;
}

export interface TenantRef {
  _id: string;
  code: string;
  name: Name;
}

export type BillingState = 'trial' | 'active' | 'grace' | 'expired' | 'suspended';

/**
 * `GET /overview` — the portal's home in one request (admin API
 * `modules/overview`, FRONTEND.md there). Every block is ABSENT for a role that
 * may not open the screen it summarises: draw what is there, never a zero.
 */
export interface Overview {
  generatedAt: string;
  tz: string;
  customers?: {
    total: number;
    cloud: { total: number; active: number; inactive: number };
    offline: number;
    newThisMonth: number;
    newLastMonth: number;
    byType: { type: string; count: number }[];
    byCountry: { country: string; count: number }[];
    recent: (TenantRef & { type: string; hosting: 'cloud' | 'offline'; isActive: boolean; createdAt: string | null })[];
  };
  subscriptions?: {
    byState: Record<BillingState, number>;
    withoutSubscription: number;
    byPlan: { plan: { _id: string; code: string; name: Name } | null; count: number }[];
    endingSoonDays: number;
    endingSoonCount: number;
    endingSoon: {
      tenant: TenantRef | null;
      plan: { _id: string; code: string; name: Name } | null;
      state: BillingState;
      period: 'monthly' | 'yearly' | null;
      endsAt: string;
      daysLeft: number;
    }[];
    revenue: {
      months: string[];
      series: { currency: string; values: number[] }[];
      thisMonth: Money[];
      lastMonth: Money[];
      pending: Money[];
    };
  };
  usage?: {
    days: string[];
    visits: number[];
    total: number;
    today: number;
    activeCustomers: number;
    quietCustomers: number;
    top: { tenant: TenantRef; visits: number; lastAt: string }[];
  };
  attention: {
    errors?: { open: number; newToday: number };
    licenceAlerts?: number;
    suggestions?: number;
    labSitesDue?: number;
    leads?: number;
    prospectsDue?: number;
  };
  team?: { admins?: number; roles?: number };
}

@Injectable({ providedIn: 'root' })
export class OverviewApi {
  private readonly api = inject(ApiService);

  /** Bucketed in this browser's zone, so "this month" starts at the operator's midnight. */
  overview(tz = Intl.DateTimeFormat().resolvedOptions().timeZone): Observable<Overview> {
    return this.api.get<Overview>(`overview?tz=${encodeURIComponent(tz)}`);
  }
}
