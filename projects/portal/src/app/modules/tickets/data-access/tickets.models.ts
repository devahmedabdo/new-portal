import { Id, Uuid } from '../../../core/models/hd.models';

/**
 * Ticket priority. The API speaks numbers; the labels live in
 * `hd.tickets.priority.<n>`.
 */
export const TICKET_PRIORITY = {
  critical: 1,
  high: 2,
  medium: 3,
  low: 4,
} as const;
export type TicketPriority = (typeof TICKET_PRIORITY)[keyof typeof TICKET_PRIORITY];

/**
 * What KIND of ticket this is. Chosen once, at creation, and never changed
 * afterwards — which is why it appears in the customer-success open-ticket
 * form and nowhere in the ticket detail screen.
 */
export const TICKET_CATEGORY = {
  question: 1,
  problem: 2,
  service: 3,
  feature: 4,
  other: 5,
} as const;
export type TicketCategory = (typeof TICKET_CATEGORY)[keyof typeof TICKET_CATEGORY];

export const TICKET_CATEGORIES: readonly TicketCategory[] = Object.values(TICKET_CATEGORY);

export const TICKET_PRIORITIES: readonly TicketPriority[] = Object.values(TICKET_PRIORITY);

export const TICKET_STATUS = {
  new: 1,
  inProgress: 2,
  resolved: 3,
  awaitingReview: 4,
  completed: 5,
  cancelled: 6,
} as const;
export type TicketStatus = (typeof TICKET_STATUS)[keyof typeof TICKET_STATUS];

/** What a timeline entry records. */
export const TICKET_LOG_TYPE = {
  comment: 1,
  priorityChanged: 2,
  statusChanged: 3,
  assigneesChanged: 4,
} as const;
export type TicketLogType = (typeof TICKET_LOG_TYPE)[keyof typeof TICKET_LOG_TYPE];

export interface NamedRef {
  id?: Id;
  name: string;
}

/** A row of `GET tickets/list`. */
export interface TicketRow {
  id: Id;
  uuid: Uuid;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  /** Escalated to the technical team. */
  raise_tech: boolean;
  section?: NamedRef;
  sub_section?: NamedRef;
  /**
   * The creation timestamp is nested under `creator`, not on the ticket — that
   * is the API's shape, not a mistake here.
   */
  creator?: { id?: Id; name?: string; created_at?: string };
}

export interface TicketLog {
  type: TicketLogType;
  /**
   * May contain inline mention markup: `<b i='12'>@Name</b>`. Never bind this
   * as HTML — run it through `parseMentions()` and render the tokens.
   */
  comment: string | null;
  creator?: { id?: Id; name?: string; created_at?: string };
  /**
   * How the entry presents itself. Server-driven so a new log type does not
   * need a frontend release — the old client hardcoded a type→icon map and a
   * `type-N` CSS class per colour. Both fall back in `<app-activity-log>`.
   */
  style?: { icon?: string | null; color?: string | null } | null;
}

/** `GET tickets/show/{uuid}`. */
export interface TicketDetail extends TicketRow {
  service?: { code?: string };
  assignee?: NamedRef[];
  comments?: TicketLog[];
}

/**
 * `POST tickets/comment/{uuid}` — one overloaded endpoint that adds a comment
 * AND/OR changes status, priority and assignees, returning the resulting log
 * entries as an array.
 *
 * `comment` is required by the API for every variant. The omitted fields are
 * left off entirely rather than sent falsy: the legacy client stripped them
 * with a truthiness test, which would also have dropped a legitimate `0`.
 *
 * Numbers stay numbers here. The legacy select bound `nzValue="{{id}}"` and so
 * sent `status`/`priority` as strings while assignee ids went as numbers.
 */
export interface TicketUpdatePayload {
  comment: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  assignee?: Id[];
  notify_customer?: boolean;
}

/** An option from `GET select/users`. */
export interface SelectUser {
  id: Id;
  name: string;
}
