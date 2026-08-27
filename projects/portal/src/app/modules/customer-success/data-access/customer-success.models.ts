import { Localized } from '@space-core-translate';

import { HdPagination, Id, Uuid } from '../../../core/models/hd.models';

/** The three work queues the hub switches between. */
export const CS_QUEUE = {
  /** المتابعة الدورية — clients due a routine check-in. */
  periodic: 'periodic',
  /** ينتهي قريبا — subscriptions about to lapse. */
  expiry: 'expiry',
  /** الإشتراكات المنتهية — already lapsed. */
  expired: 'expired',
} as const;
export type CsQueue = (typeof CS_QUEUE)[keyof typeof CS_QUEUE];

export const CS_QUEUES: readonly CsQueue[] = [
  CS_QUEUE.periodic,
  CS_QUEUE.expiry,
  CS_QUEUE.expired,
];

/** One contact on the follow-up timeline. */
export interface CsConnection {
  created_at?: string;
  name?: string;
}

/** A row in any of the three queues — they share one shape. */
export interface CsClientRow {
  /** Route id for the 360 view. */
  key: string;
  client?: { name?: string };
  created_at?: string;
  /** When the last FULL periodic follow-up completed. */
  periodic_at?: string | null;
  expire_at?: string | null;
  connection?: { last?: CsConnection; next?: CsConnection };
}

/**
 * Activity log / task types, 1–11.
 *
 * The API sends the number; the labels live in `hd.cs.logType.<n>` and the
 * icon/colour pairing in `CS_LOG_STYLE`. Unlike tickets, this endpoint does not
 * send a `style` block, so the mapping is supplied client-side.
 */
export const CS_LOG_TYPE = {
  task: 1,
  call: 2,
  meeting: 3,
  email: 4,
  invoice: 5,
  followUp: 6,
  note: 7,
  dataUpdate: 8,
  settingsUpdate: 9,
  ticketOpened: 10,
  troubleshooting: 11,
} as const;
export type CsLogType = (typeof CS_LOG_TYPE)[keyof typeof CS_LOG_TYPE];

/**
 * Icon + tone per log type, so the timeline reads at a glance.
 *
 * The legacy encoded this as a `type-N` CSS class per type in `_logs.scss`,
 * with several types sharing a colour by omission. Naming them here keeps the
 * pairing in one place and lets `<app-activity-log>` stay server-driven.
 */
export const CS_LOG_STYLE: Record<number, { icon: string; color: string }> = {
  1: { icon: 'check-mark', color: 'warning' }, // مهمة
  2: { icon: 'call', color: 'success' }, // اتصال
  3: { icon: 'users', color: 'primary' }, // اجتماع
  4: { icon: 'mail', color: 'primary' }, // بريد الكترونى
  5: { icon: 'bills', color: 'secondary' }, // فاتورة
  6: { icon: 'reload', color: 'success' }, // متابعه
  7: { icon: 'note', color: 'neutral' }, // ملاحظة
  8: { icon: 'edit', color: 'primary' }, // تحديث بيانات
  9: { icon: 'settings', color: 'primary' }, // تحديث اعدادات
  10: { icon: 'coupon', color: 'warning' }, // فتح تذكرة
  11: { icon: 'bolt', color: 'error' }, // معالجة الأخطاء
};

export interface CsLogEntry {
  id: Id;
  type: CsLogType | number;
  /** May contain `<b i='12'>@Name</b>` mention markup — never bind as HTML. */
  comment: string | null;
  created_at?: string;
  creator?: { id?: Id; name?: string; created_at?: string };
  /** Tasks only: enables the "انهاء" action. */
  endable?: boolean;
  /**
   * The record the action created, when it created one — add-device and
   * add-branch both answer with the log entry rather than the resource, and
   * this is where the resource rides.
   */
  extra?: CsDevice | CsBranch | null;
}

