import { DialogRef, DIALOG_DATA } from '@angular/cdk/dialog';
import { formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Btn, Icon, SaControl } from '@space/ui';

import { titleCase } from '../../core/exercises/exercise-filter';
import '../../core/locale';
import { Weekday } from '../../core/models';
import { PlanStore } from '../../core/stores/plan.store';
import { weekOrder } from '../../core/training/plan';
import { SharedExercise, decodePlan, shareToken } from '../../core/training/plan-share';
import { describeSets } from '../../core/training/training';
import { Toaster } from '../../shared/toaster';

export interface PlanImportData {
  /** The token of a link that was opened — absent when the user came to paste one. */
  token?: string | null;
}

/** Any Sunday — only its weekday is used, to name the days. */
const A_SUNDAY = new Date(2026, 0, 4);

/**
 * Takes a plan someone shared: from the link they sent (opened, or pasted
 * here), shown day by day before anything changes — and then it REPLACES the
 * plan, because a week is a whole; half of someone else's week mixed into
 * half of yours is nobody's plan. What was already logged is not touched.
 */
@Component({
  selector: 'app-plan-import-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, ModalShell, SaControl, Btn, Icon],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('fit.import.title')" size="md">
        @if (shared(); as plan) {
          <div class="grid gap-3">
            @if (plan.length) {
              <p class="text-sm text-ink-secondary">{{ t('fit.import.summary', { days: days().length, exercises: plan.length }) }}</p>
              <ul class="grid gap-2">
                @for (day of days(); track day.weekday) {
                  <li class="rounded-xl border border-edge p-3">
                    <p class="text-sm font-bold text-ink">{{ day.name }}</p>
                    <!-- The name above its sets: side by side, a long set list leaves the name no room. -->
                    <ul class="mt-1 grid gap-1.5">
                      @for (exercise of day.exercises; track $index) {
                        <li class="text-xs">
                          <p class="truncate font-medium text-ink"><span dir="ltr">{{ title(exercise.name) }}</span></p>
                          <p class="tnum truncate text-ink-secondary"><span dir="ltr">{{ sets(exercise) }}</span></p>
                        </li>
                      }
                    </ul>
                  </li>
                }
              </ul>
              @if (current().length) {
                <p class="flex items-start gap-2 rounded-xl bg-warning-50 p-3 text-xs text-warning-800 dark:bg-warning-950 dark:text-warning-200">
                  <sa-icon class="shrink-0" icon="triangle-info" [size]="16"></sa-icon>
                  {{ t('fit.import.replaces', { count: current().length }) }}
                </p>
              }
            } @else {
              <p class="text-sm text-ink-secondary">{{ t('fit.import.empty') }}</p>
            }
          </div>
        } @else {
          <div class="grid gap-3">
            <p class="text-sm text-ink-secondary">{{ t('fit.import.hint') }}</p>
            <sa-control
              type="textarea"
              [rows]="3"
              [label]="t('fit.import.linkLabel')"
              [ngModel]="pasted()"
              (ngModelChange)="pasted.set($event ?? ''); invalid.set(false)"
              [ngModelOptions]="{ standalone: true }"
            ></sa-control>
            @if (invalid()) {
              <p class="text-sm text-error-600 dark:text-error-400">{{ t('fit.import.invalid') }}</p>
            }
          </div>
        }

        <ng-container modalFooter>
          <sa-btn (clicked)="dialogRef.close()">{{ t('common.cancel') }}</sa-btn>
          @if (shared(); as plan) {
            <sa-btn variant="primary" color="success" icon="circle-check" [disabled]="!plan.length" (clicked)="apply(plan)">
              {{ t('fit.import.apply') }}
            </sa-btn>
          } @else {
            <sa-btn variant="primary" color="success" icon="search" [loading]="reading()" [disabled]="!pasted().trim()" (clicked)="read(pasted())">
              {{ t('fit.import.read') }}
            </sa-btn>
          }
        </ng-container>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class PlanImportModal {
  private readonly data = inject<PlanImportData | null>(DIALOG_DATA, { optional: true });
  protected readonly dialogRef = inject(DialogRef);
  private readonly plan = inject(PlanStore);
  private readonly lang = inject(LangService);
  private readonly toaster = inject(Toaster);

  protected readonly title = titleCase;
  protected readonly pasted = signal('');
  protected readonly reading = signal(false);
  protected readonly invalid = signal(false);
  /** The plan read from the link; null until one has been. */
  protected readonly shared = signal<SharedExercise[] | null>(null);
  protected readonly current = this.plan.all;

  /** The shared plan by day, in the week's order for the language. */
  protected readonly days = computed(() => {
    const plan = this.shared() ?? [];
    const locale = this.lang.lang();
    return weekOrder(locale)
      .map((weekday) => ({ weekday, name: dayName(weekday, locale), exercises: plan.filter((e) => e.weekday === weekday) }))
      .filter((day) => day.exercises.length);
  });

  constructor() {
    if (this.data?.token) void this.read(this.data.token);
  }

  protected sets(exercise: SharedExercise): string {
    return describeSets(exercise.sets);
  }

  protected async read(text: string): Promise<void> {
    const token = shareToken(text);
    this.reading.set(true);
    const plan = token ? await decodePlan(token) : null;
    this.reading.set(false);
    // A damaged opened link drops to the paste box, saying so, rather than closing on nothing.
    this.invalid.set(!plan);
    this.shared.set(plan);
  }

  protected apply(plan: SharedExercise[]): void {
    const count = this.plan.replaceWith(plan);
    this.toaster.success('fit.import.done', { count });
    this.dialogRef.close(true);
  }
}

function dayName(weekday: Weekday, locale: string): string {
  return formatDate(new Date(A_SUNDAY.getFullYear(), A_SUNDAY.getMonth(), A_SUNDAY.getDate() + weekday), 'EEEE', locale);
}
