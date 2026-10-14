import { ChangeDetectionStrategy, Component, computed, forwardRef, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ControlValueAccessor, FormControl, FormGroup, NG_VALUE_ACCESSOR, ReactiveFormsModule } from '@angular/forms';
import {
  CLINICAL_QUESTIONS,
  ClinicalAnswer,
  ClinicalQuestion,
  LocalizedLabel,
  MAX_CLINICAL_TEXT,
  cleanAnswers,
} from '@space/core-lab-catalogue';
import { LocalizedPipe } from '@space/core-translate';
import { Option, SaControl, Select, Selection } from '@space/ui';

/** One question as the card draws it — the union flattened, so the template needs no narrowing. */
interface Row {
  key: string;
  label: LocalizedLabel;
  /** A number asked for directly, rather than a yes/no. */
  numeric: boolean;
  min: number | null;
  max: number | null;
  followUp: {
    kind: 'number' | 'choice' | 'text';
    label: LocalizedLabel;
    min: number | null;
    max: number | null;
    options: readonly { value: string; label: LocalizedLabel }[];
  } | null;
}

type AnswerGroup = FormGroup<{
  value: FormControl<boolean | number | string | null>;
  detail: FormControl<number | string | null>;
}>;

/**
 * The clinical questions a visit's tests ask — a switch per yes/no question,
 * with its follow-up (the hours fasted, the drug) once it is switched on, and a
 * number field for a question that asks for one.
 *
 * A form control whose value is the visit's answers (`ClinicalAnswer[]`): the
 * ones written into it and the ones answered here. Which questions to show is
 * the parent's (`questionsAsked`), and so is what gets saved for them
 * (`answersFor`, which records an untouched switch as the "no" it shows).
 *
 * An answer to a question that stops being shown — its test taken off — is
 * kept here, so picking the test again shows it again; `answersFor` leaves it
 * out of the save while nothing asks it.
 */
@Component({
  selector: 'app-clinical-questions',
  templateUrl: './clinical-questions.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, LocalizedPipe, SaControl, Select, Option, Selection],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => ClinicalQuestions), multi: true }],
})
export class ClinicalQuestions implements ControlValueAccessor {
  /** What to ask, in the order to ask it. */
  readonly questions = input.required<readonly ClinicalQuestion[]>();

  protected readonly maxText = MAX_CLINICAL_TEXT;
  protected readonly rows = computed(() => this.questions().map(toRow));

  /** Every question has its group from the start: the list is fixed and short. */
  protected readonly form = new FormGroup<Record<string, AnswerGroup>>(
    Object.fromEntries(
      CLINICAL_QUESTIONS.map((question) => [
        question.key,
        new FormGroup({
          value: new FormControl<boolean | number | string | null>(question.kind === 'yesNo' ? false : null),
          detail: new FormControl<number | string | null>(null),
        }),
      ]),
    ),
  );

  /** The questions with an answer: written in, or touched here. */
  private readonly answered = new Set<string>();
  /** Bumped by every change, so the OnPush template sees a switch turned on. */
  private readonly changes = signal(0);
  private writing = false;
  private onChange: (answers: ClinicalAnswer[]) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  constructor() {
    for (const [key, group] of Object.entries(this.form.controls)) {
      group.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
        this.changes.update((n) => n + 1);
        if (this.writing) return;
        this.answered.add(key);
        this.onChange(this.value());
        this.onTouched();
      });
    }
  }

  /** Whether a yes/no question is switched on — when its follow-up is asked. */
  protected isYes(key: string): boolean {
    this.changes();
    return this.form.controls[key]?.controls.value.value === true;
  }

  writeValue(answers: readonly Partial<ClinicalAnswer>[] | null): void {
    const given = new Map(cleanAnswers(answers).map((answer) => [answer.key, answer]));
    this.writing = true;
    this.answered.clear();
    for (const question of CLINICAL_QUESTIONS) {
      const answer = given.get(question.key);
      if (answer) this.answered.add(question.key);
      this.form.controls[question.key].setValue({
        value: answer?.value ?? (question.kind === 'yesNo' ? false : null),
        detail: answer?.detail ?? null,
      });
    }
    this.writing = false;
    this.changes.update((n) => n + 1);
  }

  registerOnChange(fn: (answers: ClinicalAnswer[]) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    if (disabled) this.form.disable({ emitEvent: false });
    else this.form.enable({ emitEvent: false });
    this.changes.update((n) => n + 1);
  }

  private value(): ClinicalAnswer[] {
    const raw = this.form.getRawValue();
    return cleanAnswers(
      [...this.answered].map((key) => ({
        key: key as ClinicalAnswer['key'],
        value: raw[key].value as ClinicalAnswer['value'],
        detail: raw[key].detail ?? undefined,
      })),
    );
  }
}

function toRow(question: ClinicalQuestion): Row {
  if (question.kind === 'number') {
    return { key: question.key, label: question.label, numeric: true, min: question.min, max: question.max, followUp: null };
  }
  const followUp = question.followUp;
  return {
    key: question.key,
    label: question.label,
    numeric: false,
    min: null,
    max: null,
    followUp: followUp
      ? {
          kind: followUp.kind,
          label: followUp.label,
          min: followUp.kind === 'number' ? followUp.min : null,
          max: followUp.kind === 'number' ? followUp.max : null,
          options: followUp.kind === 'choice' ? followUp.options : [],
        }
      : null,
  };
}
