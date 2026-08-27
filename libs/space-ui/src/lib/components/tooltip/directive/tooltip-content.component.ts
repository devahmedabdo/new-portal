import { Component, TemplateRef, computed, input, output } from '@angular/core';
import { NgClass, NgTemplateOutlet } from '@angular/common';

@Component({
  selector: 'sa-tooltip-content',
  imports: [NgClass, NgTemplateOutlet],
  template: `
    <div
      role="tooltip"
      aria-live="polite"
      class="bg-panel-inverse max-w-96  text-on-brand dark:text-neutral-900 rounded-lg relative {{ shellClass() }}"
      animate.enter="d-enter"
      (mouseenter)="mouseenter.emit()"
      (mouseleave)="mouseleave.emit()"
    >
      @if (template()) {
        <!--
          A template owns its own padding and type scale — a rich card wants
          neither the one-line inset nor text-xs.
        -->
        <ng-container *ngTemplateOutlet="template()!; context: context()"></ng-container>
      } @else {
        <div [innerHTML]="text()"></div>
      }

      <div class="absolute top-full" [ngClass]="caretClass()">
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect
            x="1.5"
            y="1.5"
            width="7"
            height="7"
            rx="2"
            fill="var(--panel-inverse)"
            transform="rotate(45 5 5)"
          />
        </svg>
      </div>
    </div>
  `,
})
export class TooltipContentComponent {
  text = input<string>('');
  /** When set, replaces `text` entirely — see `saTooltipTemplate`. */
  template = input<TemplateRef<unknown> | null>(null);
  context = input<unknown>(undefined);
  caretClass = input<string>('left-1/2 -translate-x-1/2');
  mouseenter = output<void>();
  mouseleave = output<void>();

  protected readonly shellClass = computed(() =>
    this.template() ? 'overflow-hidden' : 'text-xs py-2 px-3',
  );
}
