import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, Subject, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AccountsApi } from '../data-access/accounting.api';
import { AccountFormModal } from './account-form-modal';

/**
 * Adding a sub-account under a branch must open on the BRANCH's type.
 *
 * A child inherits its parent's type — the server refuses anything else with
 * `accountTypeMismatch`, and it refuses it at SAVE, after the whole form has
 * been filled in. The form used to open on `asset` under every heading, so
 * every sub-account of `5100 تكلفة الإنتاج` was a wasted round trip.
 *
 * Two things conspire here and both are pinned below: `form()` seeds the type
 * from the parent, and `toForm` must NOT then patch it back to `'asset'` on the
 * create branch — the same trap its own comment describes for `parentId`, where
 * an absent key is what preserves the seed.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function open(data: Record<string, unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: DIALOG_DATA, useValue: data },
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
      { provide: AccountsApi, useValue: { tree: () => of([]), get: () => EMPTY } },
    ] as any[],
  });

  const fixture = TestBed.createComponent(AccountFormModal);
  fixture.detectChanges();
  return fixture;
}

describe('adding a sub-account under a branch', () => {
  it('opens on the branch type, not on asset', () => {
    const fixture = open({ value: 'new', parentId: 'p1', parentType: 'expense' });
    const form = (fixture.componentInstance as any).form;

    expect(form.get('type').value).toBe('expense');
    expect(form.get('parentId').value).toBe('p1');
  });

  /**
   * THE regression. `toForm(null)` returning `type: 'asset'` patched the seed
   * straight back out, and nothing anywhere would have shown it — the form
   * looked right until the server answered.
   */
  it('keeps the seeded type through the create branch of toForm', () => {
    const fixture = open({ value: 'new', parentId: 'p1', parentType: 'revenue' });
    const form = (fixture.componentInstance as any).form;

    // `load` resolves synchronously with `of(null)`, so the patch has run.
    expect(form.get('type').value).toBe('revenue');
  });

  /**
   * With a parent, the type is not a question — the nature is shown instead.
   *
   * Asserted on what the screen SAYS, not on which component says it: how the
   * read-only nature is presented is a design choice that may change, while the
   * rule that no type is asked for under a branch is the contract.
   */
  it('shows the accounting nature in place of the type picker', () => {
    const fixture = open({ value: 'new', parentId: 'p1', parentType: 'expense' });
    const host = fixture.nativeElement as HTMLElement;

    expect(host.textContent).toContain('factory.accounts.fields.normalBalance');
    // An expense increases on the debit side.
    expect(host.textContent).toContain('factory.normalBalance.debit');
    // And the type is named, so nothing is hidden — only nothing is asked.
    expect(host.textContent).toContain('factory.accountType.expense');
    expect(host.querySelector('sa-select[formControlName="type"]')).toBeNull();
  });

  /** A ROOT account has no parent to inherit from, so the type IS the question. */
  it('still asks for the type when there is no parent', () => {
    const fixture = open({ value: 'new' });
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('sa-select[formControlName="type"]')).not.toBeNull();
    expect(host.querySelector('app-view-field')).toBeNull();
  });
});
