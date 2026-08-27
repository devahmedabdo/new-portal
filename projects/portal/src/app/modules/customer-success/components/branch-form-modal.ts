import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { SaControl } from '@space-ui/ui';
import { of } from 'rxjs';

import { Uuid } from '../../../core/models/hd.models';
import { CustomerSuccessApi } from '../data-access/customer-success.api';
import { CsAddBranchPayload, CsLogEntry } from '../data-access/customer-success.models';

export interface BranchModalData {
  registerUuid: Uuid;
}

/**
 * Open a branch for the tenant.
 *
 * The code is conventionally `B-<something>`, so the field seeds that prefix
 * on first focus the way the legacy form did — a hint that saves two keystrokes
 * without forcing a format the API does not actually enforce.
 */
@Component({
  selector: 'app-branch-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl],
  providers: [
    provideFormStore<null, CsLogEntry>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          nameAr: fb.control('', Validators.required),
          nameEn: fb.control('', Validators.required),
          code: fb.control('', Validators.required),
        });
      },
      load: () => of(null),
      submit: (value) => {
        const { nameAr, nameEn, code } = value as {
          nameAr: string;
          nameEn: string;
          code: string;
        };
        const payload: CsAddBranchPayload = {
          name: { ar: nameAr, en: nameEn },
          code,
          // Locale and reset defaults the legacy hardcoded and never showed.
          // Kept so a branch opened here matches one opened by the old portal;
          // the tenant changes them from their own settings afterwards.
          inv_lang: 1,
          prep_lang: 1,
          reset_start: 1,
          reset: 0,
        };
        const { registerUuid } = inject<BranchModalData>(DIALOG_DATA);
        return inject(CustomerSuccessApi).addBranch(registerUuid, payload);
      },
      successToastKey: 'hd.cs.system.branchAdded',
      embedded: true,
    }),
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('hd.cs.system.addBranch')" size="md" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <sa-control formControlName="nameAr" [required]="true"
            [label]="t('hd.cs.system.fields.branchNameAr')"></sa-control>
          <sa-control formControlName="nameEn" [required]="true"
            [label]="t('hd.cs.system.fields.branchNameEn')"></sa-control>
          <sa-control class="sm:col-span-2" formControlName="code" [required]="true"
            [label]="t('hd.cs.system.fields.branchCode')"
            [hint]="t('hd.cs.system.fields.branchCodeHint')"
            (focusin)="seedCode()"></sa-control>
        </form>

        <app-form-save-bar modalFooter mode="embedded"></app-form-save-bar>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class BranchFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, CsLogEntry>;
  protected readonly form = this.store.form;

  private readonly dialogRef = inject(DialogRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((log) => this.dialogRef.close(log ?? true));
  }

  /** Only ever seeds an empty field, so it never fights someone editing. */
  protected seedCode(): void {
    const code = this.form.get('code')!;
    if (!code.value) code.setValue('B-');
  }
}
