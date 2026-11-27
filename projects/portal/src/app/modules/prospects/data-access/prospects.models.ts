import { LocalizedText } from '../../../core/models/admin.models';

/**
 * The people we reach out to, and the analysis of what works —
 * `apps/admin/src/modules/prospects` (FRONTEND.md there). Every list below
 * mirrors one in `prospect.schema.ts`; a value the server does not know is a 422.
 */
/** `messaged` is sent and not seen yet; `seen` is seen and not answered. */
export const PROSPECT_STATES = ['new', 'messaged', 'seen', 'replied', 'interested', 'trial', 'won', 'lost', 'no_reply'] as const;
export type ProspectState = (typeof PROSPECT_STATES)[number];

/** Still being worked — where a follow-up day means something. */
export const OPEN_STATES: readonly ProspectState[] = ['new', 'messaged', 'seen', 'replied', 'interested', 'trial'];

/** Friends on Facebook or not — what decides whether the message reaches the inbox or waits in *message requests*. */
export const PROSPECT_FRIENDSHIPS = ['friend', 'requested', 'not_friend'] as const;
export type ProspectFriendship = (typeof PROSPECT_FRIENDSHIPS)[number];

export const LOST_REASONS = [
  'price',
  'not_ready',
  'happy_with_current',
  'locked_in',
  'no_need',
  'data_trust',
  'internet',
  'missing_feature',
  'devices',
  'decision_maker',
  'timing',
  'competitor',
  'other',
] as const;
export type LostReason = (typeof LOST_REASONS)[number];

export const PROSPECT_ROLES = ['owner', 'doctor', 'manager', 'staff', 'other', 'unknown'] as const;
export type ProspectRole = (typeof PROSPECT_ROLES)[number];

export const PROSPECT_CHANNELS = ['facebook_group', 'facebook_page', 'facebook_ad', 'whatsapp', 'referral', 'site', 'other'] as const;
export type ProspectChannel = (typeof PROSPECT_CHANNELS)[number];

export const CURRENT_SYSTEMS = ['unknown', 'none', 'paper', 'excel', 'software'] as const;
export type CurrentSystem = (typeof CURRENT_SYSTEMS)[number];

export const PROSPECT_EDITIONS = ['online', 'offline', 'unsure'] as const;
export type ProspectEdition = (typeof PROSPECT_EDITIONS)[number];

/** The Arab countries, Egypt first (most of the work), then the Gulf, the Levant, North Africa; ZZ is anywhere else. */
export const PROSPECT_COUNTRIES: readonly { code: string; name: LocalizedText }[] = [
  { code: 'EG', name: { ar: 'مصر', en: 'Egypt' } },
  { code: 'SA', name: { ar: 'السعودية', en: 'Saudi Arabia' } },
  { code: 'AE', name: { ar: 'الإمارات', en: 'UAE' } },
  { code: 'KW', name: { ar: 'الكويت', en: 'Kuwait' } },
  { code: 'QA', name: { ar: 'قطر', en: 'Qatar' } },
  { code: 'BH', name: { ar: 'البحرين', en: 'Bahrain' } },
  { code: 'OM', name: { ar: 'عُمان', en: 'Oman' } },
  { code: 'JO', name: { ar: 'الأردن', en: 'Jordan' } },
  { code: 'LB', name: { ar: 'لبنان', en: 'Lebanon' } },
  { code: 'SY', name: { ar: 'سوريا', en: 'Syria' } },
  { code: 'IQ', name: { ar: 'العراق', en: 'Iraq' } },
  { code: 'PS', name: { ar: 'فلسطين', en: 'Palestine' } },
  { code: 'YE', name: { ar: 'اليمن', en: 'Yemen' } },
  { code: 'LY', name: { ar: 'ليبيا', en: 'Libya' } },
  { code: 'TN', name: { ar: 'تونس', en: 'Tunisia' } },
  { code: 'DZ', name: { ar: 'الجزائر', en: 'Algeria' } },
  { code: 'MA', name: { ar: 'المغرب', en: 'Morocco' } },
  { code: 'SD', name: { ar: 'السودان', en: 'Sudan' } },
  { code: 'MR', name: { ar: 'موريتانيا', en: 'Mauritania' } },
  { code: 'SO', name: { ar: 'الصومال', en: 'Somalia' } },
  { code: 'DJ', name: { ar: 'جيبوتي', en: 'Djibouti' } },
  { code: 'KM', name: { ar: 'جزر القمر', en: 'Comoros' } },
  { code: 'ZZ', name: { ar: 'دولة أخرى', en: 'Elsewhere' } },
];

