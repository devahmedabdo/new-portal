import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import { EMPTY, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AccountsApi } from '../data-access/accounting.api';
import { ChartNode, ChartResponse } from '../data-access/accounting.models';
import { ChartOfAccountsPage } from './chart-of-accounts-page';

/**
 * Which column a balance lands in, and how deep a row is drawn.
 *
 * Both are decided client-side from one signed figure, and both fail *quietly*:
 * a liability in the debit column reads as the factory being owed money it owes,
 * and a row rendered a level too shallow reads as belonging to the wrong parent.
 * Nothing throws either way.
 *
 * The rule the server cannot express and this screen must: a **zero** belongs in
 * the account's own nature column, not in neither. An untouched asset showing
 * `0.00` under مدين says "nothing has moved here"; a dash in both columns says
 * nothing at all.
 */
function node(partial: Partial<ChartNode>): ChartNode {
  return {
    _id: partial._id ?? '6a96a4f554707dd96f313fc1',
    code: partial.code ?? '1100',
    name: partial.name ?? { ar: 'النقدية', en: 'Cash' },
    description: partial.description,
    hint: partial.hint ?? null,
    accountType: partial.accountType ?? 'asset',
    normalBalance: partial.normalBalance ?? 'debit',
    isActive: partial.isActive ?? true,
    isSystem: partial.isSystem ?? false,
    parentId: partial.parentId ?? null,
    childrenCount: partial.childrenCount ?? 0,
    isPostable: partial.isPostable ?? true,
    balance: partial.balance ?? 0,
    children: partial.children ?? [],
  };
}

const CHART: ChartResponse = {
  asOfDate: '2026-09-01T00:00:00.000Z',
  summary: {
    roots: [],
    difference: 0,
    isBalanced: true,
  },
  accounts: [
    node({
      _id: 'root',
      code: '1000',
      childrenCount: 2,
      isPostable: false,
      balance: 720000,
      children: [
        node({ _id: 'cash', code: '1110', balance: 720000 }),
        // Loaded but with children of its own still to fetch.
        node({ _id: 'sub', code: '1120', childrenCount: 3, isPostable: false }),
      ],
    }),
  ],
};

function build() {
  TestBed.configureTestingModule({
    imports: [
      ChartOfAccountsPage,
      TranslocoTestingModule.forRoot({ langs: { ar: {} } }),
    ],
    providers: [
      provideSpaceUiTesting(),
      { provide: ToastService, useValue: { show: () => undefined } },
      {
        provide: AccountsApi,
        useValue: {
          chart: () => of(CHART),
          lookup: () => EMPTY,
          update: () => EMPTY,
          remove: () => EMPTY,
        },
      },
    ],
  });

  const fixture = TestBed.createComponent(ChartOfAccountsPage);
  fixture.detectChanges();
  return fixture;
}

type Page = {
  debit(node: { balance: number; normalBalance: string }): number | null;
  credit(node: { balance: number; normalBalance: string }): number | null;
  isOffNature(node: { balance: number; normalBalance: string }): boolean;
  rows(): { node: ChartNode; level: number; expanded: boolean }[];
};

describe('chart of accounts columns', () => {
  it('puts a positive balance in the debit column', () => {
    const page = build().componentInstance as unknown as Page;
    const row = { balance: 720000, normalBalance: 'debit' };
    expect(page.debit(row)).toBe(720000);
    expect(page.credit(row)).toBeNull();
  });

  it('puts a negative balance in the credit column, as its absolute value', () => {
    const page = build().componentInstance as unknown as Page;
    const row = { balance: -152000, normalBalance: 'credit' };
    expect(page.credit(row)).toBe(152000);
    expect(page.debit(row)).toBeNull();
  });

  it('shows a zero in the account’s OWN nature column, and a dash in the other', () => {
    const page = build().componentInstance as unknown as Page;

    const asset = { balance: 0, normalBalance: 'debit' };
    expect(page.debit(asset)).toBe(0);
    expect(page.credit(asset)).toBeNull();

    const payable = { balance: 0, normalBalance: 'credit' };
    expect(page.credit(payable)).toBe(0);
    expect(page.debit(payable)).toBeNull();
  });

  it('flags a balance sitting against its nature', () => {
    const page = build().componentInstance as unknown as Page;

    // A credit balance on an asset, and a debit balance on a payable.
    expect(page.isOffNature({ balance: -500, normalBalance: 'debit' })).toBe(true);
    expect(page.isOffNature({ balance: 500, normalBalance: 'credit' })).toBe(true);

    expect(page.isOffNature({ balance: 500, normalBalance: 'debit' })).toBe(false);
    expect(page.isOffNature({ balance: -500, normalBalance: 'credit' })).toBe(false);
    // Zero is not "against" anything.
    expect(page.isOffNature({ balance: 0, normalBalance: 'credit' })).toBe(false);
  });

  it('flattens the loaded tree with one indent level per generation', () => {
    const page = build().componentInstance as unknown as Page;
    const rows = page.rows();

    expect(rows.map((row) => row.node.code)).toEqual(['1000', '1110', '1120']);
    expect(rows.map((row) => row.level)).toEqual([0, 1, 1]);
    // Anything that arrived nested is open; a node whose children were not
    // loaded is not — its chevron is what fetches them.
    expect(rows[0].expanded).toBe(true);
    expect(rows[2].expanded).toBe(false);
  });
});
