/**
 * Makes sure the icon sprite is in the document BEFORE the first screen paints.
 *
 * `<sa-icon>` used to render `<use href="icons/icons.svg#save">`, an external
 * SVG reference. That reference is resolved by the browser's SVG resource
 * loader rather than by the page's own fetching, and that loader is the one
 * part of the pipeline that does not reliably reach the service worker: the app
 * shell, its translations and its fonts all come back from the cache offline,
 * and every icon comes back blank. (WebKit is worse — it has never supported
 * external `<use>` references at all, online or off.)
 *
 * The inlining itself now lives in `IconSpriteService`, which every app shares:
 * it fetches the sprite once with `fetch()` — which the service worker does
 * intercept — parks it in the document and points icons at `#save`. All this
 * app adds is the timing. Without it the sprite is fetched lazily by the first
 * icon that renders, which is fine online and one avoidable blank frame here.
 *
 * It degrades honestly: if the fetch or the parse fails, the service leaves
 * icons on the external file and everything behaves as it did before.
 */
import { EnvironmentProviders, Injectable, inject, makeEnvironmentProviders, provideAppInitializer } from '@angular/core';
import { IconSpriteService } from '@space/ui';

/** Where `angular.json` copies `libs/space-ui/assets/icons/icons.svg` to. */
const SPRITE_URL = 'icons/icons.svg';

@Injectable({ providedIn: 'root' })
export class InlineIconSprite {
  private readonly sprite = inject(IconSpriteService);

  /** Resolves true when icons can be addressed as `#id`. */
  async inline(): Promise<boolean> {
    await this.sprite.loadSprite(SPRITE_URL);
    return this.sprite.status(SPRITE_URL) === 'inlined';
  }
}

/** Inline the sprite before the first screen paints. */
export function provideInlineIconSprite(): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideAppInitializer(() => inject(InlineIconSprite).inline()),
  ]);
}
