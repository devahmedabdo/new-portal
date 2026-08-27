import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalShell } from '@space-ui/modal';
import { Btn } from '@space-ui/ui';

import { Id, Uuid } from '../../../core/models/hd.models';
import { CsLogEntry } from '../data-access/customer-success.models';
import { RenewForm } from './renew-form';

export interface RenewData {
  registerId: Id;
  registerUuid: Uuid;
  expireAt: string | null;
  /** Preselects the plan when the subscription read has nothing to offer. */
  planName?: string | null;
  /** Open pre-filled for a short extension rather than a full renewal. */
  grace?: boolean;
}

/**
 * The renewal, in a dialog.
 *
 * A thin shell: `<app-renew-form>` owns the plan picker, the add-on counts,
 * the running total and the request itself. Only the submit button lives
 * here, in the dialog footer where every other modal keeps its confirm — the
 * form cannot put it there itself, because a `[modalFooter]` inside a
 * projected child never reaches the shell that selects for it.
 */
@Component({
  selector: 'app-renew-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, RenewForm, Btn],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('hd.cs.actions.renew')" size="lg" variant="top">
        <app-renew-form
          #renew
          [registerId]="data.registerId"
          [registerUuid]="data.registerUuid"
          [expireAt]="data.expireAt"
          [planName]="data.planName ?? null"
          [grace]="!!data.grace"
          (saved)="onSaved($event)"
        ></app-renew-form>

        <div modalFooter class="flex justify-end">
          <sa-btn
            variant="primary"
            color="success"
            icon="reload"
            [disabled]="renew.loading() || renew.form.invalid"
            [loading]="renew.submitting()"
            (clicked)="renew.submit()"
          >
            {{ t('hd.cs.actions.renew') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class RenewModal {
  protected readonly data = inject<RenewData>(DIALOG_DATA);

  private readonly dialogRef = inject(DialogRef);

  /** Hands the log entry back so the 360 view can prepend it. */
  protected onSaved(log: CsLogEntry): void {
    this.dialogRef.close(log ?? true);
  }
}
