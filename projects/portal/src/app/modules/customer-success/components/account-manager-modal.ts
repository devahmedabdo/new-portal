import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ModalShell } from '@space-ui/modal';
import { Btn, Option, Select, ToastService } from '@space-ui/ui';

import { Id, Uuid } from '../../../core/models/hd.models';
import { CustomerSuccessApi } from '../data-access/customer-success.api';
import { CsLogEntry } from '../data-access/customer-success.models';

export interface AccountManagerData {
  registerUuid: Uuid;
  /** Who holds it now, so the picker opens on them. */
  current?: { id?: Id; name?: string };
}

/** What the caller needs to reflect the change without refetching the client. */
export interface AccountManagerResult {
  id: Id;
  name?: string;
  /** The log entry the reassignment produced, when the API returned one. */
  entry?: CsLogEntry;
}

/**
 * Reassign the account manager (مدير الحساب).
 *
 * A modal rather than an inline field on the summary card: the card is a
 * read-only glance at the account, and dropping a live combobox into it moved
 * the rows around whenever someone clicked edit.
 *
 * Addressed by `register_uuid` — a third id on this module, and not the client
 * uuid the account read returns.
 */
@Component({
  selector: 'app-account-manager-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Select, Option, Btn],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="t('hd.cs.assignManager')"
        [subtitle]="data.current?.name"
        size="sm"
        variant="top"
      >
        <form [formGroup]="form">
          <sa-select
            #managers
            api="users"
            formControlName="id"
            [required]="true"
            [show_search]="true"
            [auto_fetch]="true"
            (get_value)="options.set($event ?? [])"
            [label]="t('hd.cs.fields.accountManager')"
          >
            @for (user of managers.data(); track user.id) {
              <sa-option [value]="user.id" [label]="user.name"></sa-option>
            }
          </sa-select>
        </form>

        <div modalFooter class="flex items-center justify-end gap-2">
          <sa-btn variant="" [disabled]="saving()" (clicked)="close()">
            {{ t('common.cancel') }}
          </sa-btn>
          <sa-btn
            variant="primary"
            color="success"
            icon="save"
            [loading]="saving()"
            [disabled]="form.invalid"
            (clicked)="save()"
          >
            {{ t('common.save') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class AccountManagerModal {
  protected readonly data = inject<AccountManagerData>(DIALOG_DATA);
  protected readonly saving = signal(false);

  /** Filled by the select, so the chosen user can be named without a refetch. */
  protected readonly options = signal<{ id: Id; name?: string }[]>([]);

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(CustomerSuccessApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef<AccountManagerResult | null>);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = this.fb.group({
    id: this.fb.control<Id | null>(this.data.current?.id ?? null, Validators.required),
  });

  protected save(): void {
    const id = this.form.getRawValue().id;
    if (id === null || this.saving()) return;

    this.saving.set(true);
    this.api
      .assignAccountManager(this.data.registerUuid, id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (entry) => {
          this.saving.set(false);
          this.toaster.show({
            message: this.transloco.translate('hd.cs.managerAssigned'),
            icon: 'circle-check',
            type: 'success',
          });

          // The picked option names the new manager; the response may not.
          const picked = this.options().find((user) => String(user.id) === String(id));
          this.dialogRef.close({ id, name: picked?.name, entry: entry ?? undefined });
        },
        error: () => this.saving.set(false),
      });
  }

  protected close(): void {
    this.dialogRef.close(null);
  }
}
