import { Localized,localize } from '@space-core-translate';

/**
 * One control's contribution to the human-readable change-stack: how to label
 * the field and how to turn its CURRENT value into a display string. The
 * FormStore reads this registry to diff the form against its saved baseline
 * and render entries a user can actually read — `Category: Beverages → Coffee`,
 * not `cat_id: 4 → 7`.
 */
export interface FieldDisplay {
  /** Dotted control path (e.g. `cat_id`, `lines.0.qty`). */
  path: string;
  /** Already-translated field label (e.g. the form-field's [label]). */
  label: string;
  /**
   * Turn a control value into its display string. For id-valued controls bound
   * to a SelectBox this resolves the PICKED OPTION's label, never the id.
   */
  formatValue: (value: unknown) => string;
}

/**
 * Per-FormStore registry of field displays, keyed by control path. The
 * form-field (or [appFormField] register directive) writes each control's
 * `{ label, formatValue }` here on init; the store reads it when building the
 * change-stack. A plain Map (not a signal) — registration happens once at
 * field setup and the store only reads it lazily while diffing.
 */
export class FieldDisplayRegistry {
  private readonly entries = new Map<string, FieldDisplay>();

  /** Register (or replace) one control's display. */
  register(display: FieldDisplay): void {
    this.entries.set(display.path, display);
  }

  /** Drop a control's display (field destroyed / removed from the form). */
  unregister(path: string): void {
    this.entries.delete(path);
  }

  get(path: string): FieldDisplay | undefined {
    return this.entries.get(path);
  }

  /** Human label for a path — falls back to the raw path when unregistered. */
  label(path: string): string {
    return this.entries.get(path)?.label ?? path;
  }

  /** Display string for a value at a path — uses the field's formatter, else the default. */
  format(path: string, value: unknown): string {
    const display = this.entries.get(path);
    return display ? display.formatValue(value) : defaultFormatValue(value);
  }
}

/**
 * Transloco keys the default formatter emits, so callers/the store can resolve
 * them. The store maps booleans to `form.yes`/`form.no` and empties to a dash.
 */
export const FIELD_DISPLAY_KEYS = {
  yes: 'form.yes',
  no: 'form.no',
  empty: '—',
} as const;

/**
 * Default value→display: empty/null → em dash, boolean → a yes/no TOKEN that
 * the store translates, otherwise `String(value)`. Returning the token (not a
 * translated string) keeps this pure and free of the i18n service; the
 * FormStore swaps the token for `t('form.yes')` / `t('form.no')` when it has
 * the translator. Objects fall back to a localized-text resolve when shaped
 * like `{ ar, en }`, else JSON — callers should register a `formatValue` for
 * anything richer.
 */
export function defaultFormatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return FIELD_DISPLAY_KEYS.empty;
  if (typeof value === 'boolean') return value ? FIELD_DISPLAY_KEYS.yes : FIELD_DISPLAY_KEYS.no;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  if (isLocalized(value)) return localize(value as Localized, 'en');
  return JSON.stringify(value);
}

function isLocalized(value: unknown): value is Localized{
  return typeof value === 'object' && value !== null && ('ar' in value || 'en' in value);
}

/**
 * Build a `formatValue` for an id-valued control (a SelectBox) that resolves
 * the PICKED OPTION's label, not the id — so the change-stack reads
 * `Category: Beverages → Coffee`. Pass a label lookup the page keeps fresh
 * (e.g. a signal/Map built from the SelectBox's `selected` output, the
 * loaded row's embedded option, and any `initialOption`):
 *
 *   readonly catLabels = signal(new Map<number, string>());
 *   protected readonly categoryDisplay = selectLabelDisplay(() => this.catLabels());
 *   // on (selected): this.catLabels.update(m => new Map(m).set(opt.id, opt.label));
 *   <app-form-field [displayWith]="categoryDisplay" …>
 *
 * Unknown ids fall back to `#id`, then to the em dash for null/empty.
 */
export function selectLabelDisplay(
  labels: () => Map<number, string> | ReadonlyMap<number, string>,
): (value: unknown) => string {
  return (value: unknown) => {
    if (value === null || value === undefined || value === '') return FIELD_DISPLAY_KEYS.empty;
    if (Array.isArray(value)) {
      const text = value
        .map((id) => labels().get(Number(id)) ?? `#${id}`)
        .join(', ');
      return text || FIELD_DISPLAY_KEYS.empty;
    }
    const id = Number(value);
    return labels().get(id) ?? `#${value}`;
  };
}
