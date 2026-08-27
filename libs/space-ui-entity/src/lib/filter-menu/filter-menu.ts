import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChildren,
  effect,
  inject,
  input,
  isDevMode,
  output,
  signal,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { FilterField } from './filter-field.directive';
import { FilterStoreProvider } from './filter-store-provider';
import { FilterRef } from './filter-control';
import { TooltipDirective, Icon, Popup, Btn, Selection } from '@space-ui/ui';

/**
 * List filters in two layouts, both fed by the same `FilterStoreProvider` host
 * and the same `[filterColumn]` fields:
 *
 * Both layouts take the SAME `*filterField` declarations (one `[label]` per
 * field) — only `[expand]` differs:
 * - FUNNEL (default, `expand = 0`): a trigger button opens an overlay panel; the
 *   menu renders each field's label as a `<span>`. (Raw `<ng-content>` is still
 *   accepted as a fallback.)
 * - EXPANDED (`[expand]="5"`, for reports): up to N PRIMARY fields render inline
 *   (label as a tooltip); the rest are OPTIONAL behind an icon "+ Filter"
 *   dropdown of on/off toggles. Activating one reveals + keeps it; toggling off
 *   removes it. A field with a value is always shown (covers URL restore).
 *   `required` fields are always inline and disable Apply until they have a
 *   value; an applied field gets a brand ring.
 *
 * Because fields live in TemplateRefs, an inactive overflow field is never
 * created — no API calls until the user activates it.
 *
 * Connected mode (preferred): under a FilterStoreProvider the menu serves itself
 * — badge from the host's declared columns, reset/apply straight to the host,
 * manual mode from the host's flag. Standalone: the `count`/`manualApply` inputs
 * and `reset`/`apply` outputs are the fallback.
 */
