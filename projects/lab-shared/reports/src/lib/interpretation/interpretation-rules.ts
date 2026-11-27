import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import {
  FormArray,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Btn, Icon, Option, SaControl, Select, Selection, TooltipDirective } from '@space/ui';

/** What a condition can ask of a parameter's flag. */
export const INTERPRETATION_STATES = ['low', 'high', 'abnormal', 'normal', 'critical'] as const;
/** …or of its number. */
export const INTERPRETATION_OPS = ['<', '<=', '>', '>=', '==', '!='] as const;
export const INTERPRETATION_MATCHES = ['all', 'any', 'atLeast'] as const;

export type InterpretationState = (typeof INTERPRETATION_STATES)[number];
export type InterpretationOp = (typeof INTERPRETATION_OPS)[number];
export type InterpretationMatch = (typeof INTERPRETATION_MATCHES)[number];

export interface TestInterpretationCondition {
  code: string;
  state?: InterpretationState | null;
  op?: InterpretationOp | null;
  value?: number | null;
}

export interface TestInterpretationRule {
  title: string;
  text?: string;
  match: InterpretationMatch;
  atLeast?: number | null;
  conditions: TestInterpretationCondition[];
  order?: number;
  stop?: boolean;
  isActive?: boolean;
}

/** A parameter of the analysis, as the code picker offers it. */
export interface InterpretationCodeOption {
  code: string;
  name?: string;
}

/** One condition as a form row. `pick` is the state or the operator, in one list. */
export function interpretationConditionGroup(
  fb: NonNullableFormBuilder,
  condition: Partial<TestInterpretationCondition> = {},
): FormGroup {
  return fb.group({
    code: fb.control(condition.code ?? '', Validators.required),
    pick: fb.control<string>(condition.state ?? condition.op ?? 'low', Validators.required),
    value: fb.control<number | null>(condition.value ?? null),
  });
}

export function interpretationRuleGroup(
  fb: NonNullableFormBuilder,
  rule: Partial<TestInterpretationRule> = {},
): FormGroup {
  return fb.group({
    title: fb.control(rule.title ?? '', Validators.required),
    text: fb.control(rule.text ?? ''),
    match: fb.control<InterpretationMatch>(rule.match ?? 'all'),
    atLeast: fb.control<number | null>(rule.atLeast ?? 2),
    stop: fb.control(rule.stop ?? false),
    isActive: fb.control(rule.isActive !== false),
    conditions: fb.array(
      (rule.conditions?.length ? rule.conditions : [{ code: '' }]).map((condition) =>
        interpretationConditionGroup(fb, condition),
      ),
    ),
  });
}

export function interpretationRulesArray(
  fb: NonNullableFormBuilder,
  rules: TestInterpretationRule[] = [],
): FormArray<FormGroup> {
  const ordered = [...rules].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return fb.array(ordered.map((rule) => interpretationRuleGroup(fb, rule)));
}

/**
 * The rules as the API takes them: `order` from the position on screen, and the
 * one picker split back into the state or the operator it stands for.
 */
export function interpretationRulesPayload(rules: FormArray<FormGroup>): TestInterpretationRule[] {
  return rules.controls.map((rule, index) => {
    const value = rule.getRawValue() as {
      title: string;
      text: string;
      match: InterpretationMatch;
      atLeast: number | null;
      stop: boolean;
      isActive: boolean;
      conditions: { code: string; pick: string; value: number | null }[];
    };
    return {
      title: value.title.trim(),
      text: value.text?.trim() ?? '',
      match: value.match,
      ...(value.match === 'atLeast' ? { atLeast: Number(value.atLeast) || 2 } : {}),
      order: index,
      stop: value.stop,
      isActive: value.isActive,
      conditions: value.conditions
        .filter((condition) => condition.code)
        .map((condition) =>
          (INTERPRETATION_OPS as readonly string[]).includes(condition.pick)
            ? { code: condition.code, op: condition.pick as InterpretationOp, value: Number(condition.value) }
            : { code: condition.code, state: condition.pick as InterpretationState },
        ),
    };
  });
}

/**
 * The rules that decide what an ANALYSIS says of its own numbers — "Microcytic
 * hypochromic pattern" over a blood count — as an editor.
 *
 * A condition asks about one of the analysis's parameters: the STATE its flag
 * came back in, which follows the reference intervals the laboratory set for
 * this patient's age and sex, or a plain comparison with a number for an
 * analyte that has no interval. State is the one to reach for; the number is
 * there for the cases it cannot cover.
 *
 * The rules are evaluated when a result is VERIFIED and the sentences stored on
 * it, so editing one here changes what future reports say, never what an
 * already-issued report said.
 */
