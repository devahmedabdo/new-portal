import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { FormArray, FormGroup } from '@angular/forms';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import { EMPTY, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AccountsApi, JournalEntriesApi } from '../data-access/accounting.api';
import { JournalEntryFormModal } from './journal-entry-form-modal';

/**
 * The journal editor's arithmetic, and the one silent-data-loss trap in it.
 *
 * Two things are pinned here, and both are things that fail QUIETLY:
 *
 * 1. **An entry loaded with four lines must show four.** `FormArray.patchValue`
 *    ignores values past the end of the array, and the form is built with two
 *    line controls — so without the growth step in `load`, opening a four-line
 *    voucher would drop two of them, and saving it would delete half the entry.
 *    Nothing throws. The user sees a smaller, still-plausible entry.
 *
 * 2. **The running totals and the difference.** They decide whether *Post* is
 *    offered, and they are the reason this screen exists. `0.1 + 0.2 !== 0.3`, so
 *    the rounding is asserted too: an entry off by a billionth must read as
 *    balanced, not as unpostable.
 *
 * The component is created directly with stubbed APIs — no markup is asserted,
 * because this is a spec about the form, not the template.
 */
const ACCOUNT_A = '6a96a4f554707dd96f313fc1';
const ACCOUNT_B = '6a96a4f554707dd96f313fc2';
const ACCOUNT_C = '6a96a4f554707dd96f313fc3';
const ACCOUNT_D = '6a96a4f554707dd96f313fc4';

/** A four-line entry — a payroll accrual, which is the realistic shape. */
const FOUR_LINE_ENTRY = {
  _id: '6a96a4f554707dd96f313f00',
  code: 'JV-00007',
  date: '2026-03-30T00:00:00.000Z',
  fiscalYearId: '6a96a4f554707dd96f313eee',
  period: '2026-03',
  description: 'Monthly payroll',
  reference: 'PR-2026-03',
  lines: [
    { accountId: ACCOUNT_A, debit: 265000, credit: 0, description: 'Gross' },
    { accountId: ACCOUNT_B, debit: 0, credit: 21000, description: 'Insurance' },
    { accountId: ACCOUNT_C, debit: 0, credit: 220000, description: 'Paid' },
    { accountId: ACCOUNT_D, debit: 0, credit: 24000, description: 'Owed' },
  ],
  totalDebit: 265000,
  totalCredit: 265000,
  entryStatus: 'draft' as const,
  source: 'manual' as const,
};

function build(dialogValue: string, entry?: unknown) {
  TestBed.configureTestingModule({
    imports: [
      JournalEntryFormModal,
      TranslocoTestingModule.forRoot({ langs: { ar: {} } }),
    ],
    providers: [
      provideSpaceUiTesting(),
      { provide: DIALOG_DATA, useValue: { value: dialogValue } },
      // `<sa-modal-shell>` routes backdrop clicks and Escape through its own close
      // path, so it subscribes to both streams in its constructor. A stub
      // without them threw on every render — nine uncaught errors a passing
      // run still reported.
      {
        provide: DialogRef,
        useValue: { close: () => undefined, backdropClick: EMPTY, keydownEvents: EMPTY },
      },
      { provide: ToastService, useValue: { show: () => undefined } },
      // The picker's contents are irrelevant here.
      { provide: AccountsApi, useValue: { lookup: () => EMPTY } },
      {
        provide: JournalEntriesApi,
        useValue: {
          get: () => (entry ? of(entry) : EMPTY),
          create: () => EMPTY,
          update: () => EMPTY,
        },
      },
    ],
  });

  const fixture = TestBed.createComponent(JournalEntryFormModal);
  fixture.detectChanges();
  return fixture;
}

/** The lines array, reached the way the template does. */
function linesOf(component: object): FormArray<FormGroup> {
  return (component as { form: FormGroup }).form.get('lines') as FormArray<FormGroup>;
}

function totalsOf(component: object) {
  return (
    component as { totals: () => { debit: number; credit: number; difference: number } }
  ).totals();
}

