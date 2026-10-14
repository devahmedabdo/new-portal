import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * The house mark, as the fitness app draws it: inline in `currentColor`, so it
 * takes the colour of wherever it sits, in either theme.
 *
 * Not `<sa-icon icon="space-a">`, although it is the same drawing: the sprite
 * keeps the artwork's 1089 × 777 canvas and its wide margin, so the mark comes
 * out small inside an empty box. Here the viewBox is cropped to the drawing's
 * own bounds, and the caller sizes it by HEIGHT on the host — `class="h-6"` is
 * the mark six units tall. The tab icons in `public/brand` are the same paths,
 * white on a dark tile.
 */
@Component({
  selector: 'sa-logo',
  templateUrl: './logo.html',
  styleUrl: './logo.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'inline-block',
  },
})
export class Logo {}
