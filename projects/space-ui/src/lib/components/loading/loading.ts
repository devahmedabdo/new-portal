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
  btn = input<boolean>(this._cfg?.btn ?? false)
  circles = input<boolean>(this._cfg?.circles ?? true)
  colorClass = computed(() =>
    this.btn() && this.circles() ? '' : this.COLOR_MAP[this.color()]
  );
  COLOR_MAP: Record<Color, string> = {
    success: 'text-success-500',
    error: 'text-error-500',
    warning: 'text-warning-500',
    info: 'text-info-500',
    primary: 'text-primary-500',
    secondary: 'text-secondary-500',
  };
  random = Math.floor(Math.random() * 1_000_000).toString();
}
