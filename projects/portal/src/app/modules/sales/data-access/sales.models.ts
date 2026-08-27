import { Id, Uuid } from '../../../core/models/hd.models';

/**
 * A sales request's lifecycle.
 *
 * Only two states exist on the wire. The legacy UI rendered them with a
 * ternary (`status == 1 ? 'بانتظار الاعتماد' : 'بانتظار التفعيل'`), which meant
 * any future third state would silently read as "awaiting activation".
 */
export const REQUEST_STATUS = {
  /** بانتظار الاعتماد — raised, waiting for someone to approve it. */
  awaitingApproval: 1,
  /** بانتظار التفعيل — approved; the client has not activated yet. */
  awaitingActivation: 2,
} as const;
export type RequestStatus = (typeof REQUEST_STATUS)[keyof typeof REQUEST_STATUS];

/**
 * A name the API may send either already resolved or as a translatable pair.
 * `select/*` and the request endpoints do both, and `| localized` reads either.
 */
export type ApiName = string | { ar: string; en: string };

/** The contact block. This is all a list row carries about the person. */
export interface SalesRequestClient {
  id?: Id;
  uuid?: Uuid;
  name: string;
  email: string;
  phone: string;
}

/**
 * What was actually submitted.
 *
 * The detail response keeps this in a `data` object beside the relations,
 * while a list row carries none of it — which is why a modal opened from a row
 * shows a plan and a total only after the detail call lands. The request sends
 * these flat at the top level, so all three shapes differ and none of them can
 * be assumed from another.
 */
export interface SalesRequestData {
  trade_name?: string;
  city?: string;
  tax_number?: string;
  plan?: {
    id?: Id;
    label?: string;
    name?: ApiName;
    /** Used to name the add-on lines. */
    features?: PlanFeature[];
  };
  /**
   * The add-ons as they were requested, keyed by module — the same map the
   * payload sends. Tolerated as an array too, since the response has not been
   * pinned down.
   */
  limits?: Record<string, SalesRequestLimit> | SalesRequestLimit[] | null;
  total?: number;
  is_paid?: boolean | number;
  /** Absolute url the API returns for an uploaded receipt. */
  receipt?: string | null;
  referral_code?: string | null;
  note?: string | null;
  send_lang?: 'ar' | 'en';
  expire_date?: string | null;
}

/**
 * A request as the API hands it over.
 *
 * It extends `SalesRequestData` *and* carries a `data` of the same shape,
 * because which level a field arrives on depends on the endpoint. Read one
 * through `flattenRequest` rather than reaching for either level directly.
 */
export interface SalesRequestRow extends SalesRequestData {
  uuid: Uuid;
  id?: Id;
  client: SalesRequestClient;
  /** The submitted payload, on the detail response. */
  data?: SalesRequestData;
  activity?: { id?: Id; uuid?: Uuid; name?: ApiName };
  status: RequestStatus;
  created_at?: string;
  creator?: { id?: Id; name?: string; created_at?: string };
}

/** A request with `data` folded in, so every field sits at one level. */
export type SalesRequestDetail = Omit<SalesRequestRow, 'data'>;

/**
 * Folds `data` into the top level.
 *
 * The top level wins where both carry a field, except when it is empty — a
 * list row seeding a modal has `expire_date` and little else, and a `null`
 * there must not blank out the real value the detail nested under `data`.
 */
export function flattenRequest(row: SalesRequestRow): SalesRequestDetail {
  const { data, ...rest } = row;
  const merged: Record<string, unknown> = { ...(data ?? {}) };

  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined && value !== null) merged[key] = value;
  }

  return merged as SalesRequestDetail;
}

/** One chargeable add-on on a plan, with the count the salesperson picked. */
export interface PlanFeature {
  id: Id;
  name?: { ar: string; en: string };
  /**
   * Stable key the API addresses this feature by — `pos`, `kds`, and so on.
   * The renewal payload keys its `limits` map by this rather than by `id`.
   */
  module?: string;
  /** Maximum the plan allows. `null` means unlimited. */
  counter: number | null;
  /** Price per unit above the base. */
  extra_price: number;
  /** UI-only: how many the salesperson selected. */
  selectedCounter?: number;
}

/** A `select/plans?newable=true` option, with the features it can carry. */
export interface SellablePlan {
  id: Id;
  label?: string;
  name?: { ar: string; en: string };
  price?: number;
  features?: PlanFeature[];
}

/** One add-on line in a request's `limits` map. */
export interface SalesRequestLimit {
  id: Id;
  count: number;
  /** Price per unit at the time the request was raised. */
  amount: number;
}

export interface SalesRequestPayload {
  /** The API validates these as `client.name` etc., so they travel nested. */
  client: { name: string; email: string; phone: string };
  trade_name: string;
  city: string;
  tax_number: string | null;
  activity_id: Id | null;
  referral_code: string | null;
  note: string | null;
  plan_id: Id | null;
  expire_date: string | null;
  /** Language the invitation email is sent in. */
  send_lang: 'ar' | 'en';
  /** Base plan price plus every add-on line. Required by the API. */
  total: number;
  /** Whether the money has already been collected. Required by the API. */
  is_paid: boolean;
  /**
   * The add-on state, keyed by the feature's `module` — `COUNT_BRANCHES`,
   * `KDS_SYSTEM` — not by its id. Same shape `customer-success/upgrade` takes
   * for a renewal.
   */
  limits: Record<string, SalesRequestLimit>;
  /** Proof of payment. Optional — a request can be raised before one exists. */
  receipt: File | null;
}

/** `POST requests/resend/{uuid}` — re-send the activation email, optionally elsewhere. */
export interface ResendPayload {
  email: string;
}
