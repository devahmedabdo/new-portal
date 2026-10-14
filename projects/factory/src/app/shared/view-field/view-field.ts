import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * One label and its value, as text.
 *
 * ## Why a record you cannot edit must not be shown as a form
 *
 * A disabled input still reads as an input: it invites a click, it looks like
 * the field is merely waiting for something, and on a cancelled production
 * order that is a lie the screen keeps telling. Somebody has to try, fail, and
 * infer the rule. Rendering the value as text says "this is a record, not a
 * draft" before anybody touches it.
 *
 * ## It renders a dash, never an empty row
 *
 * A blank cell is ambiguous — did nobody fill it in, or did the screen fail to
 * load it? The dash is the answer to the first, and it keeps a definition list
 * from collapsing into ragged gaps when half the optional fields are unset.
 *
 * ## Numbers are values, not a special case
 *
 * There was a `numeric` input that forced `dir="ltr"` and tabular figures onto a
 * value. It is gone: every value now reads at the START of its field in the
 * page's own direction, so a definition list has one alignment rather than two.
 */
@Component({
  selector: 'app-view-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dt class="text-xs text-ink-secondary">{{ label() }}</dt>
    <dd class="mt-1 text-sm text-ink">
      <!--
        The value/dash choice lives INSIDE the fallback, not around it.
        Outside, a caller who projects its own markup and passes no value
        input would fail the check and get a dash rendered over its content.
      -->
      <ng-content>
        @if (hasValue()) {
          {{ value() }}
        } @else {
          <span class="text-ink-muted">—</span>
        }
      </ng-content>
    </dd>
  `,
  host: { class: 'block' },
})
export class ViewField {
  readonly label = input.required<string>();
  /** Omit and project content instead when the value needs its own markup. */
  readonly value = input<string | number | null | undefined>(null);

  /**
   * `0` and `false` are values. Only null, undefined and the empty string are
   * absences — a produced quantity of zero is a fact worth showing, and
   * treating it as missing would hide a line that has made nothing yet.
   */
  protected hasValue = computed(() => {
    const value = this.value();
    return value !== null && value !== undefined && value !== '';
  })
}
