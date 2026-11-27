/**
 * A culture's result as the entry form edits it: the `culture` a result
 * carries, the laboratory's lists it is picked from (`/microbiology`), and the
 * bench readings a first entry starts from
 * (`apps/lab/src/modules/labs/microbiology/FRONTEND.md`).
 *
 * A culture's result is a growth, up to three organisms, and for each an
 * S / I / R per antibiotic — stored as entered, names and all, so renaming an
 * antibiotic in the list later changes no report already issued.
 */

export const CULTURE_GROWTHS = ['no_growth', 'growth', 'normal_flora', 'contaminated'] as const;
export type CultureGrowth = (typeof CULTURE_GROWTHS)[number];

export const SUSCEPTIBILITIES = ['S', 'I', 'R'] as const;
export type Susceptibility = (typeof SUSCEPTIBILITIES)[number];

export const ORGANISM_GROUPS = ['gram_negative', 'gram_positive', 'fungus', 'other'] as const;
export type OrganismGroup = (typeof ORGANISM_GROUPS)[number];

/** The server's limit. */
export const MAX_ISOLATES = 3;

export interface CultureAntibiotic {
  code?: string;
  name: string;
  result: Susceptibility;
  mic?: string;
}

export interface CultureIsolate {
  organism: { code?: string; name: string };
  count?: string;
  note?: string;
  antibiotics: CultureAntibiotic[];
}

/** `culture` on a result, and in `POST /results/visit-items/:itemId`. */
export interface ResultCulture {
  growth: CultureGrowth;
  isolates: CultureIsolate[];
}

// ----- the laboratory's lists --------------------------------------------------

export interface MicroOrganism {
  code: string;
  name: string;
  group: OrganismGroup;
  /** The panel its sensitivities start from, by code. */
  panel?: string;
}

export interface MicroAntibiotic {
  code: string;
  name: string;
  family?: string;
}

export interface AntibioticPanel {
  code: string;
  name: string;
  /** Antibiotic codes, in print order. */
  antibiotics: string[];
}

export interface MicrobiologyLists {
  organisms: MicroOrganism[];
  antibiotics: MicroAntibiotic[];
  panels: AntibioticPanel[];
}

// ----- what the entry form edits -------------------------------------------------

/** One antibiotic line on the form: no answer yet means "not tested", and is not sent. */
export interface AntibioticDraft {
  code?: string;
  name: string;
  result: Susceptibility | '';
  mic: string;
}

export interface IsolateDraft {
  /** The list's code; '' for a name typed by hand. */
  code: string;
  /** Named by hand rather than picked from the list. */
  custom: boolean;
  name: string;
  count: string;
  note: string;
  /** The panel its lines were started from, by code. */
  panel: string;
  antibiotics: AntibioticDraft[];
}

export interface CultureDraft {
  growth: CultureGrowth | '';
  isolates: IsolateDraft[];
}

export function blankIsolate(): IsolateDraft {
  return { code: '', custom: false, name: '', count: '', note: '', panel: '', antibiotics: [] };
}

/** The form's starting point: what was saved, when amending; nothing chosen otherwise. */
export function cultureDraft(saved: ResultCulture | null | undefined): CultureDraft {
  if (!saved?.growth) return { growth: '', isolates: [] };
  return {
    growth: saved.growth,
    isolates: (saved.isolates ?? []).map((isolate) => ({
      code: isolate.organism.code ?? '',
      custom: !isolate.organism.code,
      name: isolate.organism.name,
      count: isolate.count ?? '',
      note: isolate.note ?? '',
      panel: '',
      antibiotics: isolate.antibiotics.map((drug) => ({
        code: drug.code,
        name: drug.name,
        result: drug.result,
        mic: drug.mic ?? '',
      })),
    })),
  };
}

/** The lines a panel starts an organism with — keeping any answer already given to a drug in it. */
export function panelLines(
  panel: AntibioticPanel | undefined,
  antibiotics: readonly MicroAntibiotic[],
  kept: readonly AntibioticDraft[] = [],
): AntibioticDraft[] {
  if (!panel) return [...kept];
  const byCode = new Map(antibiotics.map((drug) => [drug.code, drug]));
  const answered = new Map(kept.filter((line) => line.result).map((line) => [line.name.toLowerCase(), line]));
  const lines: AntibioticDraft[] = panel.antibiotics
    .map((code) => byCode.get(code))
    .filter((drug): drug is MicroAntibiotic => !!drug)
    .map((drug) => answered.get(drug.name.toLowerCase()) ?? { code: drug.code, name: drug.name, result: '', mic: '' });
  // An answer to a drug the new panel does not have is kept, at the end.
  const inPanel = new Set(lines.map((line) => line.name.toLowerCase()));
  return [...lines, ...[...answered.values()].filter((line) => !inPanel.has(line.name.toLowerCase()))];
}

export type CultureProblem = 'growth-required' | 'organism-required' | 'organism-name-required';

/** Why the culture cannot be saved as it is — the server refuses the same. */
export function cultureProblem(draft: CultureDraft): CultureProblem | null {
  if (!draft.growth) return 'growth-required';
  if (draft.growth !== 'growth') return null;
  if (!draft.isolates.length) return 'organism-required';
  if (draft.isolates.some((isolate) => !isolate.name.trim())) return 'organism-name-required';
  return null;
}

/**
 * What is sent: only `growth` names organisms, and an antibiotic with no answer
 * was not tested, so it is left out rather than refused.
 */
export function culturePayload(draft: CultureDraft): ResultCulture | null {
  if (cultureProblem(draft) || !draft.growth) return null;
  if (draft.growth !== 'growth') return { growth: draft.growth, isolates: [] };
  return {
    growth: 'growth',
    isolates: draft.isolates.map((isolate) => ({
      organism: { ...(isolate.code ? { code: isolate.code } : {}), name: isolate.name.trim() },
      ...(isolate.count.trim() ? { count: isolate.count.trim() } : {}),
      ...(isolate.note.trim() ? { note: isolate.note.trim() } : {}),
      antibiotics: isolate.antibiotics
        .filter((line): line is AntibioticDraft & { result: Susceptibility } => !!line.result)
        .map((line) => ({
          ...(line.code ? { code: line.code } : {}),
          name: line.name,
          result: line.result,
          ...(line.mic.trim() ? { mic: line.mic.trim() } : {}),
        })),
    })),
  };
}

// ----- the bench readings a first entry starts from --------------------------------

/** Where a culture stands on the bench — the stages of its daily readings. */
export const CULTURE_STAGES = ['plated', 'no_growth_yet', 'growth', 'sensitivity_set', 'note'] as const;
export type CultureStage = (typeof CULTURE_STAGES)[number];

/** One reading. `by` arrives populated. */
export interface CultureLogEntry {
  stage: CultureStage;
  note?: string | null;
  count?: string | null;
  at: string;
  by?: { _id?: string; name?: { ar?: string; en?: string } | null; username?: string } | string | null;
}

/**
 * What the final result form starts from, when nothing is saved yet: a growth
 * noted on the bench, with its colony count, so it is not typed twice.
 */
export function draftFromLog(log: readonly CultureLogEntry[] | null | undefined): CultureDraft | null {
  if (!log?.length) return null;
  const grew = [...log].reverse().find((entry) => entry.stage === 'growth' || entry.stage === 'sensitivity_set');
  if (!grew) return null;
  const count = [...log].reverse().find((entry) => entry.count)?.count ?? '';
  return { growth: 'growth', isolates: [{ ...blankIsolate(), count }] };
}
