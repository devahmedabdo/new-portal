import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { PermissionsStore } from '@space/core-permissions';
import {
  provideTransloco,
  Translation,
  TranslocoLoader,
} from '@jsverse/transloco';
import { EMPTY, Observable, Subject, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { TransfersApi } from './data-access/treasury.api';
import { TreasuryAccountFormModal } from './accounts/treasury-account-form-modal';
import { TreasuryAccountsPage } from './accounts/treasury-accounts-page';
import { TreasuryTransferDetailsPage } from './transfers/treasury-transfer-details-page';
import { TreasuryTransferFormModal } from './transfers/treasury-transfer-form-modal';
import { TreasuryTransfersPage } from './transfers/treasury-transfers-page';
import {
  amountLeaving,
  canPostTransfer,
  canReverseTransfer,
  hasJournalEntry,
  noTargetReason,
  transferIsEditable,
  transferTargets,
  TreasuryAccountLookup,
} from './data-access/treasury.models';

/**
 * The treasury screens render, and the two refusals they exist to prevent hold.
 *
 * ## The rendering half
 *
 * Every one of these was built the way the rest of this app is, and every piece
 * of that way fails at RENDER time while passing `ng build`: a dotted
 * `formControlName`, a `sa-datepicker` without `[range]="false"`, a detail page
 * reading a route snapshot instead of `paramMap`. A unit test over pure helpers
 * instantiates none of it.
 *
 * ## The arithmetic half
 *
 * Two figures and two refusals, and all four are quiet when wrong:
 *
 *  - **what LEFT is not what ARRIVED.** Folding the bank's charge into the
 *    amount still balances, which is what makes it the version that survives
 *    review — and it leaves the source's real figure short by the fee;
 *  - **the same account on both sides** posts a debit and a credit to one
 *    account, which also balances and means nothing;
 *  - **two currencies** is a conversion, and treating it as a transfer values a
 *    dollar at one pound with nothing anywhere saying so;
 *  - **both-unset currencies MATCH, one-unset does NOT** — the case a naive
 *    `a === b` gets right by accident and a naive `a ?? base === b ?? base`
 *    gets wrong.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** Every grant these screens gate an action on. */
const GRANTS: Record<string, boolean> = {
  'erp_treasury_accounts:view': true,
  'erp_treasury_accounts:create': true,
  'erp_treasury_accounts:update': true,
  'erp_treasury_accounts:delete': true,
  'erp_treasury_transfers:view': true,
  'erp_treasury_transfers:create': true,
  'erp_treasury_transfers:update': true,
  'erp_treasury_transfers:delete': true,
  'erp_treasury_transfers:post': true,
};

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
  ] as never[];
}

function renderPage(page: Type<unknown>, extra: unknown[] = []) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: providers(extra) });
  void TestBed.inject(PermissionsStore).set(GRANTS);
  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  return fixture;
}

function openModal(modal: Type<unknown>, data: Record<string, unknown> = {}) {
  return renderPage(modal, [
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
  ]);
}

const TRANSFER = (extra: Record<string, unknown> = {}) => ({
  _id: 'trf1',
  code: 'TRF-00001',
  transferDate: '2026-09-07T00:00:00.000Z',
  fromTreasuryAccountId: 'acc1',
  toTreasuryAccountId: 'acc2',
  fromTreasuryAccount: { _id: 'acc1', code: 'CSH-00001', treasuryType: 'cashbox' },
  toTreasuryAccount: { _id: 'acc2', code: 'BNK-00001', treasuryType: 'bank' },
  amount: 50000,
  feeAmount: 30,
  transferStatus: 'draft',
  journalEntryId: null,
  ...extra,
});

/**
 * ANSWERS ONLY FOR THE RIGHT ID.
 *
 * A stub returning the row whatever it was asked for would make the detail-page
 * test blind to the bug it exists to catch: a page reading a route SNAPSHOT, or
 * the wrong param, would still be handed the record and still render.
 */
const transferApi = (row: { _id: string }) => ({
  get: (id: unknown): Observable<unknown> =>
    String(id) === row._id
      ? of(row)
      : throwError(() => new Error('asked for ' + String(id))),
  update: () => of(row),
  post: () => of(row),
  reverse: () => of(row),
  remove: () => of(null),
  lookup: () => of([]),
});

