import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import { Btn, SaControl, Selection } from '@space/ui';

import { SiteLeadsApi } from './data-access/site-leads.api';
import { LEAD_STATES, LeadState, SiteLeadRow } from './data-access/site-leads.models';

export interface LeadFollowData {
  lead: SiteLeadRow;
}

/** One demo request: what the visitor wrote, and where it stands with us. */
@Component({
  selector: 'app-lead-follow-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, SaControl, Selection, FormsModule, DatePipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="lead.lab" size="md" variant="top">
        <div class="grid gap-4" data-lead-follow>
          <dl class="grid grid-cols-2 gap-3 text-sm">
            <div><dt class="text-xs text-ink-secondary">{{ t('portal.leads.fields.name') }}</dt><dd>{{ lead.name }}</dd></div>
            <div>
              <dt class="text-xs text-ink-secondary">{{ t('portal.leads.fields.phone') }}</dt>
              <dd><a class="text-success-600 hover:underline dark:text-success-400" dir="ltr" [href]="'https://wa.me/' + digits(lead.phone)" target="_blank" rel="noopener">{{ lead.phone }}</a></dd>
            </div>
            <div><dt class="text-xs text-ink-secondary">{{ t('portal.leads.fields.city') }}</dt><dd>{{ lead.city || '—' }}</dd></div>
            <div><dt class="text-xs text-ink-secondary">{{ t('portal.leads.fields.edition') }}</dt><dd>{{ t('portal.leads.editions.' + lead.edition) }}</dd></div>
            <div class="col-span-2"><dt class="text-xs text-ink-secondary">{{ t('portal.leads.fields.note') }}</dt><dd class="whitespace-pre-line">{{ lead.note || '—' }}</dd></div>
            <div class="col-span-2"><dt class="text-xs text-ink-secondary">{{ t('portal.leads.fields.createdAt') }}</dt><dd>{{ lead.createdAt | date: 'yyyy-MM-dd HH:mm' }}</dd></div>
          </dl>

          <div>
            <span class="mb-2 block text-sm text-ink">{{ t('portal.leads.fields.state') }}</span>
            <div class="flex flex-wrap gap-4">
              @for (state of states; track state) {
                <sa-selection type="radio" name="leadState" [radio]="state" [(ngModel)]="leadState" [show_error]="false">
                  {{ t('portal.leads.states.' + state) }}
                </sa-selection>
              }
            </div>
          </div>
          <sa-control type="textarea" [rows]="3" name="followUp" [(ngModel)]="followUp" [label]="t('portal.leads.fields.followUp')"></sa-control>
        </div>
        <div modalFooter class="flex justify-end gap-2">
          <sa-btn (clicked)="dialogRef.close(false)">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" [loading]="saving()" (clicked)="save()" data-lead-save>{{ t('common.save') }}</sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class LeadFollowModal {
  protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
  protected readonly lead = inject<LeadFollowData>(DIALOG_DATA).lead;
  private readonly api = inject(SiteLeadsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly states = LEAD_STATES;
  protected leadState: LeadState = this.lead.leadState;
  protected followUp = this.lead.followUp ?? '';
  protected readonly saving = signal(false);

  protected digits(phone: string): string {
    return phone.replace(/\D/g, '');
  }

  protected save(): void {
    this.saving.set(true);
    this.api
      .follow(this.lead._id, { leadState: this.leadState, followUp: this.followUp.trim() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.dialogRef.close(true),
        error: () => this.saving.set(false),
      });
  }
}
