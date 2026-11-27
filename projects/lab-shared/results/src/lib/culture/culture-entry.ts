import { ChangeDetectionStrategy, Component, computed, inject, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Btn, Option, SaControl, Select, StatusChanger, Statuses, TooltipDirective } from '@space/ui';

import {
  AntibioticDraft,
  CULTURE_GROWTHS,
  CultureDraft,
  IsolateDraft,
  MAX_ISOLATES,
  MicrobiologyLists,
  Susceptibility,
  blankIsolate,
  cultureProblem,
  panelLines,
} from './culture.models';

/** The organism picker's "a name not in the list" choice. */
const OTHER = '__other__';

/**
 * A culture's result, on the entry form: what grew, and for each organism (up
 * to three) its sensitivities.
 *
 * Built for the bench: picking an organism fills its usual panel of
 * antibiotics, and each is then one press — S, I or R. A drug left unanswered
 * was not tested and is not sent, so a panel larger than what was plated
 * costs nothing. Names come from the laboratory's lists (`/microbiology`),
 * and an organism the list does not have can be typed.
 *
 * Edits a `CultureDraft` both ways (`[(draft)]`); `culturePayload()` turns it
 * into what the server takes.
 */
@Component({
  selector: 'lab-culture-entry',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, StatusChanger, Select, Option, SaControl, Btn, TooltipDirective],
  template: `
    <section *transloco="let t" class="mt-5 grid gap-4 border-t border-edge pt-4" data-culture>
      <div>
        <span class="block text-sm font-medium text-ink">{{ t('lis.culture.title') }}</span>
        <p class="text-xs text-ink-secondary">{{ t('lis.culture.hint') }}</p>
      </div>

      <status-changer [statuses]="growths()" [ngModel]="draft().growth" (ngModelChange)="setGrowth($event)"
        [ngModelOptions]="{ standalone: true }" [label]="t('lis.culture.growthLabel')" [required]="true"
        data-culture-growth></status-changer>

      @if (draft().growth === 'growth') {
        @for (isolate of draft().isolates; track $index; let i = $index) {
          <div class="grid gap-3 rounded-xl border border-edge p-3" data-culture-isolate>
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-medium text-ink">{{ t('lis.culture.organismN', { n: i + 1 }) }}</span>
              <sa-btn size="sm" icon="delete" color="error" [saTooltip]="t('lis.culture.removeOrganism')"
                (clicked)="removeIsolate(i)" data-culture-remove-isolate></sa-btn>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <sa-select [ngModel]="isolate.custom ? OTHER : isolate.code" (ngModelChange)="pickOrganism(i, $event)"
                [ngModelOptions]="{ standalone: true }" [show_search]="true" [required]="true"
                [label]="t('lis.culture.organism')" data-culture-organism>
                @for (organism of lists()?.organisms ?? []; track organism.code) {
                  <sa-option [value]="organism.code" [label]="organism.name"></sa-option>
                }
                <sa-option [value]="OTHER" [label]="t('lis.culture.otherOrganism')"></sa-option>
              </sa-select>
              @if (isolate.custom) {
                <sa-control [ngModel]="isolate.name" (ngModelChange)="patchIsolate(i, { name: $event ?? '' })"
                  [ngModelOptions]="{ standalone: true }" [required]="true" autocomplete="off"
                  [label]="t('lis.culture.organismName')" data-culture-organism-name></sa-control>
              }

              <div>
                <sa-control [ngModel]="isolate.count" (ngModelChange)="patchIsolate(i, { count: $event ?? '' })"
                  [ngModelOptions]="{ standalone: true }" autocomplete="off"
                  [label]="t('lis.culture.count')" data-culture-count></sa-control>
                <div class="mt-1 flex flex-wrap gap-1">
                  @for (count of COUNTS; track count) {
                    <button type="button" class="rounded-md border border-edge px-1.5 py-0.5 text-xs text-ink-secondary hover:bg-panel-hover"
                      (click)="patchIsolate(i, { count })" dir="ltr">{{ count }}</button>
                  }
                </div>
              </div>

              <sa-select [ngModel]="isolate.panel" (ngModelChange)="applyPanel(i, $event)"
                [ngModelOptions]="{ standalone: true }" [label]="t('lis.culture.panel')"
                [tooltip]="t('lis.culture.panelHint')" data-culture-panel>
                @for (panel of lists()?.panels ?? []; track panel.code) {
                  <sa-option [value]="panel.code" [label]="panel.name"></sa-option>
                }
              </sa-select>
            </div>

            <!-- One line per antibiotic: S, I or R; no answer means not tested, and is not sent. -->
            @if (isolate.antibiotics.length) {
              <div class="grid gap-1" dir="ltr" data-culture-antibiotics>
                @for (line of isolate.antibiotics; track line.name; let j = $index) {
                  <div class="grid grid-cols-[minmax(0,1fr)_auto_4.5rem_auto] items-center gap-2 rounded-lg px-1 py-0.5 hover:bg-panel-hover"
                    data-culture-antibiotic>
                    <span class="truncate text-sm text-ink" [title]="line.name">{{ line.name }}</span>
                    <span class="inline-flex overflow-hidden rounded-lg border border-edge">
                      @for (answer of ANSWERS; track answer) {
                        <button type="button" class="w-8 py-0.5 text-xs font-semibold duration-200 {{ toneOf(answer, line.result === answer) }}"
                          [attr.aria-pressed]="line.result === answer" [attr.data-answer]="answer"
                          [saTooltip]="t('lis.culture.answer.' + answer)"
                          (click)="setAnswer(i, j, line.result === answer ? '' : answer)">{{ answer }}</button>
                      }
                    </span>
                    <input class="w-full rounded-md border border-edge bg-panel px-1.5 py-0.5 text-xs text-ink"
                      [ngModel]="line.mic" (ngModelChange)="patchLine(i, j, { mic: $event ?? '' })"
                      [ngModelOptions]="{ standalone: true }" [placeholder]="t('lis.culture.mic')" data-culture-mic />
                    <button type="button" class="text-ink-secondary hover:text-error-500" [attr.aria-label]="t('common.delete')"
                      (click)="removeLine(i, j)" data-culture-remove-antibiotic>×</button>
                  </div>
                }
              </div>
            }
            <sa-select [ngModel]="adding()" (ngModelChange)="addLine(i, $event)" [ngModelOptions]="{ standalone: true }"
              [show_search]="true" [placeholder]="t('lis.culture.addAntibiotic')" data-culture-add-antibiotic>
              @for (drug of missing(isolate); track drug.code) {
                <sa-option [value]="drug.code" [label]="drug.name" [hint]="drug.family ?? ''"></sa-option>
              }
            </sa-select>
          </div>
        }
        @if (draft().isolates.length < MAX) {
          <sa-btn icon="plus" (clicked)="addIsolate()" data-culture-add-isolate>{{ t('lis.culture.addOrganism') }}</sa-btn>
        }
      }

      @if (problem(); as key) {
        <p class="text-xs text-ink-secondary" data-culture-problem>{{ t('lis.culture.problem.' + key) }}</p>
      }
    </section>
  `,
})
export class CultureEntry {
  private readonly transloco = inject(TranslocoService);

