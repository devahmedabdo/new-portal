import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';

import { SettingsStore } from '../data/settings.store';
import { LogoMark } from '../layout/components/brand/logo-mark';

/**
 * The letterhead every printed document shares.
 *
 * The old app printed by calling `window.print()` on the live page, so a
 * receipt came out with the nav bar, the search box and whatever else happened
 * to be on screen, and the lab's name only appeared because one screen had
 * hardcoded it into a `print:flex` block. Documents are their own components
 * here, rendered into the print host, and they all open the same way: who the
 * lab is, what the document is, and when it was produced.
 */
@Component({
  selector: 'app-print-sheet',
  imports: [DatePipe, LogoMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="mx-auto max-w-[190mm] p-2 text-[12px] leading-relaxed text-black">
      <header class="flex items-start justify-between gap-4 border-b-2 border-black/80 pb-3">
        <div>
          <h1 class="text-[20px] font-bold">{{ settings().labName }}</h1>
          <p class="text-[12px] font-semibold">{{ title() }}</p>
          @if (subtitle()) {
            <p class="text-[11px] opacity-70">{{ subtitle() }}</p>
          }
        </div>

        <div class="text-end text-[11px] opacity-80">
          <app-logo-mark class="mb-1 block" [size]="34"></app-logo-mark>
          @if (settings().phone) {
            <p dir="ltr">{{ settings().phone }}</p>
          }
          @if (settings().address) {
            <p>{{ settings().address }}</p>
          }
          <p>{{ now | date: 'medium' }}</p>
        </div>
      </header>

      <div class="pt-3">
        <ng-content />
      </div>

      @if (settings().receiptNote) {
        <footer class="mt-6 border-t border-black/30 pt-2 text-center text-[11px] opacity-70">
          {{ settings().receiptNote }}
        </footer>
      }
    </article>
  `,
})
export class PrintSheet {
  readonly title = input<string>('');
  readonly subtitle = input<string>('');

  protected readonly settings = inject(SettingsStore).settings;
  /** Captured once per job so a long document does not date itself twice. */
  protected readonly now = new Date();
}
