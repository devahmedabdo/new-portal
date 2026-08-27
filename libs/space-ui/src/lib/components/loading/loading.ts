import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { Color } from '../../interfaces/colors';
import { LOADING_CONFIG, LoadingConfig } from './loading-config';

@Component({
  selector: 'sa-loading',
  imports: [NgTemplateOutlet],
  templateUrl: './loading.html',
  styleUrl: './loading.scss'
})
export class Loading {
  private readonly _cfg = inject(LOADING_CONFIG, { optional: true }) as LoadingConfig | undefined;

  classes = input<string>(this._cfg?.classes ?? 'h-60')
  size = input<string>(this._cfg?.size ?? 'size-5')
  color = input<Color>(this._cfg?.color ?? 'success')
  text = input<string>(this._cfg?.text ?? '')
  small = input<boolean>(this._cfg?.small ?? false)
  circles = input<boolean>(this._cfg?.circles ?? false)
  colorClass = computed(() =>
    this.small() && this.circles() ? '' : this.COLOR_MAP[this.color()]
  );
  COLOR_MAP: Record<Color, string> = {
    success: 'text-success-500 dark:text-success-400',
    error: 'text-error-500 dark:text-error-400',
    warning: 'text-warning-500 dark:text-warning-400',
    neutral: 'text-ink-secondary',
    primary: 'text-primary-500 dark:text-primary-400',
    secondary: 'text-secondary-500 dark:text-secondary-400',
  };
  random = Math.floor(Math.random() * 1_000_000).toString();
}