describe('treasury screens render', () => {
  it('renders the cashboxes and banks list', () => {
    expect(renderPage(TreasuryAccountsPage)).toBeTruthy();
  });

  it('renders the transfers list', () => {
    expect(renderPage(TreasuryTransfersPage)).toBeTruthy();
  });

  it('opens the treasury account form', () => {
    expect(openModal(TreasuryAccountFormModal)).toBeTruthy();
  });

  it('opens the transfer form', () => {
    expect(openModal(TreasuryTransferFormModal)).toBeTruthy();
  });

  it('renders a DRAFT transfer as an editable form', () => {
    const row = TRANSFER();
    const fixture = renderPage(TreasuryTransferDetailsPage, [
      {
        provide: ActivatedRoute,
        useValue: { paramMap: of(convertToParamMap({ id: row._id })) },
      },
      { provide: TransfersApi, useValue: transferApi(row) },
    ]);
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  it('renders a POSTED transfer as a record, with no form', () => {
    // The server refuses the PATCH, so offering a form would teach the user
    // that the app is broken.
    const row = TRANSFER({ transferStatus: 'posted', journalEntryId: 'je1' });
    const fixture = renderPage(TreasuryTransferDetailsPage, [
      {
        provide: ActivatedRoute,
        useValue: { paramMap: of(convertToParamMap({ id: row._id })) },
      },
      { provide: TransfersApi, useValue: transferApi(row) },
    ]);
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
  });
});

describe('what left is not what arrived', () => {
  it('adds the charge to the amount for the SOURCE figure', () => {
    // 50,000 arrives, 30 is the bank's, 50,030 leaves. Folding the fee into the
    // amount would balance and leave the source short by exactly the fee.
    expect(amountLeaving({ amount: 50000, feeAmount: 30 })).toBe(50030);
  });

  it('is the amount itself when nothing was charged', () => {
    expect(amountLeaving({ amount: 50000, feeAmount: 0 })).toBe(50000);
  });

  it('rounds to the piastre rather than carrying binary noise', () => {
    expect(amountLeaving({ amount: 0.1, feeAmount: 0.2 })).toBe(0.3);
  });
});

describe('which accounts a transfer may move to', () => {
  const accounts = [
    { _id: 'a', currencyCode: undefined },
    { _id: 'b', currencyCode: undefined },
    { _id: 'c', currencyCode: 'USD' },
    { _id: 'd', currencyCode: 'USD' },
  ] as TreasuryAccountLookup[];

  it('never offers the source itself', () => {
    // A transfer to itself moves nothing and posts a debit and a credit to one
    // account — which balances, and means nothing.
    expect(transferTargets(accounts, 'a').map((r) => r._id)).not.toContain('a');
  });

  it('offers only accounts in the SAME currency', () => {
    expect(transferTargets(accounts, 'c').map((r) => r._id)).toEqual(['d']);
  });

  it('treats two unset currencies as a match — the base-currency case', () => {
    expect(transferTargets(accounts, 'a').map((r) => r._id)).toEqual(['b']);
  });

  it('does NOT match an unset currency against a stated one', () => {
    // An account explicitly in dollars and one that inherits the base are only
    // the same if the base is dollars, and assuming so is the mistake the
    // refusal exists to prevent.
    expect(transferTargets(accounts, 'a').map((r) => r._id)).not.toContain('c');
    expect(transferTargets(accounts, 'c').map((r) => r._id)).not.toContain('a');
  });

  it('offers everything until a source is chosen', () => {
    expect(transferTargets(accounts, null)).toHaveLength(4);
  });
});

describe('why the destination picker is empty', () => {
  it('says nothing while no source is chosen', () => {
    expect(noTargetReason([{ _id: 'a' }] as TreasuryAccountLookup[], null)).toBeNull();
  });

  it('blames the CURRENCY when other accounts exist but none matches', () => {
    // The distinction earns its place: "no options" reads as still-loading and
    // sends somebody hunting for a conversion document this ERP does not have.
    const accounts = [
      { _id: 'a', currencyCode: 'EGP' },
      { _id: 'b', currencyCode: 'USD' },
    ] as TreasuryAccountLookup[];
    expect(noTargetReason(accounts, 'a')).toBe('currency');
  });

  it('blames the CATALOGUE when the source is the only account', () => {
    const accounts = [{ _id: 'a' }] as TreasuryAccountLookup[];
    expect(noTargetReason(accounts, 'a')).toBe('none');
  });

  it('says nothing when there is something to offer', () => {
    const accounts = [{ _id: 'a' }, { _id: 'b' }] as TreasuryAccountLookup[];
    expect(noTargetReason(accounts, 'a')).toBeNull();
  });
});

describe('the transfer lifecycle', () => {
  it('edits and deletes a DRAFT only', () => {
    expect(transferIsEditable({ transferStatus: 'draft' })).toBe(true);
    expect(transferIsEditable({ transferStatus: 'posted' })).toBe(false);
    expect(transferIsEditable({ transferStatus: 'reversed' })).toBe(false);
  });

  it('posts a draft, and nothing else', () => {
    expect(canPostTransfer({ transferStatus: 'draft' })).toBe(true);
    expect(canPostTransfer({ transferStatus: 'posted' })).toBe(false);
  });

  it('reverses a POSTED transfer only', () => {
    // A draft is corrected by editing it; one already reversed has nothing left
    // to undo, and reversing a reversal is a third document keyed deliberately.
    expect(canReverseTransfer({ transferStatus: 'posted' })).toBe(true);
    expect(canReverseTransfer({ transferStatus: 'draft' })).toBe(false);
    expect(canReverseTransfer({ transferStatus: 'reversed' })).toBe(false);
  });

  it('reports a posted transfer with no entry, which is ORDINARY', () => {
    // `autoPostTreasury` is off until the factory arms it. The screen has to
    // say so, or the empty entry link reads as a failed posting.
    expect(hasJournalEntry({ journalEntryId: null })).toBe(false);
    expect(hasJournalEntry({ journalEntryId: 'je1' })).toBe(true);
  });
});
