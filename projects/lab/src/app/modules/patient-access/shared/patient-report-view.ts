import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ReportOutput, ReportParameter, VisitReport } from '@lab-shared/reports';
import { Btn } from '@space/ui';

/** "3.5 – 5.0", "< 200", "> 40", the words the laboratory set, or nothing. */
export function referenceText(parameter: Pick<ReportParameter, 'normalFrom' | 'normalTo' | 'displayText' | 'textOptions'>): string {
  if (parameter.displayText?.trim()) return parameter.displayText.trim();
  const from = parameter.normalFrom;
  const to = parameter.normalTo;
  const has = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
  if (has(from) && has(to)) return `${from} – ${to}`;
  if (has(to)) return `< ${to}`;
  if (has(from)) return `> ${from}`;
  return parameter.textOptions?.length ? parameter.textOptions.join(' / ') : '';
}

/** A flag worth pointing out to the patient: anything but normal (and no flag at all). */
export function isOutOfRange(flag: string | null | undefined): boolean {
  return !!flag && flag !== 'normal' && flag !== 'negative';
}

/**
 * One visit's results as the patient reads them on a PHONE: each analysis, its
 * readings with their units and reference ranges, what is out of range marked
 * — and the very PDF the laboratory exports, to download and keep.
 *
 * Not the A4 sheet itself: at a phone's width it is a page of tiny print. The
 * PDF is that sheet, letterhead and signatures included, drawn by the same
 * `ReportOutput` the laboratory's own Export PDF uses.
 */
@Component({
  selector: 'app-patient-report-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, Btn],
  host: { class: 'block' },
  template: `
    <ng-container *transloco="let t">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm text-ink-secondary">
          {{ t('patientAccess.report.readyCount', { count: report().tests.length }) }}
        </p>
        <sa-btn variant="primary" icon="pdf" [loading]="downloading()" (clicked)="download()" data-patient-download>
          {{ t('patientAccess.report.download') }}
        </sa-btn>
      </div>
      @if (failed()) {
        <p class="mb-3 text-sm text-error-600" data-patient-download-failed>{{ t('patientAccess.report.downloadFailed') }}</p>
      }

      <div class="flex flex-col gap-3">
        @for (test of report().tests; track $index) {
          <section class="rounded-lg border border-panel-active bg-panel-alt p-3" data-patient-test>
            <div class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h3 class="font-semibold text-ink">{{ test.name }}</h3>
              @if (test.verifiedAt) {
                <span class="text-xs text-ink-secondary">{{ test.verifiedAt | date: 'yyyy/MM/dd' : undefined : 'en-US' }}</span>
              }
            </div>

            @if (test.parameters.length) {
              <ul class="divide-y divide-panel-active">
                @for (row of test.parameters; track $index) {
                  <li class="flex items-start justify-between gap-3 py-2" [attr.data-out-of-range]="out(row.flag) || null">
                    <div class="min-w-0">
                      <!-- An analysis of one reading is usually named after it: "ADA" over "ADA" says nothing twice. -->
                      @if (test.parameters.length > 1 || (row.reportKey || row.name) !== test.name) {
                        <p class="text-sm text-ink" data-patient-reading>{{ row.reportKey || row.name }}</p>
                      }
                      @if (range(row); as normal) {
                        <p class="text-xs text-ink-secondary">{{ t('patientAccess.report.normal') }}: <bdi>{{ normal }}</bdi></p>
                      }
                      @if (row.comment) {
                        <p class="text-xs text-ink-secondary">{{ row.comment }}</p>
                      }
                    </div>
                    <div class="shrink-0 text-end">
                      <p class="font-semibold" [class.text-error-600]="out(row.flag)" [class.text-ink]="!out(row.flag)">
                        <bdi>{{ row.value || '—' }}</bdi>
                        @if (row.unit) {
                          <span class="ms-1 text-xs font-normal text-ink-secondary"><bdi>{{ row.unit }}</bdi></span>
                        }
                      </p>
                      @if (out(row.flag)) {
                        <p class="text-xs text-error-600">{{ t('lis.flag.' + row.flag) }}</p>
                      }
                    </div>
                  </li>
                }
              </ul>
            } @else {
              <!-- A culture, or an analysis printed as words: the PDF is where it reads in full. -->
              <p class="text-sm text-ink-secondary">{{ t('patientAccess.report.seePdf') }}</p>
            }

            @if (test.comment) {
              <p class="mt-2 text-sm text-ink">{{ test.comment }}</p>
            }
            @for (line of test.interpretations ?? []; track $index) {
              <p class="mt-2 text-sm text-ink"><span class="font-medium">{{ line.title }}</span> {{ line.text }}</p>
            }
          </section>
        }
      </div>

      <p class="mt-4 text-xs text-ink-secondary">{{ t('patientAccess.report.disclaimer') }}</p>
    </ng-container>
  `,
})
export class PatientReportView {
  private readonly output = inject(ReportOutput);

  readonly report = input.required<VisitReport>();

  protected readonly downloading = signal(false);
  protected readonly failed = signal(false);
  protected readonly range = referenceText;
  protected readonly out = isOutOfRange;

  protected async download(): Promise<void> {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.failed.set(false);
    try {
      await this.output.exportPdf(this.report());
    } catch {
      this.failed.set(true);
    } finally {
      this.downloading.set(false);
    }
  }
}
