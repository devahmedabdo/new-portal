import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormArray, FormGroup, FormControl, ReactiveFormsModule } from '@angular/forms';
import { describe, expect, it } from 'vitest';

/**
 * Deleting a line removed the WRONG ROW, in every line editor in the app.
 *
 * The shape was `@for (line of lines.controls; track $index)` over a
 * `formArrayName`, with `[formGroupName]="$index"` on each row — twenty of them
 * across purchasing, sales, production, accounting and the rest.
 *
 * `formGroupName` resolves its control from the array when its NAME input
 * changes. Tracking by `$index` leaves every surviving row at the index it
 * already had, so no name changes and no row re-resolves: each goes on
 * rendering the control it captured when it was created. Remove the middle of
 * three and the array is correct while the DOM still shows rows 0 and 1 bound
 * to the OLD groups — and the row that disappears is the last one, because the
 * loop is simply one item shorter.
 *
 * So the user deletes a line, watches a different line vanish, and the values
 * left on screen are no longer the ones the form holds. Nothing throws, and a
 * save writes what the array says rather than what was read off the screen.
 *
 * ## Tracking the control is not enough on its own
 *
 * `track line` with `[formGroupName]="$index"` moves the rows correctly and
 * then throws **NG0100** — `$index` changes during the check that follows the
 * removal. It trades a silent bug for a loud one.
 *
 * ## What works: bind the row to the CONTROL, not to a position
 *
 *   @for (line of lines.controls; track line) {
 *     <div [formGroup]="line">
 *
 * There is no index in it anywhere, so there is nothing to go stale and
 * nothing to change mid-check.
 */

function threeLines(): FormArray<FormGroup> {
  return new FormArray([
    new FormGroup({ label: new FormControl('first') }),
    new FormGroup({ label: new FormControl('second') }),
    new FormGroup({ label: new FormControl('third') }),
  ]);
}

/** The shape every line editor in the app used. Kept executable. */
@Component({
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form">
      <div formArrayName="lines">
        @for (line of lines.controls; track $index) {
          <div [formGroupName]="$index">
            <input formControlName="label" />
          </div>
        }
      </div>
    </form>
  `,
})
class TrackedByIndex {
  readonly form = new FormGroup({ lines: threeLines() });
  get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }
}

/** The shape they use now. */
@Component({
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form">
      <div formArrayName="lines">
        @for (line of lines.controls; track line) {
          <div [formGroup]="line">
            <input formControlName="label" />
          </div>
        }
      </div>
    </form>
  `,
})
class BoundToControl {
  readonly form = new FormGroup({ lines: threeLines() });
  get lines(): FormArray<FormGroup> {
    return this.form.get('lines') as FormArray<FormGroup>;
  }
}

function render(host: typeof TrackedByIndex | typeof BoundToControl) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [host],
    providers: [provideZonelessChangeDetection()],
  });
  const fixture = TestBed.createComponent(host);
  fixture.detectChanges();
  return fixture;
}

function shown(fixture: { nativeElement: HTMLElement }): string[] {
  return Array.from(
    fixture.nativeElement.querySelectorAll('input'),
    (input) => (input as HTMLInputElement).value,
  );
}

describe('removing the middle line of three', () => {
  it('leaves the screen showing what the form holds', () => {
    const fixture = render(BoundToControl);
    const host = fixture.componentInstance as BoundToControl;

    host.lines.removeAt(1);
    fixture.detectChanges();

    expect(host.lines.getRawValue()).toEqual([{ label: 'first' }, { label: 'third' }]);
    expect(shown(fixture)).toEqual(['first', 'third']);
  });

  /** Binding by object must still write BACK into the array, or a save is empty. */
  it('still writes edits back into the array', () => {
    const fixture = render(BoundToControl);
    const host = fixture.componentInstance as BoundToControl;

    host.lines.removeAt(1);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelectorAll('input')[1] as HTMLInputElement;
    input.value = 'edited';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(host.lines.getRawValue()).toEqual([{ label: 'first' }, { label: 'edited' }]);
  });

  /**
   * The bug itself, so the fix is measured against something rather than
   * asserted. If a future Angular re-resolves `formGroupName` on a reused row
   * this starts failing — worth knowing, because the guard below could then go.
   */
  it('showed a STALE row when the index was tracked', () => {
    const fixture = render(TrackedByIndex);
    const host = fixture.componentInstance as TrackedByIndex;

    host.lines.removeAt(1);
    fixture.detectChanges();

    // The form is right...
    expect(host.lines.getRawValue()).toEqual([{ label: 'first' }, { label: 'third' }]);
    // ...and the screen is not: the deleted line is still on it, and the last
    // one went instead.
    expect(shown(fixture)).toEqual(['first', 'second']);
  });
});

/**
 * The scan, in the manner of `app.config.spec.ts`.
 *
 * One rendering test cannot guard twenty templates, and this is a mistake that
 * gets copied every time a line editor is written: the shape reads correct, the
 * build is clean, and the failure is silent.
 *
 * The rule is on `[formGroupName]="$index"` alone, because the tests above show
 * it is broken with EITHER tracking — stale rows with `track $index`, NG0100
 * with `track line`. A row binds to its control or it is wrong.
 */
describe('no line editor binds a row by index', () => {
  /** Every module template, as raw text — the glob `app.config.spec` uses. */
  const TEMPLATES = import.meta.glob('../modules/**/*.html', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;

  const ROW_BY_INDEX = '[formGroupName]="$index"';

  /*
   * A positive control, and not decoration: a moved folder or a glob that
   * stopped matching would leave the real assertion passing over nothing —
   * which is exactly the class of failure this file exists to prevent.
   */
  it('finds the templates at all', () => {
    expect(Object.keys(TEMPLATES).length).toBeGreaterThan(20);
  });

  it('never binds a form group to $index', () => {
    const offenders: string[] = [];

    for (const [path, html] of Object.entries(TEMPLATES)) {
      html.split('\n').forEach((line, index) => {
        if (line.includes(ROW_BY_INDEX)) offenders.push(`${path}:${index + 1}`);
      });
    }

    expect(offenders).toEqual([]);
  });
});
