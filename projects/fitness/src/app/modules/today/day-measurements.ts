import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { ConfirmService } from '@space/ui-modal';
import { Btn, SaControl } from '@space/ui';

import { addDays, parseDateKey } from '../../core/dates';
import '../../core/locale';
import { Measurement, MeasurementField } from '../../core/models';
import { MEASUREMENT_FIELDS, MeasurementValues, MeasurementsStore } from '../../core/stores/measurements.store';
import { Sparkline } from '../../shared/sparkline';
import { Toaster } from '../../shared/toaster';
import { typedNumber } from '../../shared/typed-number';

const EMPTY: MeasurementValues = {
  weightKg: null,
  bodyFatPct: null,
  waistCm: null,
  chestCm: null,
  armCm: null,
  hipsCm: null,
  thighCm: null,
  note: '',
};

/**
 * Weight and body measurements for a day, and how they have moved.
 *
 * The form follows the day shown above it (`linkedSignal` resets it when the
 * date changes, and keeps what is typed until then). Saving a weight makes it
 * the one the daily targets are worked out from.
 */
@Component({
  selector: 'app-day-measurements',
  imports: [TranslocoDirective, FormsModule, DatePipe, DecimalPipe, Btn, SaControl, Sparkline],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="grid gap-4">
      <!-- WHERE THE WEIGHT STANDS -->
      @if (latest(); as current) {
        <section class="rounded-2xl border border-edge bg-panel p-4">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="text-xs text-ink-secondary">{{ t('fit.body.current') }}</p>
              <p class="tnum text-3xl font-bold text-ink">
                {{ current.weightKg | number: '1.0-1' }} <span class="text-sm font-normal text-ink-secondary">{{ t('fit.body.units.kg') }}</span>
              </p>
              <p class="text-xs text-ink-muted">{{ date(current.date) | date: 'd MMM' : undefined : lang.lang() }}</p>
            </div>
            <div class="grid gap-1 text-end text-xs">
              @if (change(); as c) {
                <p [class]="c.delta <= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-warning-700 dark:text-warning-300'">
                  <span class="tnum font-semibold" dir="ltr">{{ c.delta > 0 ? '+' : '' }}{{ c.delta | number: '1.0-1' }}</span>
                  {{ t('fit.body.units.kg') }} · {{ t('fit.body.sinceLast') }}
                </p>
              }
              @if (monthChange(); as c) {
                <p class="text-ink-secondary">
                  <span class="tnum font-semibold" dir="ltr">{{ c > 0 ? '+' : '' }}{{ c | number: '1.0-1' }}</span>
                  {{ t('fit.body.units.kg') }} · {{ t('fit.body.last30') }}
                </p>
              }
            </div>
          </div>
          @if (trend().length > 1) {
            <app-sparkline class="mt-3" [values]="trend()" [label]="t('fit.body.trend')"></app-sparkline>
          }
        </section>
      }

      <!-- THIS DAY -->
      <section class="grid gap-3 rounded-2xl border border-edge bg-panel p-4">
        <h2 class="text-base font-semibold text-ink">{{ t('fit.body.formTitle') }}</h2>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          @for (field of fields; track field.key) {
            <label class="grid gap-1 text-xs text-ink-secondary" [class.col-span-2]="field.key === 'weightKg'">
              {{ t('fit.body.fields.' + field.key) }} ({{ t('fit.body.units.' + field.unit) }})
              <input
                class="fit-input"
                type="number"
                inputmode="decimal"
                min="0"
                [value]="values()[field.key] ?? ''"
                (input)="typed(field.key, $any($event.target).value)"
                (change)="left(field.key, $any($event.target).value)"
              />
            </label>
          }
        </div>
        <sa-control
          [label]="t('fit.body.note')"
          [ngModel]="values().note"
          (ngModelChange)="setNote($event ?? '')"
          [ngModelOptions]="{ standalone: true }"
        ></sa-control>
        <div class="flex flex-wrap items-center gap-2">
          <sa-btn variant="primary" color="success" icon="circle-check" (clicked)="save()">{{ t('fit.body.save') }}</sa-btn>
          @if (saved(); as record) {
            <sa-btn icon="delete" variant="" color="error" (clicked)="remove(record)">{{ t('fit.body.remove') }}</sa-btn>
          }
        </div>
        <p class="text-xs text-ink-muted">{{ t('fit.body.weightHint') }}</p>
      </section>

      <!-- HISTORY -->
      <section class="grid gap-2">
        <h2 class="text-base font-semibold text-ink">{{ t('fit.body.history') }}</h2>
        @for (record of store.all(); track record.id) {
          <button
            type="button"
            class="flex items-center gap-3 rounded-2xl border bg-panel p-3 text-start hover:bg-panel-hover"
            [class]="record.date === day() ? 'border-brand' : 'border-edge'"
            (click)="pickDate.emit(record.date)"
          >
            <span class="w-16 shrink-0 text-xs text-ink-secondary">{{ date(record.date) | date: 'd MMM' : undefined : lang.lang() }}</span>
            <span class="min-w-0 grow">
              @if (record.weightKg !== null) {
                <span class="tnum text-sm font-semibold text-ink">{{ record.weightKg | number: '1.0-1' }} {{ t('fit.body.units.kg') }}</span>
              }
              <span class="tnum block truncate text-xs text-ink-secondary">{{ details(record, t) }}</span>
            </span>
          </button>
        } @empty {
          <p class="rounded-2xl border border-dashed border-edge p-6 text-center text-sm text-ink-secondary">{{ t('fit.body.emptyHistory') }}</p>
        }
      </section>
    </div>
  `,
})
export class DayMeasurements {
  /** The day being shown. */
  readonly day = input.required<string>({ alias: 'date' });
  /** A day picked from the history. */
  readonly pickDate = output<string>();

  protected readonly store = inject(MeasurementsStore);
  protected readonly lang = inject(LangService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);

  protected readonly fields = MEASUREMENT_FIELDS;
  protected readonly saved = computed(() => this.store.forDay(this.day()));

  /** The form: the day's record, until the user types — then theirs, until the day changes. */
  protected readonly values = linkedSignal<MeasurementValues>(() => {
    const record = this.saved();
    return record ? { ...EMPTY, ...pick(record) } : { ...EMPTY };
  });

  protected readonly latest = computed(() => this.store.weights()[0]);

  protected readonly change = computed(() => {
    const [last, before] = this.store.weights();
    return last && before ? { delta: round1(last.weightKg! - before.weightKg!) } : null;
  });

  /** Against the earliest weighing of the last 30 days, when there is one besides the latest. */
  protected readonly monthChange = computed(() => {
    const weights = this.store.weights();
    const latest = weights[0];
    if (!latest) return null;
    const since = addDays(latest.date, -30);
    const window = weights.filter((m) => m.date >= since);
    const oldest = window[window.length - 1];
    return oldest && oldest !== latest ? round1(latest.weightKg! - oldest.weightKg!) : null;
  });

  /** The last 30 weighings, oldest first. */
  protected readonly trend = computed(() =>
    this.store
      .weights()
      .slice(0, 30)
      .map((m) => m.weightKg!)
      .reverse(),
  );

  protected date(key: string): Date {
    return parseDateKey(key);
  }

  protected typed(field: MeasurementField, raw: string): void {
    const value = typedNumber(raw);
    if (value !== undefined) this.values.update((v) => ({ ...v, [field]: value }));
  }

  protected left(field: MeasurementField, raw: string): void {
    if (raw.trim() === '') this.values.update((v) => ({ ...v, [field]: null }));
  }

  protected setNote(note: string): void {
    this.values.update((v) => ({ ...v, note }));
  }

  protected save(): void {
    const saved = this.store.save(this.day(), this.values());
    this.toaster.success(saved ? 'fit.body.saved' : 'fit.body.removed');
  }

  protected remove(record: Measurement): void {
    void this.confirm.ask({
      titleKey: 'fit.body.deleteTitle',
      messageKey: 'fit.body.deleteMessage',
      color: 'error',
      action: async () => {
        this.store.remove(record.id);
        this.toaster.deleted('fit.body.removed');
      },
    });
  }

  /** "Waist 84 cm · Body fat 18 %" — everything but the weight, which has its own place. */
  protected details(record: Measurement, t: (key: string) => string): string {
    return MEASUREMENT_FIELDS.filter(({ key }) => key !== 'weightKg' && record[key] !== null)
      .map(({ key, unit }) => `${t('fit.body.fields.' + key)} ${record[key]} ${t('fit.body.units.' + unit)}`)
      .join(' · ');
  }
}

function pick(record: Measurement): MeasurementValues {
  return {
    weightKg: record.weightKg,
    bodyFatPct: record.bodyFatPct,
    waistCm: record.waistCm,
    chestCm: record.chestCm,
    armCm: record.armCm,
    hipsCm: record.hipsCm,
    thighCm: record.thighCm,
    note: record.note,
  };
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
