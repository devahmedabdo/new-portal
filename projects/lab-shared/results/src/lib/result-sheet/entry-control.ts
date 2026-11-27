import { InputType, TestParameter } from '@lab-shared/models';

/** One answer of a Positive / Negative list: the two words, and their weak forms. */
const POSITIVE_NEGATIVE = /^(weak(ly)?\s+)?(positive|negative)$/i;

/**
 * A pick-list whose answers are Positive / Negative — `['Negative',
 * 'Positive']`, with a `Weakly positive` at most beside them. Mirrors the
 * server's `isPositiveNegative` (`lab-parameter.schema.ts`), which the platform
 * catalogue stores such a list by.
 */
export function isPositiveNegative(options: readonly string[] | null | undefined): boolean {
  const words = (options ?? []).map((option) => String(option).trim()).filter(Boolean);
  if (words.length < 2 || words.length > 4) return false;
  if (!words.every((word) => POSITIVE_NEGATIVE.test(word))) return false;
  return words.some((word) => /positive$/i.test(word)) && words.some((word) => /negative$/i.test(word));
}

/**
 * The control a column is ENTERED with — its `inputType`, except that a
 * Positive / Negative pick-list is answered with buttons, one press, wherever
 * the laboratory's catalogue still stores it as a `select`: a catalogue
 * imported before the platform switched those lists keeps up without an edit.
 * What is saved is the same option either way.
 */
export function entryControl(column: Pick<TestParameter, 'inputType' | 'options'>): InputType {
  if (column.inputType === 'select' && isPositiveNegative(column.options)) return 'radio';
  return column.inputType;
}