describe('journal entry editor', () => {
  it('opens a new entry with exactly two empty lines', () => {
    const fixture = build('new');
    expect(linesOf(fixture.componentInstance).length).toBe(2);
  });

  it('grows the lines array to fit a loaded entry', () => {
    const fixture = build(FOUR_LINE_ENTRY._id, FOUR_LINE_ENTRY);
    const lines = linesOf(fixture.componentInstance);

    // The assertion that matters: four lines in, four lines out.
    expect(lines.length).toBe(4);
    expect(lines.controls.map((line) => line.get('accountId')?.value)).toEqual([
      ACCOUNT_A,
      ACCOUNT_B,
      ACCOUNT_C,
      ACCOUNT_D,
    ]);
    // And the empty side of each line is BLANK, not a zero somebody typed.
    expect(lines.at(0)?.get('debit')?.value).toBe(265000);
    expect(lines.at(0)?.get('credit')?.value).toBe('');
    expect(lines.at(3)?.get('credit')?.value).toBe(24000);
    expect(lines.at(3)?.get('debit')?.value).toBe('');
  });

  it('totals a loaded entry as balanced', () => {
    const fixture = build(FOUR_LINE_ENTRY._id, FOUR_LINE_ENTRY);
    expect(totalsOf(fixture.componentInstance)).toEqual({
      debit: 265000,
      credit: 265000,
      difference: 0,
    });
  });

  it('reports the difference on an unbalanced draft', () => {
    const fixture = build('new');
    const lines = linesOf(fixture.componentInstance);

    lines.at(0)?.patchValue({ accountId: ACCOUNT_A, debit: 100 });
    lines.at(1)?.patchValue({ accountId: ACCOUNT_B, credit: 90 });
    fixture.detectChanges();

    expect(totalsOf(fixture.componentInstance)).toEqual({
      debit: 100,
      credit: 90,
      difference: 10,
    });
  });

  it('rounds to two places, so a float artefact still reads as balanced', () => {
    const fixture = build('new');
    const lines = linesOf(fixture.componentInstance);

    // 0.1 + 0.2 !== 0.3. Unrounded, this entry would refuse to post.
    lines.at(0)?.patchValue({ accountId: ACCOUNT_A, debit: 0.1 });
    lines.at(1)?.patchValue({ accountId: ACCOUNT_B, debit: 0.2 });
    fixture.componentInstance['addLine']();
    linesOf(fixture.componentInstance)
      .at(2)
      ?.patchValue({ accountId: ACCOUNT_C, credit: 0.3 });
    fixture.detectChanges();

    expect(totalsOf(fixture.componentInstance).difference).toBe(0);
  });

  it('clears the other side when one is entered', () => {
    const fixture = build('new');
    const lines = linesOf(fixture.componentInstance);

    lines.at(0)?.patchValue({ accountId: ACCOUNT_A, credit: 500 });
    lines.at(0)?.patchValue({ debit: 700 });
    fixture.componentInstance['onSideEntered'](0, 'debit');
    fixture.detectChanges();

    // A line carrying both is not a smaller net movement — it is an author who
    // meant one of the two, and the server refuses to guess.
    expect(lines.at(0)?.get('debit')?.value).toBe(700);
    expect(lines.at(0)?.get('credit')?.value).toBe('');
  });

  /**
   * The gap is measured EXCLUDING the line being filled.
   *
   * With 1,000 debit on one line and 250 credit already on this one, the running
   * difference is 750 — and writing 750 here would leave the entry 250 out, the
   * very figure it was meant to close. Excluding the line gives 1,000, which
   * balances. This spec was written asserting 750 and was wrong; the failure is
   * what found the bug.
   */
  it('fills a line with what it takes to balance, on the correct side', () => {
    const fixture = build('new');
    const lines = linesOf(fixture.componentInstance);

    lines.at(0)?.patchValue({ accountId: ACCOUNT_A, debit: 1000 });
    lines.at(1)?.patchValue({ accountId: ACCOUNT_B, credit: 250 });
    fixture.detectChanges();

    fixture.componentInstance['balanceLine'](1);
    fixture.detectChanges();

    // The rest of the entry is debit-heavy, so this line closes it on the
    // CREDIT side — at the amount that actually balances, not at the running
    // difference.
    expect(lines.at(1)?.get('credit')?.value).toBe(1000);
    expect(lines.at(1)?.get('debit')?.value).toBe('');
    expect(totalsOf(fixture.componentInstance).difference).toBe(0);
  });

  /** The mirror case: a credit-heavy remainder closes on the DEBIT side. */
  it('fills on the debit side when the rest is credit-heavy', () => {
    const fixture = build('new');
    const lines = linesOf(fixture.componentInstance);

    lines.at(0)?.patchValue({ accountId: ACCOUNT_A, credit: 400 });
    lines.at(1)?.patchValue({ accountId: ACCOUNT_B, debit: 25 });
    fixture.detectChanges();

    fixture.componentInstance['balanceLine'](1);
    fixture.detectChanges();

    expect(lines.at(1)?.get('debit')?.value).toBe(400);
    expect(lines.at(1)?.get('credit')?.value).toBe('');
    expect(totalsOf(fixture.componentInstance).difference).toBe(0);
  });

  it('never removes a line below two', () => {
    const fixture = build('new');
    fixture.componentInstance['removeLine'](0);
    expect(linesOf(fixture.componentInstance).length).toBe(2);
  });
});
