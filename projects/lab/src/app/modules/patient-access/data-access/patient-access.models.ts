import type { VisitReport } from '@lab-shared/reports';

/**
 * Patients reading their own results online — the lab API's `/patient-access`
 * (contract: `apps/lab/src/modules/patient-access/FRONTEND.md`).
 */

export interface PatientLab {
  code: string;
  name: { ar: string; en: string };
  logo: string | null;
}

export interface PatientPerson {
  _id: string;
  name: string;
  code: string;
}

/** `GET /patient-access/labs/:code` */
export interface PatientLabContext {
  lab: PatientLab;
  /** False: the laboratory does not show results online — the page is open for its home visits. Absent = true. */
  results?: boolean;
  /** False: no code can be sent (the lab has no WhatsApp) — the link and the QR still work. */
  signIn: boolean;
  /** The laboratory takes home visits booked here; null or absent when it does not. */
  homeVisit?: HomeVisitOffer | null;
}

/** What the page says about a laboratory's home visits. */
export interface HomeVisitOffer {
  /** The visit's charge; null when the laboratory says it on the phone. */
  fee: number | null;
  money: { ar: string; en: string };
  /** The laboratory's own words: the areas it covers, its hours, "fast from midnight"… */
  note: string;
  /** Its country's calling code, for the phone field's hint. */
  dialCode: string;
}

export type HomeVisitPeriod = 'morning' | 'afternoon' | 'evening';
export const HOME_VISIT_PERIODS: readonly HomeVisitPeriod[] = ['morning', 'afternoon', 'evening'];

/** `POST /patient-access/home-visits` */
export interface HomeVisitBooking {
  lab: string;
  name: string;
  phone: string;
  persons: number;
  address: { line: string; area: string; building: string; floor: string; apartment: string; landmark: string };
  location: { lat: number; lng: number; accuracy: number | null } | null;
  /** `yyyy-MM-dd`, a day on this phone's calendar. */
  preferredDate: string;
  preferredPeriod: HomeVisitPeriod;
  tests: string;
  notes: string;
  /** A data URL of the prescription photo, already shrunk; null when none. */
  prescription: string | null;
  lang: 'ar' | 'en';
  /** The field no person sees. */
  website: string;
}

export interface HomeVisitBooked {
  /** What the patient quotes on the phone. */
  ref: string;
  preferredDate: string;
  preferredPeriod: HomeVisitPeriod;
}

/** `GET /patient-access/geocode` — the address at the phone's location. */
export interface GeocodeAnswer {
  address: { line: string; area: string; city: string; full: string } | null;
  attribution: string;
}

/** `POST /patient-access/code` */
export interface CodeSent {
  sentTo: string;
  expiresInSeconds: number;
  resendInSeconds: number;
}

/** `POST /patient-access/sign-in`, kept on the device as the patient's session. */
export interface PatientSession {
  access_token: string;
  expiresAt: string;
  lab: PatientLab;
  patients: PatientPerson[];
}

/** One row of `GET /patient-access/me/visits`. */
export interface PatientVisitRow {
  _id: string;
  code: string;
  createdAt: string;
  visitStatus: string;
  patient: PatientPerson;
  /** Analyses on the visit, and how many of them are verified. */
  tests: number;
  ready: number;
  /** Ready, but held back until what is owed is paid. */
  withheld: boolean;
}

export interface PatientVisits {
  lab: PatientLab;
  patients: PatientPerson[];
  visits: PatientVisitRow[];
  truncated: boolean;
}

/** `GET /patient-access/me/visits/:id/report` */
export interface PatientReportAnswer {
  withheld: boolean;
  /** Null and not withheld: nothing on the visit is verified yet. */
  report: VisitReport | null;
}

/** `GET /patient-access/links/:token` */
export interface PatientLinkAnswer extends PatientReportAnswer {
  lab: PatientLab;
  visit: { _id: string; code: string; createdAt: string; patient: { name: string; code: string } };
  signIn: boolean;
}

/** `GET /patient-access/settings` — the laboratory's side. */
export interface PatientAccessSettings {
  /** False on a laboratory's own server: it has no address on the internet. */
  available: boolean;
  enabled: boolean;
  withholdUnpaid: boolean;
  printQr: boolean;
  signInUrl: string | null;
  /** Whether a sign-in code can be sent now (WhatsApp linked and on, in the plan). */
  signIn: boolean;
}

