import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Alert, Option, Select } from '@space-ui/ui';

import { ObjectId } from '../../core/models/lis.models';
import { UsersApi } from './data-access/users.api';
import { UserRow } from './data-access/users.models';

export interface UserBranchesData {
  userId: ObjectId;
  username: string;
}

/**
 * Which branches a user is scoped to (API guide section 7.4).
 *
 * Separate from the user form because the API keeps it separate: `PATCH
 * /users/:id` strips `branchIds`, so visibility can never be widened as a side
 * effect of editing a name or a role. Clearing the list is meaningful, not a
 * no-op — an unpinned user is tenant-wide and sees every branch.
 */
@Component({
  selector: 'app-user-branches-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, Select, Option, Alert],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="t('lis.branches.assign.title')"
        [subtitle]="data.username"
        size="md"
        variant="center"
      >
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-alert color="neutral">{{ t('lis.branches.assign.hint') }}</sa-alert>

          <sa-select
            #branches
            api="branches"
            formControlName="branchIds"
            [multiple]="true"
            [show_length]="true"
            [label]="t('lis.branches.assign.field')"
            [placeholder]="t('lis.branches.assign.tenantWide')"
          >
            @for (option of branches.data(); track option._id) {
              <sa-option [value]="option._id" [label]="option.label"></sa-option>
            }
          </sa-select>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<UserRow, UserRow>({
      form: () =>
        inject(NonNullableFormBuilder).group({
          branchIds: [[] as ObjectId[]],
        }),
      // Read the user rather than trusting the row the list held: another
      // operator may have changed the assignment since the page loaded.
      load: () => inject(UsersApi).get(inject<UserBranchesData>(DIALOG_DATA).userId),
      toForm: (row) => ({ branchIds: row.branchIds ?? [] }),
      submit: (value) => {
        const { branchIds } = value as { branchIds: ObjectId[] };
        const { userId } = inject<UserBranchesData>(DIALOG_DATA);
        return inject(UsersApi).setBranches(userId, branchIds ?? []);
      },
      successToastKey: 'lis.branches.assign.saved',
      embedded: true,
    }),
  ],
})
export class UserBranchesModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<UserRow, unknown>;
  protected readonly form = this.store.form;
  protected readonly data = inject<UserBranchesData>(DIALOG_DATA);

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
