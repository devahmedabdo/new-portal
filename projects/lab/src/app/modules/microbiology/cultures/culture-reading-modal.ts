import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Combobox, SaControl, StatusChanger, Statuses, ToastService } from '@space/ui';

import { MicrobiologyApi } from '../data-access/microbiology.api';
import { CultureLogEntry, CultureRow, CultureStage, cultureClock } from '../data-access/microbiology.models';

export interface CultureReadingModalData {
  culture: CultureRow;
}

/** The counts a culture is read in, one press each — any other can be typed. */
const COUNTS = ['<10,000 CFU/mL', '10,000–100,000 CFU/mL', '>100,000 CFU/mL'];

/**
 * A culture's day on the bench: what was seen so far, and today's reading.
 *
 * The readings so far read top to bottom as a timeline — day, time, who, what —
 * and today's is one press (plated · nothing yet · growth · sensitivity set ·
 * a remark), with a colony count for a growth and a note for anything else.
 * The first reading puts the culture in progress; entering its result is the
 * ordinary result form, which starts from the growth and count noted here.
 */
@Component({
  selector: 'app-culture-reading-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, ModalShell, SaControl, Combobox, StatusChanger, Btn, Alert, DatePipe, LocalizedPipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.cultures.reading.title')"
        [subtitle]="(culture().test.name | localized) + ' · ' + (culture().visit.patient?.name ?? '') + ' · ' + culture().visit.code"
        size="md" variant="top" [busy]="saving()">
        @if (serverError(); as message) {
          <sa-alert color="error" class="mb-4 block">{{ message }}</sa-alert>
        }

        <p class="mb-3 text-sm text-ink-secondary" data-reading-clock>
          @if (clock().start) {
            {{ t('lis.cultures.dayOf', { day: clock().day, days: clock().days }) }}
            · {{ t('lis.cultures.due') }}: {{ clock().due | date: 'EEE d MMM, HH:mm' }}
          } @else {
            {{ t('lis.cultures.notStarted') }}
          }
        </p>

        <!-- The days so far: oldest at the top, as a bench reads its own log. -->
        @if (culture().cultureLog.length) {
          <ol class="relative mb-5 grid gap-3 border-s-2 border-edge ps-4" data-reading-timeline>
            @for (entry of culture().cultureLog; track $index) {
              <li class="relative" data-reading-entry>
                <span class="absolute -start-[1.4rem] top-1 size-3 rounded-full border-2 border-panel {{ dotOf(entry.stage) }}"></span>
                <p class="text-sm text-ink">
                  <span class="font-medium">{{ t('lis.cultures.stage.' + entry.stage) }}</span>
                  @if (entry.count) { <span class="text-ink-secondary" dir="ltr">· {{ entry.count }}</span> }
                </p>
                @if (entry.note) {
                  <p class="text-sm text-ink-secondary">{{ entry.note }}</p>
                }
                <p class="text-xs text-ink-muted">
                  {{ t('lis.cultures.dayN', { day: dayOf(entry) }) }} · {{ entry.at | date: 'd MMM, HH:mm' }}
                  @if (byOf(entry); as by) { · {{ by }} }
                </p>
              </li>
            }
          </ol>
        }

        <status-changer [statuses]="stages()" [ngModel]="stage()" (ngModelChange)="stage.set($event)"
          [ngModelOptions]="{ standalone: true }" [label]="t('lis.cultures.reading.today')" [required]="true"
          data-reading-stage></status-changer>

        @if (stage() === 'growth' || stage() === 'sensitivity_set') {
          <sa-combobox class="mt-4 block" [options]="COUNTS" [ngModel]="count()" (ngModelChange)="count.set($event ?? '')"
            [ngModelOptions]="{ standalone: true }" [label]="t('lis.culture.count')" data-reading-count></sa-combobox>
        }

        <sa-control type="textarea" [rows]="2" class="mt-4 block" [label]="t('lis.cultures.reading.note')"
          [hint]="t('lis.cultures.reading.noteHint')" [ngModel]="note()" (ngModelChange)="note.set($event ?? '')"
          [ngModelOptions]="{ standalone: true }" data-reading-note></sa-control>

        <div modalFooter class="flex gap-2">
          <sa-btn (clicked)="close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" color="success" icon="check-mark" [loading]="saving()" [disabled]="!canSave()"
            (clicked)="save()" data-reading-save>
            {{ t('lis.cultures.reading.save') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class CultureReadingModal {
  private readonly api = inject(MicrobiologyApi);
  private readonly dialogRef = inject(DialogRef<CultureRow | null>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly lang = inject(LangService);

  protected readonly COUNTS = COUNTS;
  protected readonly culture = signal(inject<CultureReadingModalData>(DIALOG_DATA).culture);
  protected readonly clock = computed(() => cultureClock(this.culture()));

  /** Plated first, before anything has been read; nothing yet after that. */
  protected readonly stage = signal<CultureStage | ''>(this.culture().cultureLog.length ? '' : 'plated');
  protected readonly count = signal('');
  protected readonly note = signal('');
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly stages = computed<Statuses[]>(() =>
    (['plated', 'no_growth_yet', 'growth', 'sensitivity_set', 'note'] as const).map((id) => ({
      id,
      name: this.transloco.translate(`lis.cultures.stage.${id}`),
      class: id === 'growth' ? 'warning' : id === 'no_growth_yet' ? 'success' : 'primary',
    })),
  );

  /** A remark says something; every other stage is a reading on its own. */
  protected readonly canSave = computed(
    () => !this.saving() && !!this.stage() && (this.stage() !== 'note' || !!this.note().trim()),
  );

  /** The dot on the timeline: growth amber, nothing yet green, the rest the brand. */
  protected dotOf(stage: CultureStage): string {
    return stage === 'growth'
      ? 'bg-warning-500'
      : stage === 'no_growth_yet'
        ? 'bg-success-500'
        : stage === 'sensitivity_set'
          ? 'bg-error-500'
          : 'bg-primary-500';
  }

  /** Which of the culture's days a reading was made on. */
  protected dayOf(entry: CultureLogEntry): number {
    const start = this.clock().start;
    if (!start) return 0;
    return Math.max(0, Math.floor((new Date(entry.at).getTime() - start.getTime()) / 86_400_000));
  }

  protected byOf(entry: CultureLogEntry): string {
    const by = entry.by;
    if (!by || typeof by === 'string') return '';
    return (by.name ? localize(by.name as never, this.lang.lang() as 'ar' | 'en') : '') || by.username || '';
  }

  protected save(): void {
    const stage = this.stage();
    if (!this.canSave() || !stage) return;
    this.saving.set(true);
    this.serverError.set(null);
    const note = this.note().trim();
    const count = this.count().trim();
    this.api
      .addReading(this.culture()._id, {
        stage,
        ...(note ? { note } : {}),
        ...(count && (stage === 'growth' || stage === 'sensitivity_set') ? { count } : {}),
      })
      .subscribe({
        next: (row) => {
          this.toaster.show({ message: this.transloco.translate('lis.cultures.reading.saved'), icon: 'circle-check', type: 'success' });
          this.dialogRef.close(row);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.serverError.set(error instanceof ApiError ? error.message : this.transloco.translate('common.error'));
        },
      });
  }

  protected close(): void {
    this.dialogRef.close(null);
  }
}
