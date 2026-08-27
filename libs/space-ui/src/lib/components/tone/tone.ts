import { Component, ElementRef, computed, effect, inject, input } from '@angular/core';
import { Color } from '../../interfaces/colors';
import { getColorVars } from '../../utils/color-vars.util';
import {
  NEUTRAL_TONE_VARIANTS,
  TONE_CONFIG,
  TONE_VARIANTS,
  ToneConfig,
  ToneVariant,
} from './tone-config';

/**
 * The colour container. It owns background, text and border colour for a
 * `Color` — in light *and* dark — and nothing else. Padding, radius, size and
 * layout stay with whoever is using it.
 *
 * Wrap content in it and the content needs no colour classes of its own:
 *
 *   <sa-tone color="error" classes="flex gap-1 rounded-lg px-2 py-1">
 *     Payment failed
 *   </sa-tone>
 *
 * Icons and text inside inherit `currentColor`, so a badge, an alert and a
 * status chip all get the same treatment from the same place. When the shade
 * pairs need to change, they change here (`TONE_VARIANTS`) rather than in
 * every template that happens to render a colour.
 *
 * The host element is the container itself — there is no wrapper div — so
 * classes written on the tag are merged with the ones the tone applies.
 */
@Component({
  selector: 'sa-tone',
  templateUrl: './tone.html',
  host: {
    '[class]': 'toneClasses()',
  },
})
export class Tone {
  private readonly _cfg = inject(TONE_CONFIG, { optional: true }) as ToneConfig | undefined;
  private readonly _el = inject<ElementRef<HTMLElement>>(ElementRef);

  classes = input<string>(this._cfg?.classes ?? '');
  color = input<Color | ''>(this._cfg?.color ?? 'neutral');
  variant = input<ToneVariant>(this._cfg?.variant ?? 'soft');
  bordered = input<boolean>(this._cfg?.bordered ?? false);

  /** An empty colour is not an error — it just means "base surface". */
  protected readonly resolved = computed<Color>(() => this.color() || 'neutral');

  protected readonly toneClasses = computed(() => {
    const map = this.resolved() === 'neutral' ? NEUTRAL_TONE_VARIANTS : TONE_VARIANTS;
    return [map[this.variant()], this.bordered() ? 'border' : '', this.classes()]
      .filter(Boolean)
      .join(' ');
  });

  constructor() {
    // Scope `--color-50 … --color-950` onto the host so the variant strings
    // resolve. setProperty is used directly because custom properties are not
    // style *properties* — they never survive a plain style binding.
    effect(() => {
      const el = this._el.nativeElement;
      for (const [prop, value] of Object.entries(getColorVars(this.resolved()))) {
        el.style.setProperty(prop, value);
      }
    });
  }
}
