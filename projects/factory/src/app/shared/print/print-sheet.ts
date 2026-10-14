import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';

import { CompanyProfileStore } from '../../modules/settings/data-access/company-profile.store';

/**
 * The letterhead every printed document sits inside.
 *
 * ## 186 mm, not 210
 *
 * `styles.scss` sets `@page { size: A4; margin: 12mm }`, so the printable width
 * is 210 − 24 = **186 mm**. `@page` is a document-level rule and cannot be set
 * per component, so this is the budget and there is no negotiating it from
 * here. (The convoys shell this is modelled on uses `190mm` and is already
 * 4 mm over.)
 *
 * ## Literal black, never a design token
 *
 * Tailwind works inside `#print-root` — it is the same document — but a
 * tokenised colour follows the app's theme, and a factory reading its books in
 * dark mode would print white text on white paper. Every colour here is
 * `black`, `white` or an opacity of black.
 *
 * ## It reads the company profile through the ROOT injector
 *
 * `PrintService.printComponent` creates its component with the root
 * `EnvironmentInjector`, so `CompanyProfileStore` must be — and is —
 * `providedIn: 'root'`. The store is resolved by `PrintingService` **before**
 * the job starts; by the time this renders, `profile()` is a value, not a
 * promise.
 *
 * ## What is absent is omitted, never left as a labelled blank
 *
 * A factory part-way through filling in its details still prints. A header with
 * "Tax No.:" and nothing after it looks like a bug; a header without the line
 * looks like a factory that has not entered it.
 */
@Component({
  selector: 'app-print-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, TranslocoDirective, LocalizedPipe],
  template: `
    <article class="sheet" *transloco="let t">
      <header class="flex items-start justify-between gap-6 border-b-2 border-black pb-3">
        <div class="min-w-0">
          @if (company(); as c) {
            <h1 class="text-[17px] font-bold leading-tight">
              {{ c.name | localized }}
            </h1>

            @if (c.address) {
              <p class="mt-0.5 text-[10px] leading-snug opacity-80">
                {{ c.address | localized }}
              </p>
            }

            <!-- One line for the contact facts, each omitted when absent, each
                 forced LTR: a phone number or a registration number mirrored
                 into Arabic order is a number nobody can dial or check. -->
            <p class="mt-0.5 flex flex-wrap gap-x-3 text-[10px] opacity-80">
              @if (c.phone) {
                <span  >{{ c.phone }}</span>
              }
              @if (c.email) {
                <span  >{{ c.email }}</span>
              }
              @if (c.taxNumber) {
                <span>
                  {{ t('factory.print.taxNumber') }}
                  <span   class="font-medium">{{ c.taxNumber }}</span>
                </span>
              }
              @if (c.commercialRegister) {
                <span>
                  {{ t('factory.print.commercialRegister') }}
                  <span   class="font-medium">{{ c.commercialRegister }}</span>
                </span>
              }
            </p>
          }
        </div>

        <div class="shrink-0 text-end">
          @if (logoUrl()) {
            <!-- An object URL, not the endpoint: it is authenticated and
                 served as an attachment, so a bare src would print nothing. -->
            <img [src]="logoUrl()" alt="" class="mb-1 ms-auto block max-h-[18mm] max-w-[40mm] object-contain" />
          }
        </div>
      </header>
      <div class="pt-3">

        <h2 class="text-[15px] font-bold leading-tight">{{ title() }}</h2>
        @if (docCode()) {
          <p   class="font-mono text-[11px] font-semibold">{{ docCode() }}</p>
        }
        @if (docDate()) {
          <p class="text-[10px] opacity-80">{{ docDate() | date: 'yyyy-MM-dd' }}</p>
        }
        @if (subtitle()) {
          <p class="text-[10px] opacity-70">{{ subtitle() }}</p>
        }
      </div>

      <div class="pt-3"><ng-content /></div>

      <footer class="mt-6 border-t border-black/40 pt-2">
        @if (company()?.documentFooter; as note) {
          <p class="text-center text-[10px] opacity-70">{{ note | localized }}</p>
        }
        <!-- Printed once per job rather than per page: a document that dated
             itself twice would look like two documents. -->
        <p class="mt-1 text-center text-[9px] opacity-50"  >
          {{ printedAt | date: 'yyyy-MM-dd HH:mm' }}
        </p>
      </footer>
    </article>
  `,
  styles: `
    .sheet {
      /* The printable area at A4 with the 12mm margins styles.scss sets. */
      max-inline-size: 186mm;
      margin-inline: auto;
      color: #000;
      background: #fff;
      font-size: 11px;
      line-height: 1.5;
    }
  `,
})
export class PrintSheet {
  /** What the document is called — "Sales invoice", "Receipt voucher". */
  readonly title = input.required<string>();
  /** The document's own number. Rendered LTR and monospaced. */
  readonly docCode = input<string | null>(null);
  readonly docDate = input<string | Date | null>(null);
  readonly subtitle = input<string>('');

  private readonly store = inject(CompanyProfileStore);
  protected readonly company = this.store.profile;
  protected readonly logoUrl = this.store.logoUrl;

  /** Captured once, when the document is built. See the footer comment. */
  protected readonly printedAt = new Date();
}
