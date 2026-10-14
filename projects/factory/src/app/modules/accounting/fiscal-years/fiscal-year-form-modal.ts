import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import {
  Alert,
  Datepicker,
  SaControl,
} from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { FiscalYearsApi } from '../data-access/accounting.api';
import {
  FiscalYearPayload,
  FiscalYearRow,
  toApiDate,
} from '../data-access/accounting.models';

interface YearModalData {
  value: string;
}

interface YearFormValue {
  id: ObjectId | null;
  code: string;
  name: string;
  year: number | string;
  startDate: string;
  endDate: string;
  notes: string;
}

/**
 * Create or edit a fiscal year.
 *
 * **The two dates are optional and default to the calendar year.** A factory
 * whose financial year runs April to March fills them in; everyone else leaves
 * them alone. They are stored rather than derived precisely because that choice
 * is a policy, and the twelve monthly periods are built from whatever is saved.
 *
 * **`year` cannot be changed after creation.** It is the year's identity, it
 * carries a unique index, and the periods were built from it — so the control is
 * READ-ONLY on an edit rather than hidden, which would leave the user wondering
 * where it went, and read-only rather than `disable()`d, because a disabled
 * control drops out of the form value entirely.
 *
 * `yearStatus` and `periods` are not here at all: the first moves only through
 * the close endpoints, and the second is derived. A closed year rejects every
 * edit, and so does one that already carries journal entries — both surface as
 * a translated 422 rather than being pre-empted here, because whether entries
 * exist is not something this form can know.
 */
@Component({
  selector: 'app-fiscal-year-form-modal',
  templateUrl: './fiscal-year-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Datepicker,
    Alert,
  ],
  providers: [
    provideFormStore<FiscalYearRow | null, FiscalYearRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.control('', Validators.required),
          year: fb.control<number | string>(new Date().getFullYear(), [
            Validators.required,
            Validators.min(2000),
            Validators.max(2200),
          ]),
          startDate: fb.control(''),
          endDate: fb.control(''),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<YearModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(FiscalYearsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              year: row.year,
              startDate: toApiDate(row.startDate) ?? '',
              endDate: toApiDate(row.endDate) ?? '',
              notes: row.notes ?? '',
            }
          : {
              id: null,
              code: '',
              name: '',
              year: new Date().getFullYear(),
              startDate: '',
              endDate: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as YearFormValue;
        const api = inject(FiscalYearsApi);

        const body: FiscalYearPayload = {
          name: v.name.trim(),
          year: Number(v.year),
        };
        const code = v.code?.trim().toUpperCase();
        if (code) body.code = code;
        // Omitted rather than sent empty, so the server's calendar-year default
        // actually happens.
        if (v.startDate) body.startDate = v.startDate;
        if (v.endDate) body.endDate = v.endDate;
        if (v.notes?.trim()) body.notes = v.notes.trim();

        // `year` is the year's identity and the server omits it from PATCH.
        if (v.id) {
          const { year: _year, ...patch } = body;
          return api.update(v.id, patch);
        }
        return api.create(body);
      },
      successToastKey: 'factory.fiscalYears.saved',
      embedded: true,
    }),
  ],
})
export class FiscalYearFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    FiscalYearRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<YearModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
