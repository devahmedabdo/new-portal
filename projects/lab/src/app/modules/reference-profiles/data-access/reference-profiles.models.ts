/**
 * Reference profiles (API guide section 13) — the mechanism behind result flags.
 *
 * A PROFILE answers *who* an interval applies to; a PARAMETER REFERENCE holds
 * the numbers for one parameter under one profile. Both are the laboratory's,
 * read by the portal too, and declared once in `@lab-shared/models` — with the
 * one-line rendering of a range (`formatRange`) beside the result entry in
 * `@lab-shared/results`. This file re-exports them for the lab's modules.
 */
export {
  profileActivation,
  referenceProfileOf,
  type AgeCondition,
  type ParameterReference,
  type ParameterReferencePayload,
  type ReferenceConditions,
  type ReferenceProfilePayload,
  type ReferenceProfileRow,
  type ResultReferenceRange,
} from '@lab-shared/models';
export { formatRange } from '@lab-shared/results';
