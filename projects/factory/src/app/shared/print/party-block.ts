import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

/** What a printed document needs to know about the other side of the trade. */
export interface PrintParty {
  name?: string;
  code?: string;
  address?: string;
  city?: string;
  phone?: string;
  taxNumber?: string;
  commercialRegister?: string;
}

/**
 * The counterparty block — "Bill to", "Supplier", "Paid to".
 *
 * ## Its own component because of one rule, applied six times
 *
 * **Absent fields are omitted, never printed as an empty label.** A block
 * reading "Tax No.:" with nothing after it looks like a bug in the software; a
 * block without that line looks like a partner whose tax number nobody has
 * entered. Written once, the rule holds on all six documents that show a party;
 * written six times, it holds until the fifth.
 *
 * The label is the caller's, because the same partner is "the customer" on an
 * invoice and "the payee" on a voucher, and that is not a property of the
 * partner.
 *
 * `taxNumber` earns its place here rather than being optional decoration: it is
 * the buyer's half of what makes the sheet of paper a tax invoice, and the
 * seller's half is already in the letterhead above it.
 */
@Component({
  selector: 'app-print-party',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective],
  template: `
    <div *transloco="let t" class="min-w-0">
      <p class="mb-0.5 text-[9px] font-semibold uppercase tracking-wide opacity-60">
        {{ label() }}
      </p>

      @if (party(); as p) {
        <p class="text-[12px] font-bold">
          {{ p.name || '—' }}
          @if (p.code) {
            <span dir="ltr" class="ms-1 font-mono text-[10px] font-normal opacity-70">
              {{ p.code }}
            </span>
          }
        </p>

        @if (p.address || p.city) {
          <p class="text-[10px] opacity-80">{{ where(p) }}</p>
        }

        @if (p.phone) {
          <p dir="ltr" class="text-[10px] opacity-80">{{ p.phone }}</p>
        }

        @if (p.taxNumber) {
          <p class="text-[10px] opacity-80">
            {{ t('factory.print.taxNumber') }}
            <span dir="ltr" class="font-medium">{{ p.taxNumber }}</span>
          </p>
        }
      } @else {
        <p class="text-[12px] font-bold">—</p>
      }
    </div>
  `,
})
export class PrintPartyBlock {
  /** "Bill to", "Supplier", "Paid to" — the caller's word, not the party's. */
  readonly label = input.required<string>();
  readonly party = input<PrintParty | null>(null);

  /**
   * Address and city on one line, with a separator only if both are there.
   *
   * `filter(Boolean)` rather than a template `@if` per part: the address is one
   * free-text field on `ErpPartner` and the city another, and a factory fills
   * in whichever it has. Joining unconditionally prints a leading separator on
   * the common case where only the city is set.
   *
   * An en dash rather than a comma: the comma is a different character in
   * Arabic (`،`) and the same block prints in both languages.
   */
  protected where(party: PrintParty): string {
    return [party.address, party.city].filter(Boolean).join(' – ');
  }
}