  /** The laboratory's organisms, antibiotics and panels; null while loading. */
  readonly lists = input<MicrobiologyLists | null>(null);
  readonly draft = model.required<CultureDraft>();

  protected readonly OTHER = OTHER;
  protected readonly MAX = MAX_ISOLATES;
  protected readonly ANSWERS: readonly Susceptibility[] = ['S', 'I', 'R'];
  /** The counts a urine culture is reported in, one press each. */
  protected readonly COUNTS = ['<10,000 CFU/mL', '10,000–100,000 CFU/mL', '>100,000 CFU/mL'];

  protected readonly growths = computed<Statuses[]>(() =>
    CULTURE_GROWTHS.map((id) => ({
      id,
      name: this.transloco.translate(`lis.culture.growth.${id}`),
      class: id === 'growth' ? 'warning' : id === 'contaminated' ? 'error' : 'success',
    })),
  );

  protected readonly problem = computed(() => cultureProblem(this.draft()));

  /**
   * The add-an-antibiotic picker's value: set to the pick, then cleared a tick
   * later, so the picker is empty again for the next one rather than showing
   * the drug it just added.
   */
  protected readonly adding = signal<string | null>(null);

  /** S green, I amber, R red — when chosen; plain otherwise. */
  protected toneOf(answer: Susceptibility, on: boolean): string {
    if (!on) return 'bg-panel text-ink-secondary hover:bg-panel-hover';
    return answer === 'S'
      ? 'bg-success-500 text-white'
      : answer === 'I'
        ? 'bg-warning-500 text-white'
        : 'bg-error-500 text-white';
  }