/** `GET customer-success/service/{key}` — the 360 view's root aggregate. */
export interface CsClientDetail {
  /** Numeric id used by every GET sub-resource. */
  register_id: Id;
  /** Uuid used by every POST mutation. The two are NOT interchangeable. */
  register_uuid: Uuid;
  service_code?: string;
  trade_name?: string;
  name?: string;
  /**
   * The plan NAME, and only the name — this response carries no plan id.
   *
   * Anything that needs the id has to read the subscription instead
   * (`CsSubscription`, from `customer-success/service/plan/{registerId}`).
   * The legacy rendered this straight into the header as a string and never
   * asked it for anything else.
   */
  plan?: string | { name?: string };
  expire_at?: string | null;
  created_at?: string;
  /**
   * How the account manager rated the client on the last follow-up, 1–6 —
   * see `CS_PERIODIC_STATUS`. The field was declared as `status` here, which is
   * not what the API sends; nothing read it, so nothing broke visibly.
   */
  periodic_status?: number | null;
  /** When that follow-up completed. Null until the first one does. */
  periodic_at?: string | null;
  accountant?: { id?: Id; name?: string };
  /**
   * The FIRST page of the log, as an envelope — `{ items, pagination }` — not a
   * bare array. The rest is fetched from `service/logs/{registerId}`.
   */
  logs?: { items?: CsLogEntry[]; pagination?: HdPagination } | CsLogEntry[];
  /** Open tasks. A flat array; these are never paginated. */
  tasks?: CsLogEntry[];
  /**
   * Usage signals the health strip reads.
   *
   * `sales` is when the client last put a sale through — the one thing that
   * says whether the account is being used, as opposed to merely paid for.
   */
  extra?: { sales?: string | null } | null;
}

/** How the account manager rated the client on the last follow-up. */
export const CS_PERIODIC_STATUS = {
  unknown: 1,
  verySatisfied: 2,
  hesitant: 3,
  unsatisfied: 4,
  paused: 5,
  churned: 6,
} as const;

export interface AddNotePayload {
  register_id: Id;
  comment: string;
}

/**
 * The activity types a task can be logged as.
 *
 * A subset of `CS_LOG_TYPE`: the log records eleven kinds of event, but only
 * these four are things a person schedules. The rest are written by the system.
 */
export const CS_TASK_TYPES: readonly number[] = [
  CS_LOG_TYPE.call,
  CS_LOG_TYPE.meeting,
  CS_LOG_TYPE.task,
  CS_LOG_TYPE.email,
];

export interface AddTaskPayload {
  register_id: Id;
  /** One of `CS_TASK_TYPES`. */
  type: number;
  comment: string;
  /**
   * When the task is due. The API field is `created_at` even though it holds a
   * future date — its name, not ours.
   */
  created_at: string | null;
}

/**
 * `POST customer-success/request-access/{registerUuid}` — a one-time link into
 * the client's own dashboard, for reproducing what they are seeing.
 *
 * Answers 409 when the client has not enabled support access.
 */
export interface CsAccessGrant {
  url: string;
}

// ----- subscription tab ---------------------------------------------------------

/** One chargeable line on the client's current plan. */
export interface CsPlanFeature {
  id: Id;
  name?: string;
  /** Stable key the mutation endpoints address this feature by. */
  module?: string;
  /** Unit price for this feature on this plan. */
  amount?: number;
  /** How many the client has. `null` = unlimited, rendered as ✔. */
  count: number | null;
  /** Ceiling the plan allows. */
  counter?: number | null;
  extra_price?: number;
}

/** `GET customer-success/service/plan/{registerId}`. */
export interface CsSubscription {
  /**
   * The PLAN id, not this subscription record’s own id.
   *
   * It is what `select/plans` is matched on, and it is the only place a
   * plan id is available for a given client — the client detail response
   * has just the name. The legacy did the same lookup, with `==`.
   */
  id?: Id;
  name?: string;
  /** Base price before add-ons. */
  price?: number;
  expire_at?: string | null;
  accountant?: { id?: Id; name?: string };
  features?: CsPlanFeature[];
}

// ----- client info tab -----------------------------------------------------------

/** `GET customer-success/service/client/{registerId}`. */
export interface CsClientAccount {
  /** Target of the update POST — a client uuid, NOT the register uuid. */
  uuid: Uuid;
  name: string;
  /** Set at signup and never editable. */
  username: string;
  email: string;
  phone: string;
}

export interface CsClientAccountPayload {
  name: string;
  email: string;
  phone: string;
}

// ----- services & devices tab -------------------------------------------------------

