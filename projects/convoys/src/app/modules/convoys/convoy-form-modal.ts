import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Datepicker, SaControl } from '@space/ui';
import { Observable, of } from 'rxjs';

import { Convoy } from '../../core/data/models';
import { ConvoysStore, todayIso } from '../../core/data/convoys.store';

export interface ConvoyModalData {
  /** `'new'`, or the id of the convoy being edited. */
  value: string;
}

/**
 * Create or rename a convoy.
 *
 * Saving is synchronous — the store writes to `localStorage` and returns — so
 * `submit` wraps the result in `of()`. That is the only concession the offline
 * app makes to the shared form machinery, and it buys the whole package:
 * dirty tracking, the change stack, the leave guard and the save bar.
 */
@Component({
  selector: 'app-convoy-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Datepicker],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="isNew ? t('cv.convoy.add') : t('cv.convoy.edit')"
        size="md"
        variant="top"
      >
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <sa-control
            formControlName="name"
            class="sm:col-span-2"
            [required]="true"
            [label]="t('cv.convoy.name')"
          ></sa-control>

          <sa-datepicker
            formControlName="date"
            [range]="false"
            [label]="t('cv.convoy.date')"
          ></sa-datepicker>

          <sa-control formControlName="place" [label]="t('cv.convoy.place')"></sa-control>

          <sa-control
            formControlName="notes"
            type="textarea"
            [rows]="2"
            class="sm:col-span-2"
            [label]="t('cv.convoy.notes')"
          ></sa-control>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<Convoy | null, Convoy>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<string | null>(null),
          name: fb.control('', Validators.required),
          date: fb.control(todayIso(), Validators.required),
          place: fb.control(''),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<ConvoyModalData>(DIALOG_DATA);
        if (value === 'new') return of(null);
        return of(inject(ConvoysStore).byId(value) ?? null);
      },
      toForm: (convoy) =>
        convoy
          ? {
              id: convoy.id,
              name: convoy.name,
              date: convoy.date,
              place: convoy.place,
              notes: convoy.notes,
            }
          : { id: null, name: '', date: todayIso(), place: '', notes: '' },
      submit: (value): Observable<Convoy> => {
        const form = value as {
          id: string | null;
          name: string;
          date: string;
          place: string;
          notes: string;
        };
        const store = inject(ConvoysStore);
        const payload = {
          name: form.name,
          date: form.date || todayIso(),
          place: form.place,
          notes: form.notes,
        };

        const saved = form.id ? store.update(form.id, payload) : store.create(payload);
        return of(saved!);
      },
      successToastKey: 'cv.convoy.saved',
      embedded: true,
    }),
  ],
})
export class ConvoyFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<Convoy | null, Convoy>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ConvoyModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    // The saved convoy goes back to whoever opened the modal, so a caller can
    // switch to a convoy it just created without re-reading the store.
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((convoy) => this.dialogRef.close(convoy));
  }
}
