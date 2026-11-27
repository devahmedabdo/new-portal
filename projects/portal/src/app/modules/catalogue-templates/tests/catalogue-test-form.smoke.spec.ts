import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { TemplateTestFormModal } from './template-test-form-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render(value: string) {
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
      { provide: DIALOG_DATA, useValue: { value } },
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
    ] as never[],
  });
  const fixture = TestBed.createComponent(TemplateTestFormModal);
  fixture.detectChanges();
  return fixture;
}

/**
 * The template test form renders on both paths, and "create from this test"
 * adds a row carrying the test's code — the rule both apps share.
 */
describe('the template test form', () => {
  it('renders for a new test, with the parameters section', () => {
    const host = render('new').nativeElement as HTMLElement;
    expect(host.textContent).toContain('portal.catalogue.tests.parametersTitle');
    expect(host.textContent).toContain('portal.catalogue.parameters.quickCreate');
  });

  it('renders for an existing test, offering to manage parameters instead', async () => {
    const fixture = render('6a0000000000000000000003');

    // The form body appears once the record has loaded — answer that request,
    // or all there is to see is the title and the save bar.
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.endsWith('catalogue-templates/tests/6a0000000000000000000003'))) {
      request.flush({
        _id: '6a0000000000000000000003',
        category: 'c1',
        name: 'Glucose',
        code: 'GLU',
        sampleType: 'blood',
        isActive: true,
      });
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('portal.catalogue.tests.manageParameters');
    // …and not the create-time section, which PATCH could never honour.
    expect(host.textContent).not.toContain('portal.catalogue.parameters.quickCreate');
  });

  it('creates a parameter row from the test once it has a name, coded after that name', () => {
    const fixture = render('new');
    const form = fixture.componentInstance as unknown as {
      form: { patchValue(value: unknown): void };
      quickBlocker(): string | null;
      quickCreate(): void;
      parameters: { length: number; at(i: number): { getRawValue(): { code: string; inline: unknown } } };
    };

    // Nothing to name it after yet: the shared rule waits for the NAME, which
    // is what the code is derived from.
    expect(form.quickBlocker()).toBe('name');

    form.form.patchValue({ code: 'glu', name: 'Glucose' });
    expect(form.quickBlocker()).toBeNull();

    form.quickCreate();
    expect(form.parameters.length).toBe(1);
    expect(form.parameters.at(0).getRawValue().code).toBe('GLU');
    expect(form.parameters.at(0).getRawValue().inline).toBeTruthy();

    // A second click is refused as a duplicate, not added twice.
    form.quickCreate();
    expect(form.parameters.length).toBe(1);
  });

  it('creates a test with its sections, each parameter under the section it was placed in', () => {
    const fixture = render('new');
    const modal = fixture.componentInstance as unknown as {
      form: {
        patchValue(value: unknown): void;
        get(path: string): { setValue(value: unknown, options?: object): void } | null;
      };
      store: { save(): void };
      newSection: { setValue(value: string): void };
      sections: () => { _id: string; name: string }[];
      addSection(): void;
      quickCreate(): void;
      parameters: { at(i: number): { get(path: string): { setValue(value: unknown): void } | null } };
    };

    modal.form.get('category')?.setValue('6a0000000000000000000009', { emitModelToViewChange: false });
    modal.form.patchValue({ code: 'urine', name: 'Urine Analysis' });
    modal.newSection.setValue('Microscopic examination');
    modal.addSection();
    // The same name again, in another case, is refused before anything is sent.
    modal.newSection.setValue('MICROSCOPIC examination');
    modal.addSection();
    expect(modal.sections()).toHaveLength(1);

    modal.quickCreate();
    const [section] = modal.sections();
    modal.parameters.at(0).get('section')?.setValue(section._id);
    modal.store.save();

    const request = TestBed.inject(HttpTestingController).expectOne(
      (req) => req.method === 'POST' && req.url.endsWith('catalogue-templates/tests'),
    );
    const body = request.request.body as { sections: unknown; parameters: Record<string, unknown>[] };
    expect(body.sections).toEqual([{ _id: section._id, name: 'Microscopic examination' }]);
    // `UA`, from the NAME — not `URINE`, the test's own code. A parameter
    // carrying the analysis's code is what filled the catalogue with readings
    // called `TD-00001` on the laboratory side.
    expect(body.parameters[0]).toMatchObject({ code: 'UA', section: section._id });
  });

  it('offers "pictures with the result" — copied to a lab on import — and sends it', () => {
    const fixture = render('new');
    const modal = fixture.componentInstance as unknown as {
      form: {
        patchValue(value: unknown): void;
        get(path: string): { setValue(value: unknown, options?: object): void } | null;
      };
      store: { save(): void };
    };
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-template-accepts-images] sa-selection')).not.toBeNull();

    modal.form.get('category')?.setValue('6a0000000000000000000009', { emitModelToViewChange: false });
    modal.form.patchValue({ code: 'urine', name: 'Urine Analysis', acceptsImages: true, isCulture: true });
    modal.store.save();

    const request = TestBed.inject(HttpTestingController).expectOne(
      (req) => req.method === 'POST' && req.url.endsWith('catalogue-templates/tests'),
    );
    expect(request.request.body.acceptsImages).toBe(true);
    expect(request.request.body.isCulture).toBe(true);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-template-is-culture] sa-selection')).not.toBeNull();
  });
});

