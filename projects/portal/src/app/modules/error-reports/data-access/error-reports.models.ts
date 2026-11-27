import { SoftDeletable } from '../../../core/models/admin.models';

/** Where it failed: a server's code, a screen, the desktop app's own process. */
export type ErrorSource = 'api' | 'web' | 'desktop';
export type ErrorDeployment = 'cloud' | 'offline';
/** The operator's decision; a resolved one that happens again is open again by itself. */
export type ErrorState = 'open' | 'resolved' | 'ignored';

export const ERROR_STATES: ErrorState[] = ['open', 'resolved', 'ignored'];

/** One error, however often it happened — `GET /error-reports` (`apps/admin/src/modules/error-reports/FRONTEND.md`). */
export interface ErrorGroupRow extends SoftDeletable {
  _id: string;
  source: ErrorSource;
  /** `lab-api`, `admin-api`, `lab-web`, `portal-web`, `desktop`. */
  app: string;
  deployment: ErrorDeployment;
  title: string;
  where: string;
  state: ErrorState;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  /** Customers' codes. */
  tenants: string[];
  versions: string[];
  stack: string;
  resolvedAt?: string | null;
  reopened: number;
  reopenedAt?: string | null;
}

/** One occurrence. */
export interface ErrorEventRow {
  _id: string;
  at: string;
  app: string;
  deployment: ErrorDeployment;
  version?: string;
  tenantCode?: string;
  method?: string;
  path?: string;
  message: string;
  stack: string;
  userAgent?: string;
  installation?: string;
}

export interface ErrorGroupDetail extends ErrorGroupRow {
  events: ErrorEventRow[];
}

export interface ErrorSummary {
  open: number;
  newToday: number;
}
