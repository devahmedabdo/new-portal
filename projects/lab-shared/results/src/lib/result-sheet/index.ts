/**
 * The live preview behind the result-entry form: what a derived column works
 * out to (`formula.ts`), what a typed value reads as (`interpret.ts`), and
 * whether it can be saved at all (`validate-entry.ts`).
 *
 * ## These are MIRRORS, and the server is the authority
 *
 * Every rule here copies one in the tenant API (`libs/shared/src/labs/parameters/`
 * — the files are named after theirs: `formula.ts`, `interpret.ts`,
 * `validate-entry.ts`). They exist so the technologist sees MCV appear as they
 * type RBC and sees "critically low" before pressing save. None of it decides
 * anything: the server recomputes every derived value, re-resolves every
 * interval and re-flags every value on save, and what it returns is what the
 * form shows afterwards.
 *
 * So the discipline for this folder is the one CLAUDE.md sets for tolerances:
 * mirror, never invent. A stricter check here refuses a save that would have
 * succeeded; a looser one stays quiet about one that will fail. When the
 * server rule changes, this changes with it — `result-sheet.spec.ts` pins the
 * same cases the server spec does, so a drift shows up as a failing test.
 *
 * What is deliberately NOT mirrored: reference-interval resolution. Matching a
 * patient to a profile is the subtle part, and the form is handed the already
 * resolved interval by `GET /results/visit-items/:id/sheet` instead.
 */
export { evaluateCalculated, evaluateFormula, formulaPatientValues, FORMULA_PATIENT_CODES } from './formula';
export type { FormulaError, FormulaResult } from './formula';
export { previewFlag, previewNumeric, previewQualitative } from './interpret';
export type { PreviewInterval } from './interpret';
export { entryProblem, numericOf } from './validate-entry';
export { entryControl, isPositiveNegative } from './entry-control';
export type { EntryProblem } from './validate-entry';
export { blankCustom, customPayload, customProblem, effectiveInterval, effectiveUnit, storedCustom } from './custom';
export type { CustomEntry, CustomProblem } from './custom';
