import { Localized } from '@space/core-translate';

/**
 * The platform's corrections to reference intervals this laboratory already
 * holds — `GET /catalogue/reference-updates` (lab API, `modules/catalogue/FRONTEND.md`).
 *
 * The import never rewrites a laboratory's copy, so a range the platform split
 * by sex and age after the lab imported it — PTT's one row whose words were the
 * whole table of bands — keeps printing every band to every patient until the
 * laboratory takes the platform's rows here.
 */

/** One interval, with its profile named. */
export interface ReferenceUpdateRow {
  profile: { code: string; name: Localized | string };
  normalFrom?: number;
  normalTo?: number;
  criticalLow?: number;
  criticalHigh?: number;
  textOptions?: string[];
  displayText?: string;
  /** The laboratory's rows only. */
  isValidated?: boolean;
}

export interface ReferenceUpdate {
  /** The laboratory's parameter id. */
  parameter: string;
  code: string;
  name: Localized | string;
  unit: string;
  platformUnit: string;
  /** False: the platform's numbers are in another unit, so they cannot be taken. */
  sameUnit: boolean;
  platformChangedAt?: string;
  labChangedAt?: string;
  /** The lab's copy changed after the platform's did — most likely its own edit. */
  changedHere: boolean;
  /** One of the lab's rows was confirmed against its own analyser. */
  validatedHere: boolean;
  /** The platform has rows for groups (a sex, an age band) the lab's copy lacks. */
  newGroups: boolean;
  lab: ReferenceUpdateRow[];
  platform: ReferenceUpdateRow[];
}

export interface ReferenceTakeSummary {
  updated: number;
  profilesCreated: number;
  skipped: { parameter: string; reason: 'current' | 'unit' }[];
}

/**
 * What a row says a normal result is, as the report prints it: the
 * laboratory's own words when it wrote some, else the bounds, else the normal
 * answers. Lines kept — a table of words is shown as the table it is.
 */
export function rangeText(row: ReferenceUpdateRow): string {
  const words = (row.displayText ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
  if (words) return words;

  const from = typeof row.normalFrom === 'number' ? row.normalFrom : null;
  const to = typeof row.normalTo === 'number' ? row.normalTo : null;
  if (from !== null && to !== null) return `${from} – ${to}`;
  if (to !== null) return `≤ ${to}`;
  if (from !== null) return `≥ ${from}`;

  return (row.textOptions ?? []).filter(Boolean).join(' / ');
}

/** The critical limits, when a row has any: `< 6.1 · > 21.4`. */
export function criticalText(row: ReferenceUpdateRow): string {
  const parts: string[] = [];
  if (typeof row.criticalLow === 'number') parts.push(`< ${row.criticalLow}`);
  if (typeof row.criticalHigh === 'number') parts.push(`> ${row.criticalHigh}`);
  return parts.join(' · ');
}

/** Lower-case, accents and Arabic letter forms aside — what a search box compares. */
export function searchKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim();
}
