import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { Btn, Icon } from '@space/ui';
import { map } from 'rxjs';

import { ExerciseCatalog } from '../../core/exercises/exercise-catalog';
import { instructionLanguages, instructionSteps, titleCase } from '../../core/exercises/exercise-filter';
import { ExerciseTermPipe } from '../../core/exercises/exercise-term.pipe';
import { localDateKey } from '../../core/dates';
import { Exercise } from '../../core/models';
import { ExerciseLogStore } from '../../core/stores/exercise-log.store';
import { Toaster } from '../../shared/toaster';

/** The dataset's instruction languages, in their own names — a picker, not prose. */
const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  es: 'Español',
  it: 'Italiano',
  tr: 'Türkçe',
  ru: 'Русский',
};

/**
 * One exercise: the animation, what it works, and how to do it.
 *
 * The id comes from `paramMap`, not an input — the router here has no
 * component input binding, and a snapshot would keep the first exercise if
 * the page were ever reused for another.
 *
 * Instructions follow the interface language where the dataset has it and
 * fall back to English (it has no Arabic); the picker offers the other four
 * languages it does have, untranslated by us.
 */
@Component({
  selector: 'app-exercise-detail-page',
  imports: [TranslocoDirective, RouterLink, Btn, Icon, ExerciseTermPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4">
        <a routerLink="/exercises" class="flex w-fit items-center gap-1 text-sm text-ink-secondary hover:text-ink">
          <sa-icon icon="arrow-left" [size]="16"></sa-icon>
          {{ t('fit.exercises.back') }}
        </a>

        @if (exercise(); as e) {
          <section class="overflow-hidden rounded-2xl border border-edge bg-panel">
            <!-- The GIF is the demonstration; the still is only its stand-in while it loads. -->
            <img
              class="mx-auto aspect-square w-full max-w-xs bg-white object-contain"
              [src]="showStill() ? catalog.imageUrl(e) : catalog.gifUrl(e)"
              [alt]="t('fit.exercises.animationOf', { name: title(e.name) })"
              width="180"
              height="180"
              (error)="showStill.set(true)"
            />
            <div class="grid gap-3 border-t border-edge p-4">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <h1 class="text-xl font-bold text-ink" dir="ltr">{{ title(e.name) }}</h1>
                <sa-btn variant="semi-primary" color="success" icon="plus" (clicked)="addToToday(e)">{{ t('fit.log.addToToday') }}</sa-btn>
              </div>
              <dl class="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt class="text-xs text-ink-secondary">{{ t('fit.exercises.target') }}</dt>
                  <dd class="font-medium text-ink">{{ e.target | exerciseTerm }}</dd>
                </div>
                <div>
                  <dt class="text-xs text-ink-secondary">{{ t('fit.exercises.equipment') }}</dt>
                  <dd class="font-medium text-ink">{{ e.equipment | exerciseTerm }}</dd>
                </div>
                <div>
                  <dt class="text-xs text-ink-secondary">{{ t('fit.exercises.bodyPart') }}</dt>
                  <dd class="font-medium text-ink">{{ e.body_part | exerciseTerm }}</dd>
                </div>
                <div>
                  <dt class="text-xs text-ink-secondary">{{ t('fit.exercises.muscleGroup') }}</dt>
                  <dd class="font-medium text-ink">{{ e.muscle_group | exerciseTerm }}</dd>
                </div>
              </dl>
              @if (e.secondary_muscles.length) {
                <div>
                  <p class="mb-1.5 text-xs text-ink-secondary">{{ t('fit.exercises.secondaryMuscles') }}</p>
                  <div class="flex flex-wrap gap-1.5">
                    @for (muscle of e.secondary_muscles; track muscle) {
                      <span class="rounded-full bg-panel-secondary px-2.5 py-1 text-xs text-ink">{{ muscle | exerciseTerm }}</span>
                    }
                  </div>
                </div>
              }
            </div>
          </section>

          <section class="grid gap-3 rounded-2xl border border-edge bg-panel p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold text-ink">{{ t('fit.exercises.instructions') }}</h2>
              @if (languages().length > 1) {
                <div class="flex flex-wrap gap-1" role="radiogroup" [attr.aria-label]="t('fit.exercises.instructionsLanguage')">
                  @for (code of languages(); track code) {
                    <button
                      type="button"
                      role="radio"
                      [attr.aria-checked]="stepsLang() === code"
                      class="rounded-lg px-2 py-1 text-xs font-medium"
                      [class]="stepsLang() === code ? 'bg-brand text-white' : 'bg-panel-secondary text-ink-secondary'"
                      (click)="chosenLang.set(code)"
                    >
                      {{ languageName(code) }}
                    </button>
                  }
                </div>
              }
            </div>
            @if (lang.lang() === 'ar' && !chosenLang()) {
              <p class="text-xs text-ink-secondary">{{ t('fit.exercises.noArabic') }}</p>
            }
            <ol class="grid list-decimal gap-2 ps-5 text-sm leading-relaxed text-ink" [attr.dir]="stepsLang() === 'ar' ? 'rtl' : 'ltr'">
              @for (step of steps(); track $index) {
                <li>{{ step }}</li>
              }
            </ol>
          </section>
        } @else if (catalog.status() === 'error') {
          <div class="grid justify-items-center gap-3 rounded-2xl border border-dashed border-edge p-8 text-center">
            <p class="font-medium text-ink">{{ t('fit.exercises.loadFailed') }}</p>
            <sa-btn icon="history" (clicked)="catalog.load()">{{ t('common.retry') }}</sa-btn>
          </div>
        } @else if (catalog.status() === 'ready') {
          <div class="grid justify-items-center gap-3 rounded-2xl border border-dashed border-edge p-8 text-center">
            <p class="font-medium text-ink">{{ t('fit.exercises.notFound') }}</p>
            <sa-btn routerLink="/exercises">{{ t('fit.exercises.back') }}</sa-btn>
          </div>
        } @else {
          <div class="aspect-square w-full max-w-xs animate-pulse justify-self-center rounded-2xl bg-panel" aria-busy="true"></div>
        }
      </div>
    </ng-container>
  `,
})
export class ExerciseDetailPage {
  protected readonly catalog = inject(ExerciseCatalog);
  protected readonly lang = inject(LangService);
  private readonly logs = inject(ExerciseLogStore);
  private readonly toaster = inject(Toaster);
  private readonly id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('id') ?? '')), {
    initialValue: '',
  });

  protected readonly title = titleCase;
  protected readonly showStill = signal(false);
  protected readonly chosenLang = signal<string | null>(null);

  protected readonly exercise = computed(() => this.catalog.getById(this.id()));
  protected readonly languages = computed(() => {
    const e = this.exercise();
    return e ? instructionLanguages(e) : [];
  });

  /** The picked language, else the interface's where the dataset has it, else English. */
  protected readonly stepsLang = computed(() => {
    const chosen = this.chosenLang();
    if (chosen) return chosen;
    return this.languages().includes(this.lang.lang()) ? this.lang.lang() : 'en';
  });

  protected readonly steps = computed(() => {
    const e = this.exercise();
    return e ? instructionSteps(e, this.stepsLang()) : [];
  });

  constructor() {
    void this.catalog.load();
  }

  /** Straight into today's exercises, sets pre-filled from last time. */
  protected addToToday(exercise: Exercise): void {
    this.logs.add(localDateKey(), exercise);
    this.toaster.success('fit.log.added');
  }

  protected languageName(code: string): string {
    return LANGUAGE_NAMES[code] ?? code.toUpperCase();
  }
}