/**
 * Device kinds, as the API numbers them.
 *
 * The number addresses a device in the payload; the NAME addresses it in the
 * increase/decrease URLs (`.../increase-device/{uuid}/POS`). Both are needed,
 * so both live here rather than being spelled out at each call site.
 */
export const CS_DEVICE_TYPE = {
  pos: 1,
  kds: 2,
  waiter: 3,
  call: 4,
} as const;
export type CsDeviceType = (typeof CS_DEVICE_TYPE)[keyof typeof CS_DEVICE_TYPE];

/** The URL segment each device type is addressed by. */
export const CS_DEVICE_SLUG: Record<CsDeviceType, string> = {
  1: 'POS',
  2: 'KDS',
  3: 'WAITER',
  4: 'CALL',
};

/** Sprite icon per device type, so a chip reads without its label. */
export const CS_DEVICE_ICON: Record<CsDeviceType, string> = {
  1: 'pos',
  2: 'chef-hat',
  3: 'waiter',
  4: 'call-center',
};

/** Chip tone per device type. */
export const CS_DEVICE_COLOR: Record<CsDeviceType, string> = {
  1: 'success',
  2: 'warning',
  3: 'neutral',
  4: 'primary',
};

export const CS_DEVICE_TYPES: readonly CsDeviceType[] = [1, 2, 3, 4];

/** The `counts.devices` block: one limit per device type, not one shared limit. */
export interface CsDeviceLimits {
  active?: number;
  limit_pos: number;
  limit_kds: number;
  limit_waiter: number;
  limit_call: number;
}

/** A used/allowed pair for a resource with a single limit. */
export interface CsUsageCount {
  active: number;
  limit: number;
}

export interface CsSystemCounts {
  branches: CsUsageCount;
  franchises: CsUsageCount;
  devices: CsDeviceLimits;
  users: { active: number };
}

/** One device registered against a branch. */
export interface CsDevice {
  uuid: Uuid;
  name: string;
  type: CsDeviceType;
}

export interface CsBranch {
  uuid: Uuid;
  name: string;
  is_franchise?: boolean;
  devices: CsDevice[];
}

/**
 * A module the tenant's plan includes.
 *
 * `value` is whether it is switched on. `last` is when it was last used and
 * carries three distinct meanings: a timestamp, `false` for "never used", and
 * `null` for "this module does not report usage" — so it cannot be collapsed
 * to a nullable date without losing the middle case.
 *
 * `alterable` is the key the toggle endpoint takes; a module without one
 * cannot be switched from here at all.
 */
export interface CsService {
  name: string;
  value: boolean;
  last?: string | false | null;
  alterable?: string | null;
}

/** `GET customer-success/service/system/{registerId}`. */
export interface CsSystem {
  /** Dashboard-side expiry, which is not always the subscription's. */
  data?: { expire_data?: string | null };
  services?: CsService[];
  counts: CsSystemCounts;
  branches: CsBranch[];
}

export interface CsAddDevicePayload {
  name: Localized;
  type: CsDeviceType;
  /** The BRANCH uuid, despite the field being named `branch_id`. */
  branch_id: Uuid;
}

export interface CsAddBranchPayload {
  name: Localized;
  code: string;
  /**
   * Locale and reset defaults the legacy hardcoded and never exposed. They are
   * kept so a branch created here matches one created by the old portal; the
   * tenant changes them from their own settings afterwards.
   */
  inv_lang: number;
  prep_lang: number;
  reset_start: number;
  reset: number;
}

// ----- actions tab ------------------------------------------------------------------

/** An option from `GET select/sections`, with its sub-sections inline. */
export interface CsSection {
  id: Id;
  name: string;
  childs?: { id: Id; name: string }[];
}

/**
 * `POST customer-success/open-ticket/{register_uuid}`.
 *
 * This is the ONLY way a ticket is created. The tickets module reads and
 * comments; it has no create endpoint of its own.
 */
export interface CsOpenTicketPayload {
  /** Ticket category — `TICKET_CATEGORY` in the tickets module. */
  type: number;
  section: Id;
  sub_section?: Id | null;
  priority: number;
  assignee: Id[];
  raise_tech: boolean;
  comment: string;
}

export interface CsFranchisePayload {
  /** The service code of the company being attached. */
  register: string;
  /** Present only on the confirm step. */
  code?: string;
}

