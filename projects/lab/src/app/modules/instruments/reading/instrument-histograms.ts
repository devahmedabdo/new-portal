import { ChangeDetectionStrategy, Component, computed, forwardRef, input, signal } from '@angular/core';
import { ControlValueAccessor, FormsModule, NG_VALUE_ACCESSOR } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Btn, Option, SaControl, Select } from '@space/ui';

import { HISTOGRAM_KINDS, HistogramCode, guessHistogramKind } from './histogram-kinds';
import { Reading } from './message-reading';

/** One row of the table: a code, the name the message gave it, and what it is — set, or as the server will read it. */
interface Row {
  code: string;
  name?: string;
  /** In the message pasted above. */
  found: boolean;
  /** Set in the analyser's settings; otherwise read off the code and name. */
  set: boolean;
  kind: HistogramCode['kind'];
}

/**
 * The analyser's histograms (a cell counter's WBC, RBC, PLT): the ones the
 * message pasted above carries, which histogram each will be read as, and —
 * where the name the analyser gives does not say — the setting that places a
 * code (`histogramCodes`; `none`: not a histogram at all). A form control whose
 * value is that setting.
 *
 * Read the same way for every analyser: the server takes a bitmap, a PNG or
 * the curve's own numbers, and the report draws them in one frame.
 */
@Component({
  selector: 'app-instrument-histograms',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, SaControl, Select, Option, Btn, Badge],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => InstrumentHistograms), multi: true }],
  template: `
    <ng-container *transloco="let t">
      <section class="grid gap-3 rounded-lg border border-edge p-4" data-instrument-histograms>
        <div>
          <h3 class="text-sm font-medium text-ink">{{ t('lis.instruments.histograms.title') }}</h3>
          <p class="mt-0.5 text-xs text-ink-secondary">{{ t('lis.instruments.histograms.hint') }}</p>
        </div>

        @if (rows().length) {
          <div class="overflow-x-auto rounded-lg border border-edge">
            <table class="w-full text-sm">
              <thead class="bg-panel-secondary text-xs text-ink-secondary">
                <tr>
                  <th class="p-2 text-start">{{ t('lis.instruments.mapping.code') }}</th>
                  <th class="p-2 text-start">{{ t('lis.instruments.histograms.name') }}</th>
                  <th class="p-2 text-start">{{ t('lis.instruments.histograms.kind') }}</th>
                  <th class="p-2"></th>
                </tr>
              </thead>
              <tbody>
                @for (row of rows(); track row.code) {
                  <tr class="border-t border-edge" [attr.data-histogram-code]="row.code">
                    <td class="p-2 font-mono">{{ row.code }}</td>
                    <td class="p-2 text-ink-secondary">
                      {{ row.name || '—' }}
                      @if (row.found) {
                        <sa-badge color="success" class="ms-1">{{ t('lis.instruments.histograms.inMessage') }}</sa-badge>
                      }
                    </td>
                    <td class="p-2">
                      <sa-select class="w-40" [ngModel]="row.kind" (ngModelChange)="setKind(row.code, $event)" [can_clear]="false"
                        [attr.data-histogram-kind]="row.kind">
                        @for (kind of kinds; track kind) {
                          <sa-option [value]="kind" [label]="t('lis.instruments.histograms.kinds.' + kind)"></sa-option>
                        }
                      </sa-select>
                      @if (!row.set) {
                        <span class="mt-0.5 block text-xs text-ink-secondary">{{ t('lis.instruments.histograms.auto') }}</span>
                      }
                    </td>
                    <td class="p-2 text-end">
                      @if (row.set) {
                        <sa-btn icon="reload" variant="" [title]="t('lis.instruments.histograms.reset')"
                          (clicked)="unset(row.code)" data-histogram-reset></sa-btn>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="text-xs text-ink-secondary" data-histograms-none>{{ t('lis.instruments.histograms.none') }}</p>
        }

        <!-- A code the message above does not carry — a dividing line, a histogram another run sends. -->
        <div class="flex flex-wrap items-end gap-2">
          <sa-control class="w-48" [label]="t('lis.instruments.histograms.addCode')" [ngModel]="newCode()"
            (ngModelChange)="newCode.set($event)" data-histogram-new-code></sa-control>
          <sa-btn icon="plus" variant="edge" [disabled]="!newCode().trim()" (clicked)="add()" data-histogram-add>
            {{ t('lis.instruments.histograms.add') }}
          </sa-btn>
        </div>
      </section>
    </ng-container>
  `,
})
export class InstrumentHistograms implements ControlValueAccessor {
  /** What the message pasted above reads — its histograms are listed. */
  readonly reading = input<Reading | null>(null);

  protected readonly kinds = [...HISTOGRAM_KINDS, 'none'] as const;
  protected readonly newCode = signal('');
  private readonly codes = signal<HistogramCode[]>([]);
  private onChange: (value: HistogramCode[]) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  /** The histograms in the message, then the codes set that it does not carry. */
  protected readonly rows = computed<Row[]>(() => {
    const codes = this.codes();
    const setOf = (code: string) => codes.find((entry) => entry.code.toLowerCase() === code.toLowerCase());
    const rows: Row[] = [];
    for (const sample of this.reading()?.samples ?? []) {
      for (const found of sample.attachments ?? []) {
        if (rows.some((row) => row.code.toLowerCase() === found.code.toLowerCase())) continue;
        const set = setOf(found.code);
        rows.push({ code: found.code, name: found.name, found: true, set: !!set, kind: set?.kind ?? guessHistogramKind(found.code, found.name) });
      }
    }
    for (const entry of codes) {
      if (rows.some((row) => row.code.toLowerCase() === entry.code.toLowerCase())) continue;
      rows.push({ code: entry.code, found: false, set: true, kind: entry.kind });
    }
    return rows;
  });

  protected setKind(code: string, kind: HistogramCode['kind']): void {
    this.write([...this.codes().filter((entry) => entry.code.toLowerCase() !== code.toLowerCase()), { code, kind }]);
  }

  protected unset(code: string): void {
    this.write(this.codes().filter((entry) => entry.code.toLowerCase() !== code.toLowerCase()));
  }

  protected add(): void {
    const code = this.newCode().trim();
    if (!code) return;
    this.setKind(code, guessHistogramKind(code));
    this.newCode.set('');
  }

  private write(codes: HistogramCode[]): void {
    this.codes.set(codes);
    this.onChange(codes);
    this.onTouched();
  }

  writeValue(value: HistogramCode[] | null): void {
    this.codes.set(Array.isArray(value) ? value : []);
  }

  registerOnChange(fn: (value: HistogramCode[]) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
}
