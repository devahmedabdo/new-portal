import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { SaControl, Selection } from '@space/ui';
import { Observable, of } from 'rxjs';

import { LabTest } from '../../core/data/models';
import { toNumber } from '../../core/data/money';
import { TestsStore } from '../../core/data/tests.store';

export interface TestModalData {
  value: string;
}

/** The team's cut cannot exceed what the patient pays for the same test. */
function teamWithinPrice(control: AbstractControl): ValidationErrors | null {
  const price = toNumber(control.parent?.get('price')?.value);
  return toNumber(control.value) > price ? { teamTooBig: true } : null;
}

/** A code identifies a test at the keyboard, so two rows may not share one. */
function uniqueCode(store: TestsStore, currentId: () => string | null) {
  return (control: AbstractControl): ValidationErrors | null => {
    const code = String(control.value ?? '').trim();
    if (!code) return null;
    return store.codeTaken(code, currentId() ?? undefined) ? { duplicateCode: true } : null;
  };
}

/**
 * Create / edit one price-list row.
 *
 * The previous app could only EDIT: the catalogue was a constant in the source,
 * so a lab that started running a new test had to ship a build. Adding and
 * retiring rows is the point of this screen.
 */
@Component({
  selector: 'app-test-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="isNew ? t('cv.priceList.add') : t('cv.priceList.edit')"
        size="md"
        variant="top"
      >
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <sa-control
            formControlName="code"
            autocomplete="off"
            [required]="true"
            [label]="t('cv.priceList.fields.code')"
            [external_message]="
              form.get('code')?.hasError('duplicateCode') ? t('cv.priceList.duplicateCode') : ''
            "
          ></sa-control>

          <sa-control formControlName="category" [label]="t('cv.priceList.fields.category')"></sa-control>

          <sa-control
            formControlName="name"
            class="sm:col-span-2"
            [required]="true"
            [label]="t('cv.priceList.fields.name')"
          ></sa-control>

          <sa-control
            formControlName="price"
            type="number"
            [min]="0"
            [required]="true"
            [label]="t('cv.priceList.fields.price')"
          ></sa-control>

          <sa-control
            formControlName="team"
            type="number"
            [min]="0"
            [label]="t('cv.priceList.fields.team')"
            [hint]="t('cv.priceList.fields.lab') + ': ' + labShare()"
            [external_message]="
              form.get('team')?.hasError('teamTooBig') ? t('cv.priceList.teamTooBig') : ''
            "
          ></sa-control>

          <sa-selection formControlName="active" type="switch" class="sm:col-span-2">
            {{ t('common.active') }}
            <span class="block text-xs text-ink-secondary">
              {{ t('cv.priceList.deactivateHint') }}
            </span>
          </sa-selection>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<LabTest | null, LabTest>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const store = inject(TestsStore);
        const group = fb.group({
          id: fb.control<string | null>(null),
          code: fb.control('', Validators.required),
          name: fb.control('', Validators.required),
          price: fb.control(0, [Validators.required, Validators.min(0)]),
          team: fb.control(0, [Validators.min(0), teamWithinPrice]),
          category: fb.control(''),
          active: fb.control(true),
        });
        group.controls.code.addValidators(uniqueCode(store, () => group.controls.id.value));
        // The team's ceiling moves with the price, so its validity has to be
        // re-checked when the price changes rather than only when it does.
        group.controls.price.valueChanges
          .pipe(takeUntilDestroyed())
          .subscribe(() => group.controls.team.updateValueAndValidity({ emitEvent: false }));
        return group;
      },
      load: () => {
        const { value } = inject<TestModalData>(DIALOG_DATA);
        return of(value === 'new' ? null : (inject(TestsStore).byId(value) ?? null));
      },
      toForm: (test) =>
        test
          ? {
              id: test.id,
              code: test.code,
              name: test.name,
              price: test.price,
              team: test.team,
              category: test.category,
              active: test.active,
            }
          : { id: null, code: '', name: '', price: 0, team: 0, category: '', active: true },
      submit: (value): Observable<LabTest> => {
        const form = value as {
          id: string | null;
          code: string;
          name: string;
          price: number;
          team: number;
          category: string;
          active: boolean;
        };
        const store = inject(TestsStore);
        const payload = {
          code: form.code,
          name: form.name,
          price: toNumber(form.price),
          team: toNumber(form.team),
          category: form.category,
          active: form.active,
        };
        const saved = form.id ? store.update(form.id, payload) : store.create(payload);
        return of(saved!);
      },
      successToastKey: 'cv.priceList.saved',
      embedded: true,
    }),
  ],
})
export class TestFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<LabTest | null, LabTest>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<TestModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((test) => this.dialogRef.close(test));
  }

  /** What the lab keeps, shown live under the team field. */
  protected labShare(): number {
    const price = toNumber(this.form.get('price')?.value);
    const team = toNumber(this.form.get('team')?.value);
    return Math.max(price - team, 0);
  }
}