@Component({
  selector: 'lab-interpretation-rules',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    SaControl,
    Select,
    Option,
    Selection,
    Btn,
    Icon,
    TooltipDirective,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
  ],
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-3" data-interpretation-rules>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-medium text-ink">{{ t('reportDesign.interpretations.title') }}</span>
          <sa-btn class="ms-auto" icon="plus" variant="edge" (clicked)="addRule()" data-add-rule>
            {{ t('reportDesign.interpretations.add') }}
          </sa-btn>
        </div>
        <p class="text-xs text-ink-secondary">{{ t('reportDesign.interpretations.hint') }}</p>

        @if (!codes().length) {
          <p class="rounded-lg border border-dashed border-edge py-4 text-center text-xs text-ink-secondary">
            {{ t('reportDesign.interpretations.noParameters') }}
          </p>
        }

        <div cdkDropList class="grid gap-3" (cdkDropListDropped)="dropRule($event)">
          @for (rule of rules().controls; track rule; let r = $index) {
            <fieldset [formGroup]="rule" cdkDrag class="grid gap-3 rounded-lg border border-edge px-3 pb-3"
              data-interpretation-rule>
              <legend class="ms-1 flex items-center gap-1 px-1">
                <button type="button" cdkDragHandle
                  class="flex size-7 cursor-grab items-center justify-center rounded-md text-ink-secondary duration-200 hover:bg-panel-secondary active:cursor-grabbing"
                  [attr.aria-label]="t('reportDesign.interpretations.drag')"
                  [saTooltip]="t('reportDesign.interpretations.drag')"
                  (keydown.arrowup)="$event.preventDefault(); moveRule(r, -1)"
                  (keydown.arrowdown)="$event.preventDefault(); moveRule(r, 1)"
                  data-rule-handle>
                  <sa-icon icon="drag-drop-vertical" [size]="16"></sa-icon>
                </button>
                <span class="text-xs font-medium text-ink">{{ r + 1 }}</span>
                <sa-btn variant="" color="error" icon="delete" [saTooltip]="t('reportDesign.interpretations.remove')"
                  (clicked)="removeRule(r)" data-remove-rule></sa-btn>
              </legend>

              <sa-control formControlName="title" [required]="true"
                [label]="t('reportDesign.interpretations.fields.title')"></sa-control>
              <sa-control type="textarea" [rows]="3" formControlName="text"
                [label]="t('reportDesign.interpretations.fields.text')"
                [hint]="t('reportDesign.interpretations.fields.textHint')"></sa-control>

              <div class="grid gap-3 sm:grid-cols-2">
                <sa-select formControlName="match" [label]="t('reportDesign.interpretations.fields.match')">
                  @for (option of matches; track option) {
                    <sa-option [value]="option" [label]="t('reportDesign.interpretations.matches.' + option)"></sa-option>
                  }
                </sa-select>
                @if (rule.get('match')?.value === 'atLeast') {
                  <sa-control type="number" formControlName="atLeast" [min]="1" [show_spinner]="true"
                    [label]="t('reportDesign.interpretations.fields.atLeast')"></sa-control>
                }
              </div>

              <div class="grid gap-2" formArrayName="conditions">
                <span class="text-xs font-medium text-ink-secondary">
                  {{ t('reportDesign.interpretations.fields.conditions') }}
                </span>
                @for (condition of conditions(rule).controls; track condition; let c = $index) {
                  <div [formGroupName]="c" class="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                    data-interpretation-condition>
                    <sa-select formControlName="code" [label]="t('reportDesign.interpretations.fields.parameter')">
                      @for (option of codes(); track option.code) {
                        <sa-option [value]="option.code" [label]="option.name ? option.code + ' — ' + option.name : option.code"></sa-option>
                      }
                    </sa-select>

                    <div class="grid gap-2" [class.sm:grid-cols-2]="isNumeric(condition)">
                      <sa-select formControlName="pick" [label]="t('reportDesign.interpretations.fields.is')">
                        @for (option of states; track option) {
                          <sa-option [value]="option" [label]="t('reportDesign.interpretations.states.' + option)"></sa-option>
                        }
                        @for (option of ops; track option) {
                          <sa-option [value]="option" [label]="option"></sa-option>
                        }
                      </sa-select>
                      @if (isNumeric(condition)) {
                        <sa-control type="number" formControlName="value"
                          [label]="t('reportDesign.interpretations.fields.value')"></sa-control>
                      }
                    </div>

                    <sa-btn variant="" color="error" icon="delete" class="mt-6"
                      [saTooltip]="t('reportDesign.interpretations.removeCondition')"
                      [disabled]="conditions(rule).length === 1"
                      (clicked)="removeCondition(rule, c)" data-remove-condition></sa-btn>
                  </div>
                }
                <sa-btn icon="plus" variant="edge" class="justify-self-start" (clicked)="addCondition(rule)"
                  data-add-condition>
                  {{ t('reportDesign.interpretations.addCondition') }}
                </sa-btn>
              </div>

              <div class="flex flex-wrap gap-4">
                <sa-selection formControlName="stop" type="switch">
                  {{ t('reportDesign.interpretations.fields.stop') }}
                </sa-selection>
                <sa-selection formControlName="isActive" type="switch">
                  {{ t('reportDesign.interpretations.fields.isActive') }}
                </sa-selection>
              </div>
              <p class="text-xs text-ink-secondary">{{ t('reportDesign.interpretations.fields.stopHint') }}</p>
            </fieldset>
          } @empty {
            <p class="rounded-lg border border-dashed border-edge py-6 text-center text-sm text-ink-secondary">
              {{ t('reportDesign.interpretations.empty') }}
            </p>
          }
        </div>
      </div>
    </ng-container>
  `,
})
export class InterpretationRules {
  /** The rules, as `interpretationRulesArray()` built them. */
  readonly rules = input.required<FormArray<FormGroup>>();
  /** The analysis's parameters — a condition can only name one of these. */
  readonly codes = input<readonly InterpretationCodeOption[]>([]);

  protected readonly states = INTERPRETATION_STATES;
  protected readonly ops = INTERPRETATION_OPS;
  protected readonly matches = INTERPRETATION_MATCHES;

  private readonly fb = inject(NonNullableFormBuilder);
  /** Bumped by every form change: the view is OnPush and a control is a plain object. */
  private readonly version = signal(0);

  constructor() {
    // The array arrives as an input, so the subscription follows whichever one
    // is bound — and is taken in an effect, since a required input cannot be
    // read in a constructor.
    effect((onCleanup) => {
      const subscription = this.rules().valueChanges.subscribe(() =>
        this.version.update((value) => value + 1),
      );
      onCleanup(() => subscription.unsubscribe());
    });
  }

  protected conditions(rule: FormGroup): FormArray<FormGroup> {
    this.version();
    return rule.get('conditions') as FormArray<FormGroup>;
  }

  /** Whether this condition compares with a number, rather than asking for a state. */
  protected isNumeric(condition: FormGroup): boolean {
    this.version();
    return (INTERPRETATION_OPS as readonly string[]).includes(condition.get('pick')?.value);
  }

  protected addRule(): void {
    this.rules().push(interpretationRuleGroup(this.fb, { conditions: [{ code: this.codes()[0]?.code ?? '' }] }));
    this.touch();
  }

  protected removeRule(index: number): void {
    this.rules().removeAt(index);
    this.touch();
  }

  protected moveRule(index: number, delta: -1 | 1): void {
    const target = index + delta;
    const rules = this.rules();
    if (target < 0 || target >= rules.length) return;
    const rule = rules.at(index);
    rules.removeAt(index, { emitEvent: false });
    rules.insert(target, rule);
    this.touch();
  }

  protected dropRule(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    const rules = this.rules();
    const rule = rules.at(event.previousIndex);
    rules.removeAt(event.previousIndex, { emitEvent: false });
    rules.insert(event.currentIndex, rule);
    this.touch();
  }

  protected addCondition(rule: FormGroup): void {
    this.conditions(rule).push(
      interpretationConditionGroup(this.fb, { code: this.codes()[0]?.code ?? '' }),
    );
    this.touch();
  }

  protected removeCondition(rule: FormGroup, index: number): void {
    const conditions = this.conditions(rule);
    if (conditions.length === 1) return;
    conditions.removeAt(index);
    this.touch();
  }

  private touch(): void {
    this.rules().markAsDirty();
    this.version.update((value) => value + 1);
  }
}
