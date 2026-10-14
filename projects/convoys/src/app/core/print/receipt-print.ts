import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { Convoy, Visit } from '../data/models';
import { visitTotals } from '../data/money';
import { MoneyPipe } from '../../shared/money.pipe';
import { PrintSheet } from './print-sheet';

/**
 * A patient's receipt: what they were charged, what they paid, what is left.
 *
 * The remaining balance is the line the patient and the desk both care about,
 * so it is the one line that carries a fill — everything else is plain rules.
 */
@Component({
  selector: 'app-receipt-print',
  imports: [PrintSheet, TranslocoDirective, DatePipe, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="t('cv.receipt.title') + ' #' + visit().code"
      [subtitle]="convoy()?.name ?? ''"
    >
      <dl class="mb-4 grid grid-cols-2 gap-x-6 gap-y-1 text-[12px]">
        <div class="flex gap-2">
          <dt class="opacity-60">{{ t('cv.receipt.patient') }}:</dt>
          <dd class="font-semibold">{{ visit().name }}</dd>
        </div>
        @if (visit().age) {
          <div class="flex gap-2">
            <dt class="opacity-60">{{ t('cv.register.age') }}:</dt>
            <dd>{{ visit().age }}</dd>
          </div>
        }
        @if (visit().phone) {
          <div class="flex gap-2">
            <dt class="opacity-60">{{ t('cv.register.phone') }}:</dt>
            <dd dir="ltr">{{ visit().phone }}</dd>
          </div>
        }
        <div class="flex gap-2">
          <dt class="opacity-60">{{ t('cv.receipt.date') }}:</dt>
          <dd>{{ visit().createdAt | date: 'short' }}</dd>
        </div>
        @if (visit().doctor) {
          <div class="flex gap-2">
            <dt class="opacity-60">{{ t('cv.register.doctor') }}:</dt>
            <dd>{{ visit().doctor }}</dd>
          </div>
        }
      </dl>

      <table class="w-full border-collapse text-[12px]">
        <thead>
          <tr class="border-y border-black/60 bg-black/5">
            <th class="w-16 px-2 py-1.5 text-start font-semibold">
              {{ t('cv.priceList.fields.code') }}
            </th>
            <th class="px-2 py-1.5 text-start font-semibold">{{ t('cv.receipt.test') }}</th>
            <th class="w-24 px-2 py-1.5 text-end font-semibold">{{ t('cv.receipt.price') }}</th>
          </tr>
        </thead>
        <tbody>
          @for (test of visit().tests; track $index) {
            <tr class="border-b border-black/15">
              <td class="px-2 py-1 font-mono text-[11px] opacity-70">{{ test.code }}</td>
              <td class="px-2 py-1">{{ test.name }}</td>
              <td class="px-2 py-1 text-end tabular-nums">{{ test.price | money: 2 }}</td>
            </tr>
          }
        </tbody>
      </table>

      <div class="mt-4 flex justify-end">
        <table class="w-[70mm] text-[12px]">
          <tbody>
            <tr>
              <td class="py-0.5 opacity-70">{{ t('cv.receipt.gross') }}</td>
              <td class="py-0.5 text-end tabular-nums">{{ totals().gross | money: 2 }}</td>
            </tr>
            @if (totals().discount) {
              <tr>
                <td class="py-0.5 opacity-70">{{ t('cv.receipt.discount') }}</td>
                <td class="py-0.5 text-end tabular-nums">− {{ totals().discount | money: 2 }}</td>
              </tr>
            }
            <tr class="border-t border-black/40 font-semibold">
              <td class="py-1">{{ t('cv.receipt.net') }}</td>
              <td class="py-1 text-end tabular-nums">{{ totals().net | money: 2 }}</td>
            </tr>
            <tr>
              <td class="py-0.5 opacity-70">{{ t('cv.receipt.paid') }}</td>
              <td class="py-0.5 text-end tabular-nums">{{ totals().paid | money: 2 }}</td>
            </tr>
            <tr [class]="totals().due > 0 ? 'bg-black/10 font-bold' : 'font-bold'">
              <td class="py-1">{{ t('cv.receipt.due') }}</td>
              <td class="py-1 text-end tabular-nums">{{ totals().due | money: 2 }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="mt-8 flex items-end justify-between text-[11px] opacity-70">
        <span>{{ t('cv.receipt.thanks') }}</span>
        <span class="border-t border-black/40 px-8 pt-1">{{ t('cv.receipt.signature') }}</span>
      </div>
    </app-print-sheet>
  `,
})
export class ReceiptPrint {
  readonly visit = input.required<Visit>();
  readonly convoy = input<Convoy | null>(null);

  protected readonly totals = computed(() => visitTotals(this.visit()));
}
