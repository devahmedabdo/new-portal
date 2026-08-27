import { Component, inject, input } from '@angular/core';
import { Loading } from "../loading/loading";
import { NgClass } from '@angular/common';
import { CARD_CONFIG, CardConfig } from './card-config';
import { Icon } from '../icon/icon';
import { Tone } from '../tone/tone';
import { Color } from '../../interfaces/colors';

/**
 * A padded panel, optionally with a header.
 *
 * The header reads start-to-end: the icon in a `<sa-tone>`, then the title and
 * description stacked beside it, then whatever the caller projects into
 * `[title-end]` — pushed to the far end for the actions that belong with a
 * title rather than with the body:
 *
 *   <sa-card title="Plans" description="What a new client may be sold"
 *            title_icon="dashboard" color="success">
 *     <sa-btn title-end icon="plus"></sa-btn>
 *     …
 *   </sa-card>
 *
 * The header row only exists when there is a title, a description or an icon,
 * so a bare `<sa-card>` stays a plain panel. `[title-end]` content therefore
 * needs one of those three to sit next to.
 */
@Component({
  selector: 'sa-card',
  imports: [Loading, NgClass,Icon,Tone],
  templateUrl: './card.html',
  styleUrl: './card.scss'
})
export class Card {
  private readonly _cfg = inject(CARD_CONFIG, { optional: true }) as CardConfig | undefined;
  loading = input<boolean>(false)
  title = input<string>()
  description = input<string>()
  title_icon = input<string>()
  /** Tone behind the header icon; ignored when there is no icon. */
  color = input<Color>(this._cfg?.color ?? 'primary')
  classes = input<string>(this._cfg?.classes||'')
}
