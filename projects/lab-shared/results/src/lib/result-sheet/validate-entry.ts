import { TestParameter } from '@lab-shared/models';
import { isNumber } from './interpret';

/**
 * Whether a typed value can be saved at all. Mirrors the server's
 * `libs/shared/src/labs/parameters/validate-entry.ts`; see `index.ts` for why.
 */

export type EntryProblem =
  | 'not-a-number'
  | 'below-entry-minimum'
  | 'above-entry-maximum'
  | 'not-an-option'
  | 'required';

const BOOLEAN_WORDS = new Set(['true', 'false', 'yes', 'no', 'positive', 'negative', 'نعم', 'لا']);

/**
 * Whether a value can be SAVED — never whether it is normal. A haemoglobin of
 * 3.2 is a real, critical, enterable result; this catches letters in a number
 * and a 1750 where 17.50 was meant.
 */
export function entryProblem(column: TestParameter, raw: string): EntryProblem | null {
  if (column.isCalculated) return null;
  const text = String(raw ?? '').trim();
  if (!text) return column.required ? 'required' : null;

  // Text with suggestions: an option is fine, and so is anything else — judged
  // then as its value type, as the server does (`checkEntry`, InputType.COMBO).
  const isCombo = column.inputType === 'combo';
  if (isCombo && column.options?.some((o) => o.trim().toLowerCase() === text.toLowerCase())) return null;
  // A fixed list only where the input IS one (`takesOptions` on the server): a
  // list changed to text may still carry its old options, and takes free text now.
  const fixedList = !column.inputType || column.inputType === 'select' || column.inputType === 'radio';
  if (column.options?.length && fixedList) {
    const known = column.options.some((o) => o.trim().toLowerCase() === text.toLowerCase());
    return known ? null : 'not-an-option';
  }

  if (column.valueType === 'numeric' || column.valueType === 'ratio') {
    const numeric = Number(text);
    if (!Number.isFinite(numeric)) return 'not-a-number';
    if (isNumber(column.entryMin) && numeric < column.entryMin) return 'below-entry-minimum';
    if (isNumber(column.entryMax) && numeric > column.entryMax) return 'above-entry-maximum';
    return null;
  }

  if (column.valueType === 'boolean') {
    return BOOLEAN_WORDS.has(text.toLowerCase()) ? null : 'not-an-option';
  }

  return null;
}

/** A column's numeric reading, for feeding the formulas that read it. */
export function numericOf(column: TestParameter, raw: string): number | undefined {
  const text = String(raw ?? '').trim();
  if (!text) return undefined;
  const numeric = Number(text);
  return Number.isFinite(numeric) ? numeric : undefined;
}
