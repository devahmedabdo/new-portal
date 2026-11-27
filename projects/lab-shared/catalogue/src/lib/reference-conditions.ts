/**
 * Which reference-profile conditions apply to which gender — shared, so the
 * dashboard's profiles and the portal's template profiles behave identically.
 *
 * Pregnancy, trimester, menopausal status and cycle phase describe women only.
 * On a profile whose gender is MALE they are not merely irrelevant, they are
 * harmful: the resolver requires every condition a profile sets to hold, so a
 * male profile that also says `pregnant: true` matches no patient at all — and
 * nothing reports it, the interval simply never applies.
 *
 * So the forms hide those controls for a male profile, and clear them the
 * moment gender becomes male, so a value typed earlier is not saved invisibly.
 * `any` (or unset) keeps them: a gender-neutral profile narrowed only by
 * pregnancy is a real profile, and implies female by itself.
 */

/** The conditions that describe women only. */
export const FEMALE_ONLY_CONDITIONS = [
  'pregnant',
  'trimester',
  'menopausalStatus',
  'cyclePhase',
] as const;

export type FemaleOnlyCondition = (typeof FEMALE_ONLY_CONDITIONS)[number];

/** Whether a profile of this gender must not carry the women-only conditions. */
export function excludesFemaleConditions(gender: string | null | undefined): boolean {
  return gender === 'male';
}

/**
 * The conditions with the women-only ones removed when the gender excludes
 * them; returned unchanged otherwise. Used on submit, so a profile loaded with
 * stale values — or one changed through some other path — still saves clean.
 */
export function withoutExcludedConditions<T extends object>(
  conditions: T,
  gender: string | null | undefined,
): T {
  if (!excludesFemaleConditions(gender)) return conditions;
  const next = { ...conditions } as Record<string, unknown>;
  for (const key of FEMALE_ONLY_CONDITIONS) delete next[key];
  return next as T;
}
