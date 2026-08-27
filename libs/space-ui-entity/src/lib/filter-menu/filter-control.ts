import { InjectionToken } from '@angular/core';

import { FilterRange, FilterValue } from '@space-core-http';

/**
 * Backend filter segments — one per `HasFilter.php` branch. A filter field
 * declares which one it writes to; the store routes the value accordingly.
 * This set is fixed by the backend, so it does NOT grow per UI control.
 */
export type FilterSegment = 'column' | 'fetch' | 'scope' | 'range-date' | 'range-time';

/** Any value a filter control can hold, across every segment. */
export type FilterControlValue = FilterValue | FilterRange | boolean;

/** A filter field's identity: its key + the segment it writes to. */
export interface FilterRef {
  column: string;
  segment: FilterSegment;
}

/**
 * The contract a CUSTOM filter control implements so `[filterColumn]` can drive
 * it WITHOUT importing the concrete component — the filter analogue of
 * `ControlValueAccessor`. Provide it on the component:
 *
 *   @Component({
 *     providers: [{ provide: FILTER_CONTROL, useExisting: forwardRef(() => MyPicker) }],
 *   })
 *
 * Native `<select>`/`<input>` and SelectBox are handled by the directive
 * directly; everything else (date range, a future time- or number-range
 * picker) plugs in here. The control speaks in `FilterControlValue` — the
 * field's `segment` decides where that value lands, so one control (e.g. a
 * range picker emitting `{from,to}`) serves both `range-date` and `range-time`.
 */
export interface FilterControl {
  /** Push the host's applied value into the control (apply / reset / URL restore). */
  writeFilterValue(value: FilterControlValue | null): void;
  /** Register the callback fired when the user edits the value. */
  registerFilterChange(onChange: (value: FilterControlValue | null) => void): void;
  /** Optional plain-text rendering of a value, for report-export filter labels. */
  filterDisplay?(value: FilterControlValue | null): string;
}

export const FILTER_CONTROL = new InjectionToken<FilterControl>('FILTER_CONTROL');
