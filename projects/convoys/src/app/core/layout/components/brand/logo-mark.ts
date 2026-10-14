import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The lab's mark, inline.
 *
 * It is a component rather than `<img src="brand/logo-mini.svg">` because the
 * artwork is drawn in `currentColor`: an `<img>` renders the SVG as its own
 * document, where `currentColor` resolves to black and the mark disappears
 * against a dark sidebar. Inlined, it takes the colour of whatever it sits in.
 *
 * The same geometry is what `public/icons/*.png` and the manifest icons are
 * rasterised from, so the installed app and the in-app header agree.
 */
@Component({
  selector: 'app-logo-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex' },
  template: `
    <svg
      viewBox="0 0 100 100"
      fill="none"
      [attr.width]="size()"
      [attr.height]="size()"
      aria-hidden="true"
    >
      <g stroke="currentColor" stroke-width="17" stroke-linecap="round">
        <line x1="34" y1="22" x2="20" y2="74" />
        <line x1="54" y1="22" x2="40" y2="74" />
      </g>
      <circle cx="74" cy="64" r="14" stroke="currentColor" stroke-width="2.8" />
      <rect x="69.8" y="31" width="8.4" height="20" rx="1.6" fill="currentColor" />
      <rect x="65.5" y="24.6" width="17" height="6.8" rx="1.7" fill="currentColor" />
      <!-- The liquid: a meniscus across the bulb, closed by the bulb's own arc. -->
      <path fill="currentColor" d="M63 62 q5.5 -4.5 11 0 t11 0 A 11.2 11.2 0 0 1 63 62 Z" />
    </svg>
  `,
})
export class LogoMark {
  readonly size = input<number>(36);
}
