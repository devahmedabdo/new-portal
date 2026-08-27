import {
  Directive,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  isDevMode,
  untracked,
} from '@angular/core';
import {
  outputToObservable,
  takeUntilDestroyed,
} from '@angular/core/rxjs-interop';

import { FilterField } from './filter-field.directive';
import { FilterStoreProvider } from './filter-store-provider';
import { FILTER_CONTROL, FilterControlValue } from './filter-control';
import { FilterRange } from '@space-core-http';
import { Select } from '@space-ui/ui';

/**
 * Binds a filter field's control to the page's FilterStoreProvider — the field
 * reads and writes the host itself, no page-level value/handler wiring.
 *
 * The column name is declared ONCE on the enclosing `*filterField`; the bare
 * `filterColumn` marker on the control inherits it (the control lives inside
 * the `<ng-template filterField>`, so it injects the FilterField from its
 * declaration injector). No need to repeat the name:
 *
 *   <ng-template filterField="status" [label]="…">
 *     <select filterColumn>…</select>
 *   </ng-template>
 *   <ng-template filterField="opened_at" segment="range-date" [label]="…">
 *     <app-date-range-picker variant="field" filterColumn />
 *   </ng-template>
 *
 * An explicit `filterColumn="col"` still wins (standalone use without a
 * `*filterField`, or to override). Three control kinds are supported, all
 * routed through the host's GENERIC `setFilter(column, segment, value)` /
 * `filterValue(column, segment)` using the field's declared segment:
 *  - any control providing `FILTER_CONTROL` (date range, future pickers) —
 *    the directive never imports the concrete component;
 *  - SelectBox (through its ControlValueAccessor);
 *  - native `<select>`/`<input>`.
 * Not for form-bound fields — it claims the CVA / change hook.
 *
 * Without a FilterStoreProvider the field is INERT (dev-mode warning).
 */
@Directive({
  selector: '[filterColumn]',
  host: { '(change)': 'onNativeChange($event)' },
})
export class FilterColumn {
  /** Explicit column override; empty = inherit from the enclosing `*filterField`. */
  readonly filterColumn = input<string>('');

  private readonly field = inject(FilterField, { optional: true });
  private readonly host = inject(FilterStoreProvider, { optional: true });
  private readonly control = inject(FILTER_CONTROL, {
    optional: true,
    self: true,
  });
  private readonly selectBox = inject(Select, { optional: true, self: true });
  private readonly el = inject(ElementRef<HTMLElement>);

  /** Column key: explicit input wins, else the enclosing `*filterField`'s column. */
  private readonly column = computed(
    () => this.filterColumn() || this.field?.column() || '',
  );
  /** Backend segment this field writes to (defaults to a scalar column). */
  private readonly segment = computed(() => this.field?.segment() ?? 'column');

  constructor() {
    const host = this.host;
    if (!host) {
      if (isDevMode()) {
        console.warn(
          '[filterColumn] No FilterStoreProvider — the field is inert. Set ' +
            '`filter: { active: true }` in provideDataTable() (or provide ' +
            'FilterStoreProvider) to connect it.',
        );
      }
      return;
    }

    if (isDevMode() && !this.column()) {
      console.warn(
        '[filterColumn] No column — add a value `filterColumn="col"` or wrap ' +
          'the control in a `<ng-template filterField="col">`.',
      );
    }

    // Custom control implementing FILTER_CONTROL (date range, future pickers).
    if (this.control) {
      const control = this.control;
      control.registerFilterChange((value) => {
        host.setFilter(this.column(), this.segment(), value);
        this.registerDisplay(
          value == null
            ? ''
            : (control.filterDisplay?.(value) ?? stringify(value)),
        );
      });
      // Host → control: reflect the applied value (reset, apply, URL restore).
      effect(() => {
        const value = host.filterValue(this.column(), this.segment());
        untracked(() => control.writeFilterValue(value));
      });
      return;
    }

    if (this.selectBox) {
      this.selectBox.registerOnChange((value:any) =>
        host.setFilter(
          this.column(),
          this.segment(),
          value as FilterControlValue,
        ),
      );

      outputToObservable(this.selectBox.chosed)
        .pipe(takeUntilDestroyed())
        .subscribe((option) =>
          this.registerDisplay(
            option ? (option.label?.() ?? String(option.value?.())) : '',
          ),
        );
    }
    // Host → field. Also re-syncs after reset/apply and on URL restore.
    // untracked: writeValue reads AND writes SelectBox.selection — tracked,
    // the effect would depend on a signal it rewrites and loop forever.
    effect(() => {
      const raw = host.filterValue(this.column(), this.segment());
      untracked(() => {
        if (this.selectBox) {
          this.selectBox.writeValue(toIds(raw));
        } else {
          (
            this.el.nativeElement as HTMLSelectElement | HTMLInputElement
          ).value = raw == null ? '' : String(raw);
        }
      });
    });
  }

  protected onNativeChange(event: Event): void {
    if (!this.host || this.control || this.selectBox) return; // those report through their own hooks
    const target = event.target as HTMLSelectElement | HTMLInputElement;
    this.host.setFilter(this.column(), this.segment(), target.value);
    // Native <select>: the selected option's TEXT; inputs: the raw value.
    const display =
      target instanceof HTMLSelectElement
        ? (target.selectedOptions[0]?.text ?? target.value)
        : target.value;
    this.registerDisplay(target.value ? display : '');
  }

  /**
   * Record the field's human-readable label + display so a report export can
   * name the applied filter in plain text. No-op when the host doesn't track
   * displays (only ListStore-backed lists with export do).
   */
  private registerDisplay(display: string): void {
    this.host?.setColumnDisplay?.(this.column(), {
      label: this.field?.label() ?? '',
      display,
    });
  }
}

/** Host values may be ids ('1'/'1,2' from URL, or number[]) ; SelectBox wants ids. */
function toIds(raw: FilterControlValue | null): number | number[] | null {
  if (raw == null) return null;
  if (Array.isArray(raw)) return raw.map(Number);
  if (typeof raw === 'string')
    return raw.includes(',') ? raw.split(',').map(Number) : Number(raw);
  if (typeof raw === 'number') return raw;
  return null;
}

/** Fallback plain-text display for a value a control didn't render itself. */
function stringify(value: FilterControlValue): string {
  if (Array.isArray(value)) return value.join(',');
  if (typeof value === 'object') {
    const range = value as FilterRange;
    return [range.from, range.to].filter(Boolean).join(' ');
  }
  return String(value);
}
