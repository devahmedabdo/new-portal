import type { CultureLogEntry, CultureStage, MicrobiologyLists } from '@lab-shared/results';

import type { LocalizedText } from '../../../core/models/lis.models';

/**
 * Cultures and sensitivities — the lab API's `/microbiology` lists, and the
 * `culture` a result carries (`apps/lab/src/modules/labs/microbiology/FRONTEND.md`).
 *
 * What a culture's RESULT is — its growth, organisms and sensitivities, the
 * form's draft of it and the bench readings it starts from — belongs to the
 * result entry, which the portal shares, and is declared in
 * `@lab-shared/results`; re-exported here. What stays is the lab's own: the
 * lists as `GET /microbiology` answers, and the cultures on its bench.
 */
export {
  CULTURE_GROWTHS,
  CULTURE_STAGES,
  MAX_ISOLATES,
  ORGANISM_GROUPS,
  SUSCEPTIBILITIES,
  blankIsolate,
  cultureDraft,
  culturePayload,
  cultureProblem,
  draftFromLog,
  panelLines,
  type AntibioticDraft,
  type AntibioticPanel,
  type CultureAntibiotic,
  type CultureDraft,
  type CultureGrowth,
  type CultureIsolate,
  type CultureLogEntry,
  type CultureProblem,
  type CultureStage,
  type IsolateDraft,
  type MicroAntibiotic,
  type MicroOrganism,
  type MicrobiologyLists,
  type OrganismGroup,
  type ResultCulture,
  type Susceptibility,
} from '@lab-shared/results';

/** `GET /microbiology` — the standard lists stand in (`isDefault`) until the lab saves its own. */
export interface MicrobiologyListsView extends MicrobiologyLists {
  isDefault: boolean;
}

/** `GET /microbiology/cultures` — a culture drawn and not yet entered, with its visit and readings. */
export interface CultureRow {
  _id: string;
  status: 'sample_collected' | 'in_progress';
  test: { _id: string; name: LocalizedText; code?: string; sampleType?: string; turnaroundTime?: number; isCulture?: boolean };
  sample?: { collectedAt?: string | null; barcode?: string | null } | null;
  cultureLog: CultureLogEntry[];
  visit: {
    _id: string;
    code: string;
    priority?: string;
    createdAt?: string;
    patient?: { _id?: string; name?: string; code?: string; gender?: string; dateOfBirth?: string } | null;
  };
}

/** `POST /microbiology/cultures/:itemId/log`. */
export interface CultureReadingPayload {
  stage: CultureStage;
  note?: string;
  count?: string;
}

/** Where a culture is in its days — on time, due today, or late. */
export type CultureDue = 'on_track' | 'due_today' | 'overdue';

export interface CultureClock {
  /** When its days are counted from: its plating, else its sample being drawn. */
  start: Date | null;
  /** Days since then — 0 on the day it was plated. */
  day: number;
  /** The days it takes, from the analysis's turnaround (hours), at least one. */
  days: number;
  due: Date | null;
  state: CultureDue;
  /** Its latest reading, or null before the first. */
  last: CultureLogEntry | null;
}

const DAY = 86_400_000;

/**
 * A culture's day count. Days run from the PLATING (its first `plated`
 * reading) — the sample being drawn until then — and it is due its
 * analysis's turnaround later: a urine culture of 48 h on its second day.
 */
export function cultureClock(row: CultureRow, now: Date = new Date()): CultureClock {
  const plated = row.cultureLog.find((entry) => entry.stage === 'plated')?.at;
  const startText = plated ?? row.sample?.collectedAt ?? null;
  const start = startText ? new Date(startText) : null;
  const hours = Math.max(1, row.test.turnaroundTime ?? 48);
  const days = Math.max(1, Math.ceil(hours / 24));
  const last = row.cultureLog.at(-1) ?? null;
  if (!start || Number.isNaN(start.getTime())) return { start: null, day: 0, days, due: null, state: 'on_track', last };
  const due = new Date(start.getTime() + hours * 3_600_000);
  const day = Math.max(0, Math.floor((now.getTime() - start.getTime()) / DAY));
  const sameDay = due.toDateString() === now.toDateString();
  const state: CultureDue = now > due ? 'overdue' : sameDay ? 'due_today' : 'on_track';
  return { start, day, days, due, state, last };
}

