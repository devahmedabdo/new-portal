import { Component, inject, input } from '@angular/core';
import { Loading } from "../loading/loading";
import { NgClass } from '@angular/common';
import { CARD_CONFIG, CardConfig } from './card-config';
import { Icon } from '../icon/icon';

@Component({
  selector: 'sa-card',
  imports: [Loading, NgClass,Icon],
  templateUrl: './card.html',
  styleUrl: './card.scss'
})
export class Card {
  private readonly _cfg = inject(CARD_CONFIG, { optional: true }) as CardConfig | undefined;
  loading = input<boolean>(false)
  title = input<string>()
  title_icon = input<string>()
  classes = input<string>(this._cfg?.classes||'')
}
