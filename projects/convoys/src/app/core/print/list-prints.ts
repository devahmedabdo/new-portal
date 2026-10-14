import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { MoneyPipe } from '../../shared/money.pipe';
import { Convoy, LabTest, Visit } from '../data/models';
import { ConvoyTotals, convoyTotals, testBreakdown, visitTotals } from '../data/money';
import { PrintSheet } from './print-sheet';

/** The catalogue, as a printed sheet the desk can work from on paper. */
@Component({
  selector: 'app-price-list-print',
  imports: [PrintSheet, TranslocoDirective, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="t('cv.priceList.title')"
      [subtitle]="tests().length + ''"
    >
      <table class="w-full border-collapse text-[11px]">
        <thead>
          <tr class="border-y border-black/60 bg-black/5">
            <th class="w-14 px-2 py-1 text-start font-semibold">
              {{ t('cv.priceList.fields.code') }}
            </th>
            <th class="px-2 py-1 text-start font-semibold">{{ t('cv.priceList.fields.name') }}</th>
            <th class="w-20 px-2 py-1 text-end font-semibold">
              {{ t('cv.priceList.fields.price') }}
            </th>
            <th class="w-20 px-2 py-1 text-end font-semibold">
              {{ t('cv.priceList.fields.team') }}
            </th>
            <th class="w-20 px-2 py-1 text-end font-semibold">
              {{ t('cv.priceList.fields.lab') }}
            </th>
          </tr>
        </thead>
        <tbody>
          @for (test of tests(); track test.id) {
            <tr class="border-b border-black/10">
              <td class="px-2 py-0.5 font-mono opacity-70">{{ test.code }}</td>
              <td class="px-2 py-0.5">{{ test.name }}</td>
              <td class="px-2 py-0.5 text-end tabular-nums">{{ test.price | money }}</td>
              <td class="px-2 py-0.5 text-end tabular-nums">{{ test.team || '—' }}</td>
              <td class="px-2 py-0.5 text-end tabular-nums">{{ test.price - test.team | money }}</td>
            </tr>
          }
        </tbody>
      </table>
    </app-print-sheet>
  `,
})
export class PriceListPrint {
  readonly tests = input.required<readonly LabTest[]>();
}

/**
 * The bench's worklist: who is waiting and what has to be run for them.
 *
 * Money is deliberately absent. This sheet goes to the person running the
 * samples, and what a patient paid is not their business or their problem.
 */
@Component({
  selector: 'app-worklist-print',
  imports: [PrintSheet, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="t('cv.lab.worklist')"
      [subtitle]="convoy()?.name ?? ''"
    >
      <table class="w-full border-collapse text-[11px]">
        <thead>
          <tr class="border-y border-black/60 bg-black/5">
            <th class="w-12 px-2 py-1 text-start font-semibold">
              {{ t('cv.visits.fields.code') }}
            </th>
            <th class="w-40 px-2 py-1 text-start font-semibold">
              {{ t('cv.visits.fields.patient') }}
            </th>
            <th class="w-12 px-2 py-1 text-start font-semibold">{{ t('cv.register.age') }}</th>
            <th class="px-2 py-1 text-start font-semibold">{{ t('cv.visits.fields.tests') }}</th>
            <th class="w-16 px-2 py-1 text-center font-semibold">
              {{ t('cv.visits.fields.delivery') }}
            </th>
          </tr>
        </thead>
        <tbody>
          @for (visit of visits(); track visit.id) {
            <tr class="border-b border-black/10 align-top">
              <td class="px-2 py-1 font-mono font-semibold">{{ visit.code }}</td>
              <td class="px-2 py-1">{{ visit.name }}</td>
              <td class="px-2 py-1">{{ visit.age || '—' }}</td>
              <td class="px-2 py-1">
                @for (test of visit.tests; track $index) {
                  <span class="opacity-60">({{ test.code }})</span> {{ test.name }}@if (
                    !$last
                  ) {<span>، </span>}
                }
              </td>
              <!-- An empty box: the sheet is signed off by hand at the bench. -->
              <td class="px-2 py-1 text-center">
                <span class="inline-block size-3.5 border border-black/50"></span>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </app-print-sheet>
  `,
})
export class WorklistPrint {
  readonly visits = input.required<readonly Visit[]>();
  readonly convoy = input<Convoy | null>(null);
}

/** The convoy's books: the summary, what is still owed, and the test mix. */
@Component({
  selector: 'app-accounts-print',
  imports: [PrintSheet, TranslocoDirective, MoneyPipe, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-print-sheet
      *transloco="let t"
      [title]="t('cv.accounts.title')"
      [subtitle]="(convoy()?.name ?? '') + (convoy() ? ' · ' + (convoy()!.date | date: 'mediumDate') : '')"
    >
      <table class="mb-5 w-full border-collapse text-[12px]">
        <tbody>
          @for (row of summary(); track row.key) {
            <tr class="border-b border-black/10">
              <td class="py-1 opacity-70">{{ t(row.key) }}</td>
              <td class="py-1 text-end font-semibold tabular-nums">{{ row.value | money: 2 }}</td>
            </tr>
          }
        </tbody>
      </table>

      @if (debtors().length) {
        <h2 class="mb-1 text-[13px] font-bold">{{ t('cv.accounts.debts') }}</h2>
        <table class="mb-5 w-full border-collapse text-[11px]">
          <thead>
            <tr class="border-y border-black/60 bg-black/5">
              <th class="w-12 px-2 py-1 text-start font-semibold">
                {{ t('cv.visits.fields.code') }}
              </th>
              <th class="px-2 py-1 text-start font-semibold">
                {{ t('cv.visits.fields.patient') }}
              </th>
              <th class="w-24 px-2 py-1 text-end font-semibold">
                {{ t('cv.visits.fields.gross') }}
              </th>
              <th class="w-24 px-2 py-1 text-end font-semibold">
                {{ t('cv.visits.fields.paid') }}
              </th>
              <th class="w-24 px-2 py-1 text-end font-semibold">
                {{ t('cv.visits.fields.due') }}
              </th>
            </tr>
          </thead>
          <tbody>
            @for (row of debtors(); track row.visit.id) {
              <tr class="border-b border-black/10">
                <td class="px-2 py-1 font-mono">{{ row.visit.code }}</td>
                <td class="px-2 py-1">
                  {{ row.visit.name }}
                  @if (row.visit.phone) {
                    <span class="opacity-60" dir="ltr"> · {{ row.visit.phone }}</span>
                  }
                </td>
                <td class="px-2 py-1 text-end tabular-nums">{{ row.totals.net | money: 2 }}</td>
                <td class="px-2 py-1 text-end tabular-nums">{{ row.totals.paid | money: 2 }}</td>
                <td class="px-2 py-1 text-end font-semibold tabular-nums">
                  {{ row.totals.due | money: 2 }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      }

      <h2 class="mb-1 text-[13px] font-bold">{{ t('cv.accounts.byTest') }}</h2>
      <table class="w-full border-collapse text-[11px]">
        <thead>
          <tr class="border-y border-black/60 bg-black/5">
            <th class="w-14 px-2 py-1 text-start font-semibold">
              {{ t('cv.priceList.fields.code') }}
            </th>
            <th class="px-2 py-1 text-start font-semibold">{{ t('cv.receipt.test') }}</th>
            <th class="w-16 px-2 py-1 text-end font-semibold">{{ t('cv.accounts.count') }}</th>
            <th class="w-24 px-2 py-1 text-end font-semibold">{{ t('report.total') }}</th>
          </tr>
        </thead>
        <tbody>
          @for (row of byTest(); track row.code) {
            <tr class="border-b border-black/10">
              <td class="px-2 py-0.5 font-mono opacity-70">{{ row.code }}</td>
              <td class="px-2 py-0.5">{{ row.name }}</td>
              <td class="px-2 py-0.5 text-end tabular-nums">{{ row.count }}</td>
              <td class="px-2 py-0.5 text-end tabular-nums">{{ row.gross | money: 2 }}</td>
            </tr>
          }
        </tbody>
      </table>
    </app-print-sheet>
  `,
})
export class AccountsPrint {
  readonly visits = input.required<readonly Visit[]>();
  readonly convoy = input<Convoy | null>(null);

  protected readonly totals = computed<ConvoyTotals>(() => convoyTotals(this.visits()));

  protected readonly summary = computed(() => {
    const totals = this.totals();
    return [
      { key: 'cv.home.billed', value: totals.billed },
      { key: 'cv.home.collected', value: totals.collected },
      { key: 'cv.home.due', value: totals.due },
      { key: 'cv.home.discounts', value: totals.discounts },
      { key: 'cv.home.team', value: totals.team },
      { key: 'cv.home.lab', value: totals.lab },
    ];
  });

  protected readonly debtors = computed(() =>
    this.visits()
      .map((visit) => ({ visit, totals: visitTotals(visit) }))
      .filter((row) => row.totals.due > 0)
      .sort((a, b) => b.totals.due - a.totals.due),
  );

  protected readonly byTest = computed(() => testBreakdown(this.visits()));
}
