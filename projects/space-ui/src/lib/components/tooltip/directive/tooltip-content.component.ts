import { Component, input, output, signal } from '@angular/core';
import { NgClass } from '@angular/common';

@Component({
  selector: 'sa-tooltip-content',
  imports: [NgClass],
  template: `
    <div
      role="tooltip"
      aria-live="polite"
      class="bg-neutral-900 max-w-96 text-white rounded-lg py-2 px-3 relative"
        animate.enter="d-enter"     
      (mouseenter)="mouseenter.emit()"
      (mouseleave)="mouseleave.emit()"
    >
      <div [innerHTML]="text()"></div>

      <div class="absolute top-full" [ngClass]="caretClass()">
        <svg width="10" height="5" viewBox="0 0 10 5" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M6.6 3.86667C5.8 4.93333 4.2 4.93333 3.4 3.86667L0.5 0L9.5 6.05683e-07L6.6 3.86667Z"
            fill="var(--neutral-900)"
          />
        </svg>
      </div>
    </div>
  `,
  styleUrl: '../../../animations/css/up-down.css',

})
export class TooltipContentComponent {
  text = input.required<string>();
  caretClass = input<string>('left-1/2 -translate-x-1/2');
  mouseenter = output<void>();
  mouseleave = output<void>();
}