const COUNTRY_NAMES = new Map(PROSPECT_COUNTRIES.map((c) => [c.code, c.name]));
export function countryName(code: string | null | undefined): LocalizedText | null {
  return code ? (COUNTRY_NAMES.get(code) ?? { ar: code, en: code }) : null;
}

export interface ProspectRow {
  _id: string;
  name: string;
  profileUrl?: string | null;
  phone?: string | null;
  labName?: string | null;
  role: ProspectRole;
  country: string;
  city?: string | null;
  channel: ProspectChannel;
  /** Null: not said. */
  friendship?: ProspectFriendship | null;
  group?: string | null;
  pitch?: string | null;
  currentSystem: CurrentSystem;
  currentSystemName?: string | null;
  branches?: number | null;
  edition: ProspectEdition;
  prospectState: ProspectState;
  lostReason?: LostReason | null;
  lostDetail?: string | null;
  note?: string | null;
  /** `YYYY-MM-DD`, Cairo. */
  nextFollowUpOn?: string | null;
  messagedAt?: string | null;
  seenAt?: string | null;
  repliedAt?: string | null;
  interestedAt?: string | null;
  closedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

/** What a save sends: every field the form holds, empty ones as null (a clear). */
export type ProspectPayload = Omit<ProspectRow, '_id' | 'messagedAt' | 'seenAt' | 'repliedAt' | 'interestedAt' | 'closedAt' | 'createdAt' | 'updatedAt'>;

export interface ProspectSummary {
  due: number;
}

export interface ProspectMatch {
  _id: string;
  name: string;
  prospectState: ProspectState;
  field: 'profileUrl' | 'phone';
}

export interface ProspectBreakdownRow {
  key: string | null;
  total: number;
  messaged: number;
  seen: number;
  replied: number;
  interested: number;
  won: number;
  lost: number;
}

export const PROSPECT_BREAKDOWNS = ['country', 'channel', 'friendship', 'group', 'pitch', 'role', 'currentSystem', 'edition'] as const;
export type ProspectBreakdown = (typeof PROSPECT_BREAKDOWNS)[number];

export interface ProspectStats {
  range: { from: string | null; to: string | null };
  total: number;
  messaged: number;
  /** Saw the message — stamped, or answered. */
  seen: number;
  replied: number;
  interested: number;
  won: number;
  lost: number;
  noReply: number;
  states: Partial<Record<ProspectState, number>>;
  medianReplyHours: number | null;
  lostReasons: { key: LostReason | null; count: number }[];
  days: { day: string; added: number; replied: number }[];
  breakdowns: Record<ProspectBreakdown, ProspectBreakdownRow[]>;
}

/** A search term that is a link (the server then looks the person up by it) rather than words. */
export function isProfileLink(term: unknown): term is string {
  const s = typeof term === 'string' ? term.trim() : '';
  return !!s && !/\s/.test(s) && /^(https?:\/\/|www\.|m\.|web\.)|(^|\.)(facebook|fb)\.com(\/|$)/i.test(s);
}

/**
 * A pasted link cut to what names the person: the path, and `?id=` on a
 * `profile.php` link. The search box keeps 100 characters, and a link copied
 * from a group post carries a tracking query several times that long.
 */
export function shortLink(term: string): string {
  const raw = term.trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    const id = url.pathname.replace(/\/+$/, '').endsWith('profile.php') ? url.searchParams.get('id') : null;
    return `${url.host}${url.pathname}${id ? `?id=${id}` : ''}`;
  } catch {
    return raw;
  }
}

/** `part` of `whole` as a whole percent, multiplied first (CLAUDE.md: 0.575 × 100 is 57.49…). Null when there is no whole. */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part * 100) / whole) : null;
}

/** Today in the reader's calendar, `YYYY-MM-DD` — what the follow-up picker and the periods speak. */
export function localDay(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `days` after (or, negative, before) a `YYYY-MM-DD`, as one. */
export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d + days));
}
