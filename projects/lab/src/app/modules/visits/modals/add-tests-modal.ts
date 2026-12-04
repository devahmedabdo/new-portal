import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Icon } from '@space/ui';

import { ObjectId } from '../../../core/models/lis.models';
import { VisitSettingsService } from '../../../core/settings/visit-settings';
import { VisitsApi } from '../data-access/visits.api';
import { VisitItem } from '../data-access/visits.models';
import { TestPicker } from '../test-picker/test-picker';

export interface AddTestsModalData {
  visitId: ObjectId;
  visitCode: string;
  /** The tests already on the visit — shown in the picker, never offered again. */
  existingTestIds: ObjectId[];
}

/**
 * More tests on a visit that already exists (`POST /visits/:id/items`).
 *
 * Only the tests: prices come from the visit's price list and the invoice is
 * re-priced server-side, so nothing about money is asked or previewed here —
 * the same rule the new-visit form follows.
 *
 * The test picker shows the tests already on the visit ticked and unpickable.
 * The server refuses them anyway (422 on `tests`), and the form store shows
 * that refusal under the picker, for the case where somebody else added the
 * same test meanwhile.
 */
@Component({
  selector: 'app-add-tests-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, Icon, TestPicker],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.visits.addTests.title')" [subtitle]="data.visitCode" size="lg" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4">
          <app-test-picker [control]="testsControl" [exclude]="data.existingTestIds" [later]="laterOffered()"></app-test-picker>

          <p class="flex items-center gap-2 text-xs text-ink-secondary">
            <sa-icon icon="circle-info" [size]="16"></sa-icon>
            {{ t('lis.visits.addTests.hint') }}
          </p>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<null, VisitItem[]>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          tests: fb.control<ObjectId[]>([], [Validators.required, Validators.minLength(1)]),
          // The added tests whose sample is not drawn now — written by the test picker.
          collectLater: fb.control<ObjectId[]>([]),
        });
      },
      submit: (value) => {
        const data = inject<AddTestsModalData>(DIALOG_DATA);
        const { tests, collectLater } = value as { tests: ObjectId[]; collectLater?: ObjectId[] };
        return inject(VisitsApi).addTests(
          data.visitId,
          tests,
          (collectLater ?? []).filter((id) => tests.includes(id)),
        );
      },
      successToastKey: 'lis.visits.addTests.added',
      embedded: true,
    }),
  ],
})
export class AddTestsModal {
  protected readonly data = inject<AddTestsModalData>(DIALOG_DATA);
  protected readonly store = inject(FormStoreProvider) as FormStore<null, VisitItem[]>;
  protected readonly form = this.store.form;
  protected readonly testsControl = this.form.get('tests') as AbstractControl<ObjectId[] | null>;
  private readonly laterControl = this.form.get('collectLater') as AbstractControl<ObjectId[] | null>;
  private readonly visitSettings = inject(VisitSettingsService);
  /** «Not drawn now» on each added test — only where the laboratory collects on save. */
  protected readonly laterOffered = computed(() =>
    this.visitSettings.settings().hideCollect ? this.laterControl : null,
  );
}
