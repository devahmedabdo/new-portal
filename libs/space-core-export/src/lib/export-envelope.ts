import { LocalizedText } from '@space-core-translate';

/**
 * The export formats the renderer understands. `pdf` and `print` both go
 * through the browser print pipeline (Save as PDF); `csv` and `xlsx`
 * download a file.
 */
export type ExportFormat = 'csv' | 'xlsx' | 'pdf' | 'print';

/**
 * Per-column total behavior, keyed by the header's index or its (localized)
 * text. Lets a page force a column to (not) participate in the totals row and
 * choose how the sum is formatted — overriding the renderer's auto-detection.
 */
export interface ExportColumnSpec {
  /** Force-include (true) or force-exclude (false) from the totals row. */
  summable?: boolean;
  /** How the column's total is formatted. Default `number`. */
  sumFormat?: 'money' | 'number';
}

/**
 * The normalized shape the renderer consumes — parsed from the backend's
 * positional array envelope (see `parseEnvelope`).
 */
export interface ExportEnvelope {
  /** Report title, localized — used as the file/sheet/print title. */
  name: LocalizedText;
  /** Human-readable applied filters, already resolved by the frontend. */
  filters?: Record<string, string>;
  /** Column headers, localized — the renderer picks the active language. */
  headers: LocalizedText[];
  /** Row cells, parallel to `headers`. */
  rows: (string | number)[][];
}

/**
 * The backend `ExportService` streams an inline JSON ARRAY for small reports:
 *
 *   [ name{ar,en}, filters?{…}|string, headers:[{ar,en}…], …rows:(string|number)[] ]
 *
 * `item0` is the name; an optional second item is the filters (object — the
 * frontend's human-readable map — or a pre-rendered caption string); the next
 * item is the headers array; every remaining item is a row.
 *
 * For large reports it instead returns an async envelope
 * `{ message, extra: { export: true } }` (the report is queued → My Documents).
 *
 * Returns the parsed envelope, or `null` when the payload is the async marker
 * (callers detect that via `isQueuedExport` to branch on the toast).
 */
export function parseEnvelope(raw: unknown): ExportEnvelope | null {
  if (isQueuedExport(raw)) return null;
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const items = [...raw];
  const name = toLocalized(items.shift());

  // Optional filters: an object map (the frontend's labels) or a caption
  // string. A bare array here would be the headers, not filters.
  let filters: Record<string, string> | undefined;
  const next = items[0];
  if (next && typeof next === 'object' && !Array.isArray(next)) {
    filters = toStringRecord(next as Record<string, unknown>);
    items.shift();
  } else if (typeof next === 'string') {
    filters = { '': next };
    items.shift();
  }

  const headers = Array.isArray(items[0]) ? (items.shift() as unknown[]).map(toLocalized) : [];
  const rows = items.filter(Array.isArray).map((row) => (row as unknown[]).map(toCell));

  return { name, filters, headers, rows };
}

/** True when the payload is the queued/async marker (`extra.export === true`). */
export function isQueuedExport(raw: unknown): raw is { message?: string; extra: { export: true } } {
  return (
    !!raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    (raw as { extra?: { export?: unknown } }).extra?.export === true
  );
}

/** Coerce a value (object or string) into a LocalizedText. */
function toLocalized(value: unknown): LocalizedText {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const v = value as { ar?: unknown; en?: unknown };
    const ar = v.ar != null ? String(v.ar) : '';
    const en = v.en != null ? String(v.en) : '';
    return { ar: ar || en, en: en || ar };
  }
  const text = value == null ? '' : String(value);
  return { ar: text, en: text };
}

function toStringRecord(value: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) out[key] = raw == null ? '' : String(raw);
  return out;
}

function toCell(value: unknown): string | number {
  return typeof value === 'number' ? value : value == null ? '' : String(value);
}