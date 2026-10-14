import { ResultFlag } from '../../../../core/models/lis.enums';
import { InterpretationRule, TestParameter } from '../../../test-catalog/data-access/test-catalog.models';

/**
 * What a typed value reads as — normal, low, critically high, positive.
 * Mirrors the server's `libs/shared/src/labs/parameters/interpret.ts`; see
 * `index.ts` for why.
 */

/** The interval a value is compared against — already chosen for the patient. */
export interface PreviewInterval {
  normalFrom?: number | null;
  normalTo?: number | null;
  criticalLow?: number | null;
  criticalHigh?: number | null;
  textOptions?: string[];
}

/** A real number — not NaN, not a string that looks like one. Shared with the entry checks. */
export function isNumber(value: unknown): value is number {
  return typeof value === 'number' && !Number.isNaN(value);
}

/** Critical first — a panic value must never preview as merely low. */
export function previewNumeric(value: number, interval?: PreviewInterval | null): ResultFlag {
  if (!interval || !isNumber(value)) return 'normal';
  if (isNumber(interval.criticalLow) && value < interval.criticalLow) return 'critical_low';
  if (isNumber(interval.criticalHigh) && value > interval.criticalHigh) return 'critical_high';
  if (isNumber(interval.normalFrom) && value < interval.normalFrom) return 'low';
  if (isNumber(interval.normalTo) && value > interval.normalTo) return 'high';
  return 'normal';
}

/** Negative wording is tested first: "non-reactive" contains "reactive". */
function wordFlag(value: string): ResultFlag | undefined {
  if (
    value.includes('negative') ||
    value.includes('non-reactive') ||
    value.includes('non reactive') ||
    value.includes('not detected') ||
    value.includes('nil') ||
    value === '-'
  ) {
    return 'negative';
  }
  if (value.includes('positive') || value.includes('reactive') || value.includes('detected') || value === '+') {
    return 'positive';
  }
  return undefined;
}

export function previewQualitative(
  text: string,
  rules: InterpretationRule[] | undefined,
  interval?: PreviewInterval | null,
): ResultFlag {
  const value = String(text ?? '').trim().toLowerCase();
  if (!value) return 'normal';
  const rule = (rules ?? []).find((r) => String(r.when ?? '').trim().toLowerCase() === value);
  if (rule) return rule.flag;
  if (interval?.textOptions?.length) {
    const normal = interval.textOptions.some((o) => String(o).trim().toLowerCase() === value);
    return normal ? 'normal' : (wordFlag(value) ?? 'high');
  }
  return wordFlag(value) ?? 'normal';
}

/**
 * What a typed value will read as, or null while there is nothing to read.
 * Blank is null rather than "normal" on purpose — an empty row showing a green
 * "normal" badge reads as a result somebody entered.
 */
export function previewFlag(
  column: TestParameter,
  raw: string,
  interval?: PreviewInterval | null,
): ResultFlag | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  if (column.valueType === 'text' || column.valueType === 'boolean') {
    return previewQualitative(text, column.interpretation, interval);
  }
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) return previewQualitative(text, column.interpretation, interval);
  return previewNumeric(numeric, interval);
}
