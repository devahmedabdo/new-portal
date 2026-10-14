import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import {
  provideTransloco,
  Translation,
  TranslocoLoader,
} from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ExpenseCategoriesPage } from './expense-categories/expense-categories-page';
import { ExpenseCategoryFormModal } from './expense-categories/expense-category-form-modal';
import { ExpenseAttachmentsModal } from './expenses/expense-attachments-modal';
import { ExpenseFormModal } from './expenses/expense-form-modal';
import { ExpensesPage } from './expenses/expenses-page';
import { ExpensesOutstandingPage } from './outstanding/expenses-outstanding-page';
import { ExpenseSummaryPage } from './summary/expense-summary-page';
import {
  canAttach,
  daysOverdue,
  ExpenseRow,
  isPreviewable,
  isSettleable,
  isSettled,
  remainingOf,
  shareOf,
  subtotalOf,
  totalOf,
} from './data-access/expenses.models';

/**
 * The expense screens render, and the arithmetic they mirror is the server's.
 *
 * The rendering half catches a bad `formControlName` before a user does — a
 * dotted one compiles, passes `ng build`, and then throws while rendering,
 * which kills the whole modal and leaves an empty dialog with no error.
 *
 * The arithmetic half guards the four things this area can get quietly wrong:
 * what a voucher totals, what is still owed on it, whether it can be settled at
 * all, and how a share is rounded.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function providers(extra: unknown[] = []) {
  return [
    provideZonelessChangeDetection(),
    ...provideSpaceUiTesting(),
    provideTransloco({
      config: {
        availableLangs: ['ar', 'en'],
        defaultLang: 'ar',
        reRenderOnLangChange: false,
      },
      loader: EchoLoader,
    }),
    provideHttpClient(),
    provideHttpClientTesting(),
    provideRouter([]),
    ...extra,
  ] as any[];
}

function openModal(modal: Type<unknown>, data: Record<string, unknown> = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: providers([
      { provide: DIALOG_DATA, useValue: { value: 'new', ...data } },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close: () => undefined,
          closed: EMPTY,
        },
      },
    ]),
  });
  const fixture = TestBed.createComponent(modal);
  fixture.detectChanges();
  return fixture;
}

function renderPage(page: Type<unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: providers() });
  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  return fixture;
}

describe('expense screens render', () => {
  it('renders the expense vouchers list', () => {
    expect(renderPage(ExpensesPage)).toBeTruthy();
  });

  it('renders the expense categories list', () => {
    expect(renderPage(ExpenseCategoriesPage)).toBeTruthy();
  });

  it('renders the unpaid expenses list', () => {
    expect(renderPage(ExpensesOutstandingPage)).toBeTruthy();
  });

  it('renders the expense analysis report', () => {
    expect(renderPage(ExpenseSummaryPage)).toBeTruthy();
  });

  it('opens the expense form', () => {
    expect(openModal(ExpenseFormModal)).toBeTruthy();
  });

  it('opens the expense category form', () => {
    expect(openModal(ExpenseCategoryFormModal)).toBeTruthy();
  });

  it('opens the attachments modal', () => {
    // It reads the whole voucher from DIALOG_DATA rather than an id, so the
    // fixture hands it one — the shape the list actually passes across.
    expect(
      openModal(ExpenseAttachmentsModal, {
        expense: {
          _id: 'a'.repeat(24),
          code: 'EXP-00001',
          expenseStatus: 'posted',
          attachments: [],
        },
      }),
    ).toBeTruthy();
  });
});

describe('what a voucher totals', () => {
  it('sums the lines, ignoring the ones nobody filled', () => {
    expect(subtotalOf([{ amount: 1000 }, { amount: 500 }, { amount: '' }])).toBe(
      1500,
    );
  });

  it('ADDS the recoverable tax rather than folding it in', () => {
    // The tax lands on an ASSET account and never reaches an expense one, so
    // the two figures stay apart all the way through — which is why the
    // analysis report sums to the subtotal and not to this.
    expect(totalOf(1500, 70)).toBe(1570);
  });

  it('treats no tax and a zero tax as the same thing', () => {
    expect(totalOf(1500, '')).toBe(1500);
    expect(totalOf(1500, 0)).toBe(1500);
  });
});

describe('what is still owed', () => {
  it('is total less paid', () => {
    expect(remainingOf({ totalAmount: 800, paidAmount: 300 })).toBe(500);
  });

  it('follows paidAmount DOWN when a payment is cancelled', () => {
    // `paidAmount` is recomputed server-side from the posted payments, never
    // incremented — so this figure has to be derived, not cached.
    expect(remainingOf({ totalAmount: 800, paidAmount: 800 })).toBe(0);
    expect(remainingOf({ totalAmount: 800, paidAmount: 0 })).toBe(800);
  });

  it('treats a rounding crumb as settled, matching the server', () => {
    // The `/outstanding` pipeline drops anything at or below a piastre. A
    // screen with a stricter threshold would show a row the report had already
    // dropped, and nobody could explain the difference.
    expect(isSettled({ totalAmount: 100, paidAmount: 99.995 })).toBe(true);
    expect(isSettled({ totalAmount: 100, paidAmount: 99.5 })).toBe(false);
  });
});

describe('what can be settled', () => {
  const base = {
    settlement: 'on_credit',
    expenseStatus: 'posted',
    totalAmount: 800,
    paidAmount: 0,
  } as Pick<
    ExpenseRow,
    'settlement' | 'expenseStatus' | 'totalAmount' | 'paidAmount'
  >;

  it('a posted credit voucher with something owed can be', () => {
    expect(isSettleable(base)).toBe(true);
  });

  it('a PAID voucher never can — it settled itself at the till', () => {
    // Allocating a payment to one would record the same money leaving twice,
    // and would debit a payable that was never credited. The server refuses it
    // with `allocationExpenseNotCredit`; the screen must not offer it.
    expect(isSettleable({ ...base, settlement: 'paid' })).toBe(false);
  });

  it('a draft cannot — a draft is not a debt', () => {
    expect(isSettleable({ ...base, expenseStatus: 'draft' })).toBe(false);
  });

  it('nor one already settled to the last piastre', () => {
    expect(isSettleable({ ...base, paidAmount: 800 })).toBe(false);
  });
});

describe('aging and shares', () => {
  const asOf = new Date('2026-09-30T00:00:00.000Z');

  it('a voucher with NO due date is not overdue', () => {
    // A factory does not always agree terms, and treating a missing date as
    // "due today" would report debts as late that nobody agreed a date for.
    expect(daysOverdue({ dueDate: undefined }, asOf)).toBeNull();
  });

  it('counts whole days past the due date', () => {
    expect(daysOverdue({ dueDate: '2026-09-20' }, asOf)).toBe(10);
    expect(daysOverdue({ dueDate: '2026-10-10' }, asOf)).toBe(-10);
  });

  it('derives a share by multiplying FIRST', () => {
    // `(11500 / 20000) * 100` is 57.49999999999999 in binary floating point, so
    // every exact half-way mark rounds the wrong way. Nothing on screen would
    // have shown this.
    expect(shareOf(11500, 20000)).toBe(57.5);
    expect(shareOf(1000, 4000)).toBe(25);
  });

  it('is NULL on an empty window, never zero', () => {
    // A share of nothing is undefined, not zero — and the server sends null for
    // the same reason, so a screen defaulting it to 0 would disagree.
    expect(shareOf(0, 0)).toBeNull();
  });
});

describe('what may carry a scan', () => {
  it('a DRAFT and a POSTED voucher both can', () => {
    // The one place this document departs from its own immutability rule: the
    // paper arrives after the expense is recorded, and an attachment is
    // evidence ABOUT the document rather than part of it.
    expect(canAttach({ expenseStatus: 'draft' })).toBe(true);
    expect(canAttach({ expenseStatus: 'posted' })).toBe(true);
  });

  it('a CANCELLED one cannot — it claims nothing left to evidence', () => {
    expect(canAttach({ expenseStatus: 'cancelled' })).toBe(false);
  });

  it('and nothing at all when there is no voucher', () => {
    expect(canAttach(null)).toBe(false);
  });
});

describe('what may be shown as a picture', () => {
  it('an image is previewed, a PDF is offered as a file', () => {
    expect(isPreviewable({ fileMimeType: 'image/png' })).toBe(true);
    expect(isPreviewable({ fileMimeType: 'application/pdf' })).toBe(false);
  });

  it('a row with no type is not guessed at', () => {
    expect(isPreviewable({})).toBe(false);
  });
});