export type PatientAccessSettingsPatch = Partial<Pick<PatientAccessSettings, 'enabled' | 'withholdUnpaid' | 'printQr'>>;

/** Where a visit stands for its patient, as one word for a badge. */
export type VisitReadiness = 'withheld' | 'ready' | 'partial' | 'waiting';

export function visitReadiness(row: Pick<PatientVisitRow, 'tests' | 'ready' | 'withheld'>): VisitReadiness {
  if (row.ready > 0 && row.withheld) return 'withheld';
  if (row.tests > 0 && row.ready >= row.tests) return 'ready';
  return row.ready > 0 ? 'partial' : 'waiting';
}

/** The laboratory's name in the page's language, else the other one. */
export function labName(lab: Pick<PatientLab, 'name'> | null | undefined, lang: string): string {
  if (!lab) return '';
  return (lang === 'en' ? lab.name.en || lab.name.ar : lab.name.ar || lab.name.en) ?? '';
}

/**
 * The picker's days (`yyyy-MM-dd`, local) as the instants the API filters by:
 * the first day's start and the last day's end, both on THIS phone's clock.
 * Either end may be open; an unreadable one is open too.
 */
export function dayRangeInstants(range: { from?: string | null; to?: string | null } | null | undefined): {
  from: string | null;
  to: string | null;
} {
  const day = (value: string | null | undefined, end: boolean): string | null => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
    if (!match) return null;
    const date = end
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59, 999)
      : new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0, 0);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  };
  return { from: day(range?.from, false), to: day(range?.to, true) };
}

/** Kept beside the session store, which the app's first bundle carries (the `/results` redirect). */
export { sessionUsable } from './patient-session';

/**
 * The HTTP status of a failed request — from the typed `ApiError` the app's
 * error interceptor makes, or from the raw response where there is none.
 */
export function errorStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

/**
 * The domain laboratories' own hosts sit under — the lab API's `SITES_DOMAIN`
 * default. On `almehwar.spacea.dev` the patient pages know their laboratory
 * from the host, with no `?lab=` to carry.
 */
export const PATIENT_SITES_DOMAIN = 'spacea.dev';

/**
 * The platform's own names under that domain, never a laboratory's — the lab
 * API's `RESERVED_SITE_CODES` (`libs/shared/src/lab-site/lab-site.code.ts`).
 * Mirrored, not invented: change one, change both.
 */
const RESERVED_SITE_CODES = new Set([
  'www', 'lab', 'labs', 'portal', 'admin', 'api', 'app', 'factory', 'party', 'mail', 'smtp', 'ftp',
  'static', 'assets', 'cdn', 'status', 'docs', 'help', 'support', 'blog', 'demo', 'site', 'sites', 'space', 'link',
]);

/** The laboratory a host names (`almehwar.spacea.dev` → `almehwar`), or null for any other host. */
export function labFromHost(hostname: string | null | undefined, domain = PATIENT_SITES_DOMAIN): string | null {
  const host = (hostname ?? '').trim().toLowerCase().replace(/\.$/, '');
  const suffix = `.${domain}`;
  if (!host.endsWith(suffix)) return null;
  const label = host.slice(0, -suffix.length);
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) || RESERVED_SITE_CODES.has(label)) return null;
  return label;
}

/**
 * `POST /patient-access/patients/:id/code` — the patient's sign-in code while a
 * sign-in would still accept it; `code: null` when there is none (never asked,
 * used, expired, spent by wrong guesses) or the patient has no phone.
 */
export interface RevealedCode {
  code: string | null;
  reason?: 'none' | 'no-phone';
  expiresAt?: string;
  askedAt?: string;
  sentTo?: string;
}

/** `mm:ss` left until `expiresAt`, or null once it has passed. */
export function timeLeft(expiresAt: string | null | undefined, now = Date.now()): string | null {
  const left = Math.floor((new Date(expiresAt ?? '').getTime() - now) / 1000);
  if (!Number.isFinite(left) || left <= 0) return null;
  return `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
}