// ----- bills tab --------------------------------------------------------------------

/**
 * Invoice state.
 *
 * `underReview` is the only one that is actionable: a bill sits there until
 * someone decides it was paid or was not. The other two are terminal states, so the
 * review control appears for `underReview` alone.
 */
export const CS_BILL_STATUS = {
  unpaid: 0,
  paid: 1,
  underReview: 2,
} as const;
export type CsBillStatus = (typeof CS_BILL_STATUS)[keyof typeof CS_BILL_STATUS];

/** The dot colour beside each state. */
export const CS_BILL_COLOR: Record<number, string> = {
  0: 'error',
  1: 'primary',
  2: 'warning',
};

/** One chargeable line on an invoice. */
export interface CsBillFeature {
  name?: Localized | string;
  price?: number | string;
  /** `null` is unlimited, which still bills once. */
  count: number | null;
}

/** A row of `GET customer-success/service/bills/{registerId}`. */
export interface CsBill {
  uuid: Uuid;
  plan?: { name?: Localized | string };
  /** Subscription window this invoice covers. */
  from?: string | null;
  to?: string | null;
  total?: number | string;
  status: CsBillStatus | number;
  /** CDN url of the receipt, when one was attached. */
  receipt?: string | null;
  comment?: string | null;
  features?: CsBillFeature[];
  creator?: { name?: string; created_at?: string };
  updater?: { name?: string; updated_at?: string };
}

/**
 * `POST customer-success/review-bill/{uuid}`.
 *
 * `receipt` is a CDN url, not a file. Attaching one is not offered yet — see
 * the note on `reviewBill()`.
 */
export interface CsReviewBillPayload {
  status: CsBillStatus | number;
  /**
   * The receipt image, when the reviewer attaches one. A real file rather than
   * the CDN url the legacy sent, because the upload now goes through our API.
   */
  receipt?: File | null;
}

// ----- renew / upgrade --------------------------------------------------------------

/** Every periodic-status option, in the order the picker shows them. */
export const CS_PERIODIC_STATUSES: readonly number[] = Object.values(CS_PERIODIC_STATUS);

/**
 * How the new subscription window is chosen.
 *
 * Only `fromExpiry` moves the START date; the other three run from today and
 * differ solely in where they put the end. `custom` is the escape hatch and is
 * the one case that needs a date field.
 */
export const CS_RENEW_PERIOD = {
  /** A year from the CURRENT expiry — the no-gap renewal. */
  fromExpiry: 1,
  /** A year from today. */
  oneYear: 2,
  /** Two years from today. */
  twoYears: 3,
  /** Pick the end date by hand. */
  custom: 4,
} as const;
export type CsRenewPeriod = (typeof CS_RENEW_PERIOD)[keyof typeof CS_RENEW_PERIOD];

export const CS_RENEW_PERIODS: readonly CsRenewPeriod[] = Object.values(CS_RENEW_PERIOD);

/** One add-on line on the renewal, keyed by the feature's `module`. */
export interface CsRenewLimit {
  id: Id;
  count: number;
  /** Unit price at the time of renewal, echoed back so the server bills it. */
  amount: number;
}

/**
 * `POST customer-success/upgrade`.
 *
 * `register_id` carries the register UUID, not the numeric id — the field name
 * is the API's and it does not match its contents. Sending the numeric id here
 * silently fails to find the client.
 *
 * `receipt` is a real file. The legacy PUT it to BunnyCDN with a storage key
 * compiled into the bundle and sent the resulting url as a string; that key is
 * not carried over, so the file rides along as multipart instead.
 */
export interface CsRenewPayload {
  register_id: Uuid;
  from: string;
  to: string;
  plan_id: Id;
  total: number;
  comment: string;
  /** `{}` when nothing was added — the legacy sent `[]`, which is the same over the wire. */
  limits: Record<string, CsRenewLimit>;
  receipt: File | null;
}

// ----- periodic follow-up -----------------------------------------------------------

/**
 * `POST customer-success/continue-period` — records the outcome of a routine
 * check-in and, when `finish_periodic` is set, closes it so the client leaves
 * the periodic queue until the next cycle.
 */
export interface CsFollowUpPayload {
  register_id: Id;
  periodic_status: number;
  comment: string;
  finish_periodic: boolean;
}