/**
 * The modal is tabbed, and the rules that decide what an analysis says of its
 * own numbers have a tab to themselves — as they do on the laboratory's side.
 *
 * It used to be one long form: the details, then a screenful of rules, then the
 * sections, then the parameters. The rules are the part somebody opens on
 * purpose and everybody else scrolls past.
 */
describe('the template test form’s tabs', () => {
  const panes = (host: HTMLElement) => Array.from(host.querySelectorAll('[item]'));
  const paneOf = (host: HTMLElement, selector: string) =>
    host.querySelector(selector)?.closest('[item]') ?? null;

  it('puts the rules in a tab of their own, apart from the details and the parameters', () => {
    const fixture = render('new');
    const host = fixture.nativeElement as HTMLElement;

    expect(panes(host)).toHaveLength(4);
    const rules = paneOf(host, 'lab-interpretation-rules');
    expect(rules).not.toBeNull();
    expect(rules).not.toBe(paneOf(host, '[formControlName="code"]'));
    expect(rules).not.toBe(paneOf(host, '[data-test-sections]'));
    // The details and the sections stay apart too.
    expect(paneOf(host, '[formControlName="code"]')).not.toBe(paneOf(host, '[data-test-sections]'));
  });

  it('names each tab, and counts the rules on the one holding them', () => {
    const fixture = render('new');
    const host = fixture.nativeElement as HTMLElement;

    expect(host.textContent).toContain('portal.catalogue.tests.tabs.details');
    expect(host.textContent).toContain('portal.catalogue.tests.tabs.moreInfo');
    expect(host.textContent).toContain('reportDesign.interpretations.title');
    expect(host.textContent).toContain('portal.catalogue.tests.tabs.parameters');
  });

  it('keeps the description, the method and the default note together on “Additional information”', () => {
    const fixture = render('new');
    const host = fixture.nativeElement as HTMLElement;
    const info = paneOf(host, '[data-template-more-info]');

    expect(info).not.toBeNull();
    for (const field of ['[data-template-description-ar]', '[data-template-description-en]', '[formGroupName="method"]', '[formControlName="reportComment"]']) {
      expect(paneOf(host, field)).toBe(info);
    }
    expect(info).not.toBe(paneOf(host, '[formControlName="code"]'));
  });

  it('sends the description, both halves, trimmed', () => {
    const fixture = render('new');
    const modal = fixture.componentInstance as unknown as {
      form: { patchValue(value: unknown): void; get(path: string): { setValue(value: unknown, options?: object): void } | null };
      store: { save(): void };
    };
    modal.form.get('category')?.setValue('6a0000000000000000000009', { emitModelToViewChange: false });
    modal.form.patchValue({ code: 'HBA1C', name: 'HbA1c', description: { ar: ' متوسط السكر ', en: '' } });
    modal.store.save();

    const request = TestBed.inject(HttpTestingController).expectOne(
      (req) => req.method === 'POST' && req.url.endsWith('catalogue-templates/tests'),
    );
    expect(request.request.body.description).toEqual({ ar: 'متوسط السكر', en: '' });
  });
});

/**
 * Ordering in the parameters tab, and the row a section is renamed in.
 *
 * Both lists are dragged, as on the laboratory's side — one tab offering two
 * ways to reorder is one way too many. The rename row holds a LABELLED field
 * beside its buttons, so it aligns on the bottom: centred, the buttons sit
 * halfway up the label. And the button that commits comes last, after the one
 * that backs out.
 */
describe('reordering and renaming sections', () => {
  it('makes both lists drop lists, with a handle on every row', () => {
    const fixture = render('new');
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('[data-section-list][cdkDropList]')).not.toBeNull();
    expect(host.querySelector('[data-parameter-list][cdkDropList]')).not.toBeNull();
    // And the arrows they replace are gone.
    expect(host.querySelector('[data-section-list] sa-btn[icon="arrow-up"]')).toBeNull();
    expect(host.querySelector('[data-parameter-list] sa-btn[icon="arrow-down"]')).toBeNull();
  });

  it('drags a section to a new place, however far', () => {
    const fixture = render('new');
    const modal = fixture.componentInstance as unknown as {
      newSection: { setValue(value: string): void };
      addSection(): void;
      sections: () => { name: string }[];
      dropSection(event: { previousIndex: number; currentIndex: number }): void;
    };
    for (const name of ['Physical', 'Chemical', 'Microscopic']) {
      modal.newSection.setValue(name);
      modal.addSection();
    }
    fixture.detectChanges();

    modal.dropSection({ previousIndex: 2, currentIndex: 0 });
    expect(modal.sections().map((section) => section.name)).toEqual(['Microscopic', 'Physical', 'Chemical']);
  });

  it('renames on a row aligned to its field, with cancel before save', () => {
    const fixture = render('new');
    const modal = fixture.componentInstance as unknown as {
      newSection: { setValue(value: string): void };
      addSection(): void;
      sections: () => { _id: string; name: string }[];
      startRename(section: { _id: string; name: string }): void;
    };
    modal.newSection.setValue('Physical');
    modal.addSection();
    fixture.detectChanges();
    modal.startRename(modal.sections()[0]);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const row = host.querySelector('[data-section-list] > div')!;
    expect(row.className).toContain('items-end');
    expect(row.className).not.toContain('items-center');

    const buttons = Array.from(row.querySelectorAll('sa-btn')).map((button) => button.textContent!.trim());
    expect(buttons).toEqual(['common.cancel', 'common.save']);
  });
});
