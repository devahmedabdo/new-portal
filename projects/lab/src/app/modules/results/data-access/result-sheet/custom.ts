import { ResultReferenceRange } from '../../../reference-profiles/data-access/reference-profiles.models';
import type { CustomRange, SheetColumn } from '../results.models';
import { PreviewInterval } from './interpret';

/**
 * A unit and a reference range typed at entry for ONE result — a sample sent
 * out, another method — without touching the catalogue. Mirrors of the tenant
 * API's rules: `ResultsService.intervalFor` (what the reading is judged
 * against) and `customReferenceRangeSchema` (what may be sent).
 */

/** What the two switches under one field hold. Off by default; the boxes start from the catalogue. */
export interface CustomEntry {
  unitOn: boolean;
  unit: string;
  rangeOn: boolean;
  from: string;
  to: string;
  text: string;
}

/** Both switches off, the boxes filled from what the catalogue says for this patient. */
export function blankCustom(column: SheetColumn): CustomEntry {
  const interval = column.interval;
  return {
    unitOn: false,
    unit: column.unit ?? '',
    rangeOn: false,
    from: interval?.normalFrom != null ? String(interval.normalFrom) : '',
    to: interval?.normalTo != null ? String(interval.normalTo) : '',
    text: interval?.displayText ?? '',
  };
}

/** An amendment starts from what was typed for the stored reading, if anything was. */
export function storedCustom(
  column: SheetColumn,
  stored: { unit?: string | null; referenceRange?: ResultReferenceRange | null } | undefined,
): CustomEntry {
  const entry = blankCustom(column);
  if (stored?.unit) Object.assign(entry, { unitOn: true, unit: stored.unit });
  const range = stored?.referenceRange;
  if (range?.source === 'custom') {
    Object.assign(entry, {
      rangeOn: true,
      from: range.normalFrom != null ? String(range.normalFrom) : '',
      to: range.normalTo != null ? String(range.normalTo) : '',
      text: range.displayText ?? '',
    });
  }
  return entry;
}

export type CustomProblem = 'unit-required' | 'unit-too-long' | 'range-empty' | 'range-not-a-number' | 'range-reversed';

const bound = (text: string): number | undefined | null => {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
};

/** Why this can not be sent as it is — the server refuses the same (422). */
export function customProblem(entry: CustomEntry | undefined): CustomProblem | null {
  if (!entry) return null;
  if (entry.unitOn) {
    const unit = entry.unit.trim();
    if (!unit) return 'unit-required';
    if (unit.length > 30) return 'unit-too-long';
  }
  if (entry.rangeOn) {
    const from = bound(entry.from);
    const to = bound(entry.to);
    if (from === null || to === null) return 'range-not-a-number';
    if (from === undefined && to === undefined && !entry.text.trim()) return 'range-empty';
    if (from !== undefined && to !== undefined && from > to) return 'range-reversed';
  }
  return null;
}

/** What is sent for the reading: nothing for a switch that is off. */
export function customPayload(entry: CustomEntry | undefined): { unit?: string; referenceRange?: CustomRange } {
  if (!entry) return {};
  const payload: { unit?: string; referenceRange?: CustomRange } = {};
  if (entry.unitOn && entry.unit.trim()) payload.unit = entry.unit.trim();
  if (entry.rangeOn) {
    const range: CustomRange = {};
    const from = bound(entry.from);
    const to = bound(entry.to);
    if (typeof from === 'number') range.normalFrom = from;
    if (typeof to === 'number') range.normalTo = to;
    if (entry.text.trim()) range.displayText = entry.text.trim();
    if (Object.keys(range).length) payload.referenceRange = range;
  }
  return payload;
}

/**
 * The interval the reading is previewed against, as the server will judge it:
 * the custom range — keeping the resolved critical limits and expected answers
 * while the unit is the parameter's — or, with a custom unit and no custom
 * range, none at all (a reading in another unit is never compared with numbers
 * in this one). Otherwise the one resolved for the patient.
 */
export function effectiveInterval(
  column: SheetColumn,
  entry: CustomEntry | undefined,
): (PreviewInterval & { displayText?: string | null }) | null {
  if (entry?.rangeOn) {
    const kept = entry.unitOn ? null : column.interval;
    const from = bound(entry.from);
    const to = bound(entry.to);
    return {
      normalFrom: typeof from === 'number' ? from : null,
      normalTo: typeof to === 'number' ? to : null,
      displayText: entry.text.trim() || null,
      criticalLow: kept?.criticalLow ?? null,
      criticalHigh: kept?.criticalHigh ?? null,
      textOptions: kept?.textOptions?.length ? kept.textOptions : undefined,
    };
  }
  if (entry?.unitOn) return null;
  return column.interval;
}

/** The unit the reading is in: the one typed for it, or the parameter's. */
export function effectiveUnit(column: SheetColumn, entry: CustomEntry | undefined): string {
  return entry?.unitOn && entry.unit.trim() ? entry.unit.trim() : (column.unit ?? '');
}
