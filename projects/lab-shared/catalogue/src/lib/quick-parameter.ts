/**
 * "Create a parameter from this test" — the rule both apps follow.
 *
 * Most analyses in a laboratory catalogue measure exactly one thing: a Glucose
 * test reports Glucose. Making somebody open the Parameters page, define an
 * identical parameter and come back to link it is the cost of keeping analytes
 * shared, and this is what removes it for the common case.
 *
 * ## Why it can never duplicate or overwrite
 *
 * The payload is sent inline, and BOTH APIs resolve an inline parameter by CODE:
 * an existing parameter with that code is linked as it is, and only a code the
 * catalogue does not have creates a new one. The tenant API always did this;
 * the admin API was brought to the same rule, because an inline payload carrying
 * only a code and a name used to overwrite an existing master's unit and
 * reference intervals.
 *
 * The value type defaults to numeric because most analytes are; the operator
 * refines unit, entry rules and intervals on the parameter itself afterwards.
 *
 * ## Where the code comes from
 *
 * From the NAME, through `suggestParameterCode` — `Platelet Count` makes `PLT`.
 * It used to be the test's own code, and that was wrong in the app where it
 * mattered most: a laboratory's analyses are coded by a generator, so making a
 * parameter from one produced a reading called `TD-00001` — in the formula that
 * reads it, in the import that matches on it, and on the report that can print
 * it.
 */

import { suggestParameterCode } from './parameter-code';

/** What a test offers to name its parameter after: its code and its one name. */
export interface QuickParameterSource {
  code?: string | null;
  name?: string | null;
}

/** The inline parameter both APIs accept, and resolve by code. */
export interface QuickParameterPayload {
  code: string;
  name: string;
  valueType: 'numeric';
}

/**
 * What is still missing before a parameter can be made from the test.
 *
 * Only the name: the code is derived from it. A test whose own code has not
 * been generated yet can still give a parameter away, which is the case this
 * shortcut exists for.
 */
export type QuickParameterBlocker = 'name';

/**
 * The one name, trimmed. A row the single-name migration has not reached yet
 * still carries `{ ar, en }` at runtime whatever its type says; its English
 * half is used, as the migration itself would keep it, so the screen works
 * instead of throwing on `.trim()`.
 */
function nameOf(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object') {
    const { en, ar } = value as { en?: unknown; ar?: unknown };
    if (typeof en === 'string' && en.trim()) return en.trim();
    if (typeof ar === 'string') return ar.trim();
  }
  return '';
}

/** Uppercased and trimmed — the form both APIs store codes in. */
export function normaliseCode(code: string | null | undefined): string {
  return String(code ?? '').trim().toUpperCase();
}

/**
 * Why quick-create is not available yet, or `null` when it is.
 *
 * The name is the whole requirement. It names the parameter and, through
 * `suggestParameterCode`, codes it.
 */
export function quickParameterBlocker(source: QuickParameterSource): QuickParameterBlocker | null {
  if (!nameOf(source?.name)) return 'name';
  return null;
}

/**
 * The inline parameter for a test, or `null` while something is missing.
 *
 * The code is suggested from the NAME, and falls back to the test's own code
 * only for a name nothing can be derived from — an Arabic-only one, say, where
 * a generated `TD-00001` at least identifies where the reading came from.
 */
export function parameterFromTest(source: QuickParameterSource): QuickParameterPayload | null {
  if (quickParameterBlocker(source)) return null;
  const name = nameOf(source.name);
  return {
    code: suggestParameterCode(name) || normaliseCode(source.code),
    name,
    valueType: 'numeric',
  };
}
