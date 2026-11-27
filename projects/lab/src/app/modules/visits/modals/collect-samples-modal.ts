import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Option, SaControl, Select, Selection, ToastService } from '@space/ui';

import { TubeChips } from '../../../shared/tube-chips/tube-chips';
import { SampleGroup, sampleGroups } from '../data-access/sample-groups';
import { VisitsApi } from '../data-access/visits.api';
import { VisitItem, VisitRow, awaitingRecollection, canCollect } from '../data-access/visits.models';
import { SampleLabelPrinter } from '../labels/sample-label-printer';
import { SampleLabelSettings } from '../labels/sample-label-settings';
import { SAMPLE_LABEL_SIZES, labelSizeName } from '../labels/sample-labels';

export interface CollectSamplesModalData {
  visit: VisitRow;
  items: VisitItem[];
}

/**
 * Collect a visit's samples — the tubes drawn for the whole visit at once (API
 * guide section 5.5, `POST /visits/:id/collect`).
 *
 * One row per CONTAINER, with the tests it is drawn for, all ticked: untick a
 * tube not drawn now (urine to follow) and its tests stay waiting for the next
 * collection. There is nothing to type — the barcode is the visit's code.
 *
 * Labels are optional and per computer: printed after the server has recorded
 * the collection, only where somebody turned printing on — a desk with a barcode
 * printer. A label for a draw that failed to save would be a tube nobody can find.
 */
@Component({
  selector: 'app-collect-samples-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, ModalShell, SaControl, Select, Option, Selection, Btn, Alert, TubeChips],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.visits.collectSamples.title')" [subtitle]="visit.code"
        size="md" variant="top" [busy]="saving()">
        @if (serverError(); as message) {
          <sa-alert color="error" class="mb-4 block">{{ message }}</sa-alert>
        }

        <p class="mb-3 text-xs text-ink-secondary">{{ t('lis.visits.collectSamples.hint') }}</p>

        <ul class="grid gap-2" data-collect-groups>
          @for (group of groups; track group.key) {
            <li class="rounded-lg border border-edge px-3 py-2" data-collect-group>
              <sa-selection type="checkbox" [ngModel]="chosen().has(group.key)"
                (ngModelChange)="toggle(group.key, $event)" [ngModelOptions]="{ standalone: true }">
                <app-tube-chips class="font-medium" [codes]="group.tube ? [group.tube] : []"
                  [fallback]="t('lis.sampleType.' + group.sampleType)"></app-tube-chips>
              </sa-selection>
              <p class="mt-1 ps-7 text-xs text-ink-secondary">
                @for (item of group.items; track item._id; let last = $last) {
                  <span class="font-mono">{{ item.test.code }}</span>
                  {{ item.test.name }}
                  <!-- Drawn again: its first sample was turned away. -->
                  @if (recollection(item); as rejection) {
                    <span class="font-medium text-error-600 dark:text-error-400" data-collect-recollect>
                      ({{ t('lis.visits.rejectSamples.redraw', { reason: t('lis.visits.rejectSamples.reasons.' + rejection.reason) }) }})
                    </span>
                  }@if (!last) {<span> · </span>}
                }
              </p>
            </li>
          } @empty {
            <li class="py-6 text-center text-sm text-ink-secondary">{{ t('lis.visits.collectSamples.nothing') }}</li>
          }
        </ul>

        <sa-control type="textarea" [rows]="2" class="mt-4 block" [label]="t('lis.visits.fields.notes')"
          [ngModel]="notes()" (ngModelChange)="notes.set($event ?? '')" [ngModelOptions]="{ standalone: true }"></sa-control>

        <!-- Optional, and remembered on this computer: only a desk with a barcode printer turns it on. -->
        <div class="mt-4 grid gap-3 rounded-lg border border-edge p-3 sm:grid-cols-2" data-label-options>
          <sa-selection type="switch" class="sm:col-span-2" [ngModel]="settings.preferences().print"
            (ngModelChange)="settings.update({ print: !!$event })" [ngModelOptions]="{ standalone: true }">
            {{ t('lis.visits.labels.printOnCollect') }}
          </sa-selection>
          @if (settings.preferences().print) {
            <sa-select [label]="t('lis.visits.labels.size')" [can_clear]="false"
              [ngModel]="settings.preferences().size" (ngModelChange)="settings.update({ size: $event })"
              [ngModelOptions]="{ standalone: true }">
              @for (size of sizes; track size) {
                <sa-option [value]="size" [label]="sizeName(size)"></sa-option>
              }
            </sa-select>
          }
          <p class="text-xs text-ink-secondary sm:col-span-2">{{ t('lis.visits.labels.deviceHint') }}</p>
        </div>

        <div modalFooter class="flex gap-2">
          <sa-btn (clicked)="close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" color="success" icon="qr-code" [loading]="saving()"
            [disabled]="!chosenCount()" (clicked)="submit()" data-collect-submit>
            {{ t('lis.visits.collectSamples.submit', { count: chosenCount() }) }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class CollectSamplesModal {
  private readonly api = inject(VisitsApi);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly labels = inject(SampleLabelPrinter);
  protected readonly settings = inject(SampleLabelSettings);

  private readonly data = inject<CollectSamplesModalData>(DIALOG_DATA);
  protected readonly visit = this.data.visit;
  /** The containers still to be drawn — only tests waiting for their sample. */
  protected readonly groups: SampleGroup[] = sampleGroups(this.data.items.filter(canCollect));
  protected readonly sizes = SAMPLE_LABEL_SIZES;
  protected readonly sizeName = labelSizeName;
  protected readonly recollection = awaitingRecollection;

  protected readonly chosen = signal<ReadonlySet<string>>(new Set(this.groups.map((group) => group.key)));
  protected readonly notes = signal('');
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);

  private readonly chosenGroups = computed(() =>
    this.groups.filter((group) => this.chosen().has(group.key)),
  );
  /** How many tests the button collects. */
  protected readonly chosenCount = computed(() =>
    this.chosenGroups().reduce((sum, group) => sum + group.items.length, 0),
  );

  protected toggle(key: string, on: boolean): void {
    const next = new Set(this.chosen());
    if (on) next.add(key);
    else next.delete(key);
    this.chosen.set(next);
  }

  protected submit(): void {
    const groups = this.chosenGroups();
    if (!groups.length || this.saving()) return;

    this.saving.set(true);
    this.serverError.set(null);
    const notes = this.notes().trim();

    this.api
      .collectVisit(this.visit._id, {
        items: groups.flatMap((group) => group.items.map((item) => item._id)),
        ...(notes ? { notes } : {}),
      })
      .subscribe({
        next: () => {
          if (this.settings.preferences().print) this.labels.print(this.visit, groups);
          this.toaster.show({
            message: this.transloco.translate('lis.visits.collectSamples.done'),
            icon: 'circle-check',
            type: 'success',
          });
          this.dialogRef.close(true);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.serverError.set(
            error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
          );
        },
      });
  }

  protected close(): void {
    this.dialogRef.close(false);
  }
}
