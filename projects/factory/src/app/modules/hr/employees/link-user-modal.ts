import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ModalShell } from '@space-ui/modal';
import { Alert, Btn, Option, Select, ToastService } from '@space-ui/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { UsersApi } from '../../users/data-access/users.api';
import { UserLookup } from '../../users/data-access/users.models';
import { EmployeesApi } from '../data-access/hr.api';

export interface LinkUserData {
  employeeId: ObjectId;
  name: string;
  userId: ObjectId | null;
}

/**
 * Link this employee to a login, or break the link.
 *
 * THE EMPLOYEE OWNS THIS RELATIONSHIP. `ErpUser.employeeId` is a mirror the
 * server maintains and never accepts through `/users`, which is why this
 * control lives here and not on the user screen: one relationship with two
 * independently writable pointers is two facts that eventually disagree, and
 * here the disagreement would decide whose payslip somebody sees.
 *
 * A login belongs to at most one employee, so the picker greys out the ones
 * already taken rather than offering them and collecting a 422. That is what
 * `employeeId` on the lookup row is for.
 *
 * Moving a link to a different login clears the old one in the same write, so
 * anything showing user rows is stale afterwards.
 *
 * The link grants NO permissions. It is the pointer a self-service screen reads
 * to answer "which employee record is mine"; RBAC still decides what the login
 * may reach.
 */
@Component({
  selector: 'app-link-user-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Select, Option, Alert, Btn],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('factory.employees.linkUser')" size="md" variant="center">
        <div class="grid gap-4">
          <sa-alert color="primary">
            {{ t('factory.employees.linkUserHint', { name: data.name }) }}
          </sa-alert>

          <!-- sa-select is value-accessor only, so it is driven by a control. -->
          <sa-select
            [formControl]="login"
            [label]="t('factory.employees.fields.login')"
            [hint]="t('factory.employees.fields.loginHint')"
          >
            @for (user of users(); track user._id) {
              <!--
                A login already belonging to somebody else is shown but not
                selectable: hiding it would leave the user wondering where the
                account went.
              -->
              <sa-option
                [value]="user._id"
                [disabled]="isTaken(user)"
                [label]="isTaken(user) ? user.label + ' — ' + t('factory.employees.taken') : user.label"
              ></sa-option>
            }
          </sa-select>
        </div>

        <div modalFooter class="flex gap-2">
          @if (data.userId) {
            <sa-btn color="error" [loading]="busy()" (clicked)="unlink()">
              {{ t('factory.employees.unlinkUser') }}
            </sa-btn>
          }
          <sa-btn
            variant="primary"
            color="success"
            [loading]="busy()"
            [disabled]="!login.value || login.value === data.userId"
            (clicked)="link()"
          >
            {{ t('common.save') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class LinkUserModal {
  protected readonly data = inject<LinkUserData>(DIALOG_DATA);

  private readonly employees = inject(EmployeesApi);
  private readonly usersApi = inject(UsersApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly users = signal<UserLookup[]>([]);
  protected readonly busy = signal(false);
  /** The picked login. A control rather than a signal because sa-select is a
   * value accessor and exposes no value input. */
  protected readonly login = new FormControl<ObjectId | null>(this.data.userId);

  /** The current holder is not "taken" from this employee's point of view. */
  protected readonly currentId = computed(() => this.data.userId);

  constructor() {
    this.usersApi
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.users.set(rows));
  }

  protected isTaken(user: UserLookup): boolean {
    return !!user.employeeId && user.employeeId !== this.data.employeeId;
  }

  protected link(): void {
    const userId = this.login.value;
    if (!userId || this.busy()) return;
    this.busy.set(true);

    this.employees
      .linkUser(this.data.employeeId, userId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.done('factory.employees.linked'),
        error: () => this.busy.set(false),
      });
  }

  protected unlink(): void {
    if (this.busy()) return;
    this.busy.set(true);

    this.employees
      .unlinkUser(this.data.employeeId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.done('factory.employees.unlinked'),
        error: () => this.busy.set(false),
      });
  }

  private done(messageKey: string): void {
    this.busy.set(false);
    this.toaster.show({
      icon: 'check-mark',
      message: this.transloco.translate(messageKey),
      type: 'success',
    });
    this.dialogRef.close(true);
  }
}
