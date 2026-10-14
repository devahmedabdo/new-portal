import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { Observable, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { StockLotsApi } from '../data-access/stock.api';
import { LotTrace } from '../data-access/stock.models';
import { LotTracePage } from './lot-trace-page';

/**
 * The trace screen renders — with ancestry and without it.
 *
 * This is the check CLAUDE.md exists for: the screen is built from projected
 * content (`[title-end]` into `sa-card`), a template rendered twice through
 * `NgTemplateOutlet`, and `sa-column` cells that only receive their row because
 * the table passes it as context. Every one of those fails at RENDER time and
 * none of them fails the build — a wrong projection selector puts the print
 * button in the card body and nothing errors at all.
 *
 * The isolated case matters as much as the full one: a lot with no parents, no
 * children and no movements takes the `@else` branch of all three sections, and
 * that branch is the one nobody looks at.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** A lot as the server sends it, trimmed to what the screen reads. */
function lot(code: string, extra: Record<string, unknown> = {}): any {
  return {
    _id: code.toLowerCase(),
    code,
    itemId: 'i1',
    item: { _id: 'i1', code: 'KRAFT', name: { ar: 'كرافت', en: 'Kraft' } },
    lotType: 'reel',
    initialQuantity: 2850,
    remainingQuantity: 1200,
    stockValue: 4800,
    isConsumed: false,
    qcStatus: 'approved',
    warehouse: { _id: 'w1', code: 'WH1', name: { ar: 'المخزن', en: 'Main' } },
    location: 'A-12',
    producedAt: '2026-09-01T08:00:00',
    measured: { grade: 'TL', gsm: 140, width: 1600, moisture: 7.5 },
    ...extra,
  };
}

const FULL: LotTrace = {
  lot: lot('JR-2026-00125'),
  parents: [lot('LOT-00001')],
  children: [lot('RL-00090'), lot('RL-00091')],
  movements: [
    {
      movementId: 'm1',
      code: 'SM-00001',
      date: '2026-09-01T08:00:00',
      movementType: 'production_receipt',
      movementStatus: 'posted',
      description: 'Produced',
      direction: 'in',
      quantity: 2850,
    },
    {
      movementId: 'm2',
      code: 'SM-00002',
      date: '2026-09-03T10:00:00',
      movementType: 'issue',
      movementStatus: 'reversed',
      description: 'Issued to slitter',
      direction: 'out',
      quantity: 1650,
    },
  ] as LotTrace['movements'],
};

const ISOLATED: LotTrace = {
  lot: lot('LOT-00500', { measured: null }),
  parents: [],
  children: [],
  movements: [],
};

function render(trace: LotTrace) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: { paramMap: of(convertToParamMap({ id: trace.lot._id })) },
      },
      {
        provide: StockLotsApi,
        useValue: { trace: (): Observable<LotTrace> => of(trace) },
      },
    ] as any[],
  });

  const fixture = TestBed.createComponent(LotTracePage);
  fixture.detectChanges();
  return fixture;
}

describe('the lot trace screen renders', () => {
  it('renders a lot with ancestry, descendants and movements', () => {
    const fixture = render(FULL);
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('JR-2026-00125');
    expect(text).toContain('LOT-00001');
    expect(text).toContain('RL-00090');
  });

  it('renders a lot with none of the three', () => {
    const fixture = render(ISOLATED);
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('LOT-00500');
    expect(text).toContain('factory.lotTrace.noParents');
    expect(text).toContain('factory.lotTrace.noChildren');
    expect(text).toContain('factory.lotTrace.noMovements');
    expect(text).toContain('factory.lotTrace.isolatedHint');
  });

  /**
   * The print button is projected into `sa-card` on `[title-end]`. Selector
   * projection is the failure mode that renders in the WRONG PLACE rather than
   * erroring — the same class of bug as `modalFooter` vs `modal-footer`.
   */
  it('puts the print action in the card header, not the body', () => {
    const fixture = render(FULL);
    const header = fixture.nativeElement.querySelector('sa-card [title-end]');

    expect(header).not.toBeNull();
    expect(header.textContent).toContain('factory.labels.printOne');
  });

  /**
   * Both directions come from ONE `<ng-template>`. They were two verbatim
   * copies, which is how a fix to one silently stops applying to the other.
   */
  it('renders both hop directions from the shared chip template', () => {
    const fixture = render(FULL);
    const chips = fixture.nativeElement.querySelectorAll('button.rounded-2xl');
    const codes = Array.from(chips, (chip: any) => chip.textContent.trim());

    // One parent and two children, each carrying the measured summary the
    // single template renders.
    expect(codes.length).toBe(3);
    expect(codes.every((code) => code.includes('140 g/m²'))).toBe(true);
  });

  /**
   * Every cell reads at the START, figures included.
   *
   * The quantity columns used to be `[numeric]`, which end-aligns the cell and
   * forces `dir="ltr"` on it. That is gone by decision: one alignment across the
   * whole screen rather than two. This pins it, because `[numeric]` is still an
   * input on `sa-column` and adding it back is a one-word change.
   */
  it('leaves every ledger cell start-aligned, figures included', () => {
    const fixture = render(FULL);
    const rows = fixture.nativeElement.querySelectorAll('sa-table tbody tr');
    const cells = fixture.nativeElement.querySelectorAll('sa-table tbody td');

    expect(rows.length).toBe(2);
    expect(fixture.nativeElement.querySelectorAll('sa-table tbody td.numeric-col').length).toBe(0);
    expect(
      Array.from(cells, (cell: any) => cell.getAttribute('dir')).every((dir) => dir === null),
    ).toBe(true);
  });

  /** A reversed line is still counted, so it is marked rather than hidden. */
  it('marks a reversed ledger line', () => {
    const fixture = render(FULL);

    expect(fixture.nativeElement.textContent).toContain('factory.movementStatus.reversed');
  });
});