@Component({
  selector: 'app-filter-menu',
  imports: [OverlayModule, NgTemplateOutlet, Btn, TranslocoDirective, Popup, Icon, Selection, TooltipDirective],
  templateUrl: './filter-menu.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FilterMenu {
  private readonly host = inject(FilterStoreProvider, { optional: true });

  /**
   * Expanded (inline) layout for reports: the NUMBER is the max PRIMARY
   * fields shown inline before the rest spill into the "+ Filter" overflow
   * dropdown (e.g. `[expand]="5"`). 0 (default) = funnel button + panel.
   */
  readonly expand = input<number>(0);

  /** Expanded layout active (`expand > 0`). */
  protected readonly isExpanded = computed(() => this.expand() > 0);

  /** Override the host's declared filter columns (rarely needed). */
  readonly columns = input<readonly string[]>([]);
  /** Active filter count — standalone fallback when no host is provided. */
  readonly count = input<number>(0);
  /** Manual-apply toggle — standalone fallback when no host is provided. */
  readonly manualApply = input<boolean>(false);

  readonly reset = output<void>();
  /** Apply clicked (manual mode) — emitted after the host commit, if any. */
  readonly apply = output<void>();

  /** Declared filter fields — drives expanded mode and the funnel-with-labels panel. */
  protected readonly fields = contentChildren(FilterField, { descendants: true });

  protected readonly open = signal(false);
  /** Expanded mode: the "+ Filter" overflow dropdown. */
  protected readonly addOpen = signal(false);

  /** Session-local set of overflow columns the user explicitly revealed (kept). */
  private readonly activated = signal<ReadonlySet<string>>(new Set());

  /** Primaries shown inline by position (the first `expand`). */
  private readonly primaryInline = computed(
    () => new Set(this.fields().filter((f) => f.primary()).slice(0, this.expand())),
  );

  /** Always inline (not toggleable): required, or an in-limit primary. */
  private isAlwaysInline(field: FilterField): boolean {
    return field.required() || this.primaryInline().has(field);
  }

  /** Optional (toggleable) fields — everything not always inline; the overflow list. */
  protected readonly optionalFields = computed(() =>
    this.fields().filter((field) => !this.isAlwaysInline(field)),
  );

  /** Fields rendered inline: always-inline + activated/valued optional fields. */
  protected readonly inlineFields = computed(() =>
    this.fields().filter((field) => this.isAlwaysInline(field) || this.isShown(field)),
  );

  protected readonly hasOverflow = computed(() => this.optionalFields().length > 0);

  /** Manual Apply gating: every required field must have a (draft) value. */
  protected readonly canApply = computed(() =>
    this.fields()
      .filter((f) => f.required())
      .every((f) => this.host?.filterValue(f.column(), f.segment()) != null),
  );

  /**
   * A list fetch is in flight — drives the progress spinner on the Apply and
   * Reset buttons (the system's standard `[appLoading]` pattern). False when
   * there is no host or nothing is loading.
   */
  protected readonly isLoading = computed(() => this.host?.fetching() ?? false);

  /**
   * Badge + trigger highlight: APPLIED filters only, never drafts. In
   * expanded mode the declared `*filterField` columns are the source of
   * truth (so committed overflow filters are always counted and Reset stays
   * reachable, even if the store's `filter.columns` is incomplete).
   */
  protected readonly badge = computed(() => {
    if (!this.host) return this.count();
    const refs: FilterRef[] = this.columns().length
      ? this.columns().map((column) => ({ column, segment: 'column' }))
      : this.fields().length
        ? this.fields().map((field) => ({ column: field.column(), segment: field.segment() }))
        : this.host.filterColumns.map((column) => ({ column, segment: 'column' }));
    return this.host.activeFilters(refs);
  });

  protected readonly isManual = computed(() => this.host?.manualFilters ?? this.manualApply());

  protected readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 6 },
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 6 },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -6 },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -6 },
  ];

  constructor() {
    if (isDevMode()) {
      effect(() => {
        const primaries = this.fields().filter((f) => f.primary()).length;
        if (this.isExpanded() && primaries > this.expand()) {
          console.warn(
            `[filter-menu] ${primaries} primary filters exceed expand=${this.expand()} — ` +
            'the extras spill into the "+ Filter" overflow dropdown.',
          );
        }
      });
    }
  }

  /** An optional field shows inline when explicitly activated OR it has a (draft) value. */
  protected isShown(field: FilterField): boolean {
    const column = field.column();
    return this.activated().has(column) || this.host?.filterValue(column, field.segment()) != null;
  }

  /** Expanded mode: the field's column has a COMMITTED value — brand accent. */
  protected isApplied(field: FilterField): boolean {
    return (this.host?.activeFilters([{ column: field.column(), segment: field.segment() }]) ?? 0) > 0;
  }

  /** Overflow toggle: reveal (keep) an optional field, or remove it entirely. */
  protected toggle(field: FilterField): void {
    const column = field.column();
    if (this.isShown(field)) {
      this.activated.update((set) => {
        const next = new Set(set);
        next.delete(column);
        return next;
      });
      // Explicit removal: drop the field from draft AND applied at once so the
      // field, badge, URL and data fold together (not staged) in either mode.
      this.host?.removeFilter(column, field.segment());
    } else {
      this.activated.update((set) => new Set(set).add(column));
    }
  }

  protected onReset(): void {
    this.open.set(false);
    this.addOpen.set(false);
    // Keep activated overflow fields revealed (still toggled-on in the dropdown);
    // reset only clears their VALUES, it does NOT remove them from the row.
    // With required filters, reset must NOT fetch: clearing them would leave the
    // query invalid, so we return to idle and the user re-picks + Applies.
    const hasRequired = this.fields().some((f) => f.required());
    this.host?.clearFilters(!hasRequired);
    this.reset.emit();
  }

  protected onApply(): void {
    this.open.set(false);
    this.host?.commitFilters();
    this.apply.emit();
  }
}
