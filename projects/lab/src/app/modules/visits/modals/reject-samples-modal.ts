import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, SaControl, Selection, StatusChanger, Statuses, ToastService } from '@space/ui';

import { TubeChips } from '../../../shared/tube-chips/tube-chips';
import { SampleGroup, sampleGroups } from '../data-access/sample-groups';
import { VisitsApi } from '../data-access/visits.api';
import {
  SAMPLE_REJECTION_REASONS,
  SampleRejectionReason,
  VisitItem,
  VisitRow,
  canRejectSample,
} from '../data-access/visits.models';

export interface RejectSamplesModalData {
  visit: VisitRow;
  items: VisitItem[];
  /** The test it was opened from: its tube starts ticked. */
  item: VisitItem;
  /** The laboratory draws one tube per main section (`tubePerSection`). */
  bySection?: boolean;
}

/**
 * Turn a sample away — haemolysed, clotted, too little, the wrong tube — so it
 * is drawn again (`POST /visits/:id/reject-samples`).
 *
 * One row per TUBE, as samples are collected: a haemolysed tube spoils every
 * test drawn into it, so rejecting the tube rejects them all. The tube the
 * dialog was opened from starts ticked; another drawn tube can be added. The
 * reason is one press; `other` says what in the note.
 *
 * The tests go back to waiting for their sample, and the visit says why beside
 * each — so the front desk can tell the patient, and the next collection draws
 * exactly these.
 */
@Component({
  selector: 'app-reject-samples-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, ModalShell, SaControl, Selection, StatusChanger, Btn, Alert, TubeChips],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.visits.rejectSamples.title')" [subtitle]="visit.code"
        size="md" variant="top" [busy]="saving()">
        @if (serverError(); as message) {
          <sa-alert color="error" class="mb-4 block">{{ message }}</sa-alert>
        }

        <p class="mb-3 text-xs text-ink-secondary">{{ t('lis.visits.rejectSamples.hint') }}</p>

        <ul class="mb-4 grid gap-2" data-reject-groups>
          @for (group of groups; track group.key) {
            <li class="rounded-lg border border-edge px-3 py-2" data-reject-group>
              <sa-selection type="checkbox" [ngModel]="chosen().has(group.key)"
                (ngModelChange)="toggle(group.key, $event)" [ngModelOptions]="{ standalone: true }">
                <app-tube-chips class="font-medium" [codes]="group.tube ? [group.tube] : []"
                  [fallback]="t('lis.sampleType.' + group.sampleType)"></app-tube-chips>
              </sa-selection>
              <p class="mt-1 ps-7 text-xs text-ink-secondary">
                @for (item of group.items; track item._id; let last = $last) {
                  <span class="font-mono">{{ item.test.shortName || item.test.code }}</span>
                  {{ item.test.name }}@if (!last) {<span> · </span>}
                }
              </p>
            </li>
          }
        </ul>

        <status-changer [statuses]="reasons()" [ngModel]="reason()" (ngModelChange)="reason.set($event)"
          [ngModelOptions]="{ standalone: true }" [label]="t('lis.visits.rejectSamples.reason')"
          [required]="true" data-reject-reason></status-changer>

        <sa-control type="textarea" [rows]="2" class="mt-4 block"
          [label]="t(reason() === 'other' ? 'lis.visits.rejectSamples.noteRequired' : 'lis.visits.rejectSamples.note')"
          [required]="reason() === 'other'" [ngModel]="note()" (ngModelChange)="note.set($event ?? '')"
          [ngModelOptions]="{ standalone: true }" data-reject-note></sa-control>

        <div modalFooter class="flex gap-2">
          <sa-btn (clicked)="close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" color="error" icon="unavailable" [loading]="saving()"
            [disabled]="!canSubmit()" (clicked)="submit()" data-reject-submit>
            {{ t('lis.visits.rejectSamples.submit', { count: chosenCount() }) }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class RejectSamplesModal {
  private readonly api = inject(VisitsApi);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  private readonly data = inject<RejectSamplesModalData>(DIALOG_DATA);
  protected readonly visit = this.data.visit;
  /** The drawn tubes nothing has been read from — what can be turned away. */
  protected readonly groups: SampleGroup[] = sampleGroups(this.data.items.filter(canRejectSample), this.visit.code, {
    bySection: !!this.data.bySection,
  });

  protected readonly chosen = signal<ReadonlySet<string>>(
    new Set(this.groups.filter((group) => group.items.some((item) => item._id === this.data.item._id)).map((group) => group.key)),
  );
  protected readonly reason = signal<SampleRejectionReason | ''>('');
  protected readonly note = signal('');
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly reasons = computed<Statuses[]>(() =>
    SAMPLE_REJECTION_REASONS.map((id) => ({
      id,
      name: this.transloco.translate(`lis.visits.rejectSamples.reasons.${id}`),
      class: id === 'other' ? 'primary' : 'error',
    })),
  );

  private readonly chosenItems = computed(() =>
    this.groups.filter((group) => this.chosen().has(group.key)).flatMap((group) => group.items),
  );
  protected readonly chosenCount = computed(() => this.chosenItems().length);
  protected readonly canSubmit = computed(
    () =>
      !this.saving() &&
      this.chosenCount() > 0 &&
      !!this.reason() &&
      (this.reason() !== 'other' || !!this.note().trim()),
  );

  protected toggle(key: string, on: boolean): void {
    const next = new Set(this.chosen());
    if (on) next.add(key);
    else next.delete(key);
    this.chosen.set(next);
  }

  protected submit(): void {
    const reason = this.reason();
    if (!this.canSubmit() || !reason) return;

    this.saving.set(true);
    this.serverError.set(null);
    const note = this.note().trim();
    this.api
      .rejectSamples(this.visit._id, {
        items: this.chosenItems().map((item) => item._id),
        reason,
        ...(note ? { note } : {}),
      })
      .subscribe({
        next: () => {
          this.toaster.show({
            message: this.transloco.translate('lis.visits.rejectSamples.done'),
            icon: 'unavailable',
            type: 'warning',
          });
          this.dialogRef.close(true);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.serverError.set(error instanceof ApiError ? error.message : this.transloco.translate('common.error'));
        },
      });
  }

  protected close(): void {
    this.dialogRef.close(false);
  }
}