  /** The antibiotics of the list not already on this organism's lines. */
  protected missing(isolate: IsolateDraft) {
    const have = new Set(isolate.antibiotics.map((line) => line.name.toLowerCase()));
    return (this.lists()?.antibiotics ?? []).filter((drug) => !have.has(drug.name.toLowerCase()));
  }

  // ----- edits: each writes a new draft --------------------------------------

  protected setGrowth(growth: CultureDraft['growth']): void {
    const draft = this.draft();
    // A growth starts with one organism to name; anything else names none.
    const isolates = growth === 'growth' ? (draft.isolates.length ? draft.isolates : [blankIsolate()]) : draft.isolates;
    this.draft.set({ growth, isolates });
  }

  protected addIsolate(): void {
    const draft = this.draft();
    if (draft.isolates.length >= MAX_ISOLATES) return;
    this.draft.set({ ...draft, isolates: [...draft.isolates, blankIsolate()] });
  }

  protected removeIsolate(index: number): void {
    const draft = this.draft();
    this.draft.set({ ...draft, isolates: draft.isolates.filter((_, i) => i !== index) });
  }

  protected patchIsolate(index: number, patch: Partial<IsolateDraft>): void {
    const draft = this.draft();
    this.draft.set({
      ...draft,
      isolates: draft.isolates.map((isolate, i) => (i === index ? { ...isolate, ...patch } : isolate)),
    });
  }

  /** A listed organism names it and starts its usual panel; "other" lets it be typed. */
  protected pickOrganism(index: number, code: string | null): void {
    const isolate = this.draft().isolates[index];
    if (!isolate) return;
    if (code === OTHER) {
      this.patchIsolate(index, { custom: true, code: '', name: isolate.custom ? isolate.name : '' });
      return;
    }
    const organism = this.lists()?.organisms.find((entry) => entry.code === code);
    if (!organism) {
      this.patchIsolate(index, { custom: false, code: '', name: '' });
      return;
    }
    const panelCode = organism.panel ?? isolate.panel;
    const panel = this.lists()?.panels.find((entry) => entry.code === panelCode);
    this.patchIsolate(index, {
      custom: false,
      code: organism.code,
      name: organism.name,
      panel: panel?.code ?? '',
      antibiotics: panelLines(panel, this.lists()?.antibiotics ?? [], isolate.antibiotics),
    });
  }

  /** Another panel's lines, keeping every answer already given. */
  protected applyPanel(index: number, code: string | null): void {
    const isolate = this.draft().isolates[index];
    const panel = this.lists()?.panels.find((entry) => entry.code === code);
    if (!isolate || !panel) return;
    this.patchIsolate(index, {
      panel: panel.code,
      antibiotics: panelLines(panel, this.lists()?.antibiotics ?? [], isolate.antibiotics),
    });
  }

  protected patchLine(index: number, line: number, patch: Partial<AntibioticDraft>): void {
    const isolate = this.draft().isolates[index];
    if (!isolate) return;
    this.patchIsolate(index, {
      antibiotics: isolate.antibiotics.map((entry, j) => (j === line ? { ...entry, ...patch } : entry)),
    });
  }

  protected setAnswer(index: number, line: number, result: Susceptibility | ''): void {
    this.patchLine(index, line, { result });
  }

  protected removeLine(index: number, line: number): void {
    const isolate = this.draft().isolates[index];
    if (!isolate) return;
    this.patchIsolate(index, { antibiotics: isolate.antibiotics.filter((_, j) => j !== line) });
  }

  protected addLine(index: number, code: string | null): void {
    const isolate = this.draft().isolates[index];
    const drug = this.lists()?.antibiotics.find((entry) => entry.code === code);
    if (!isolate || !drug || isolate.antibiotics.some((line) => line.name.toLowerCase() === drug.name.toLowerCase())) return;
    this.patchIsolate(index, {
      antibiotics: [...isolate.antibiotics, { code: drug.code, name: drug.name, result: '', mic: '' }],
    });
    this.adding.set(code);
    queueMicrotask(() => this.adding.set(null));
  }
}
