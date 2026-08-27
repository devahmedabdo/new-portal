import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space-core-http';
import { Alert, Btn, Loading, Selection } from '@space-ui/ui';
import { FormsModule } from '@angular/forms';

import { isCriticalFlag } from '../../core/models/lis.enums';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { ReportsApi } from './data-access/reports.api';
import { ReportParameter, ReportTest, VisitReport } from './data-access/reports.models';

/**
 * Printable visit report (`/reports/visits/:visitId`) — API guide section 5.9.
 *
 * The API assembles the data; rendering and printing are the client's job.
 * Each test carries its own resolved template, so the colours and the
 * show/hide switches below come from the record rather than from app CSS.
 *
 * `printMode=true` means the lab prints onto pre-printed letterhead, so the
 * header and footer are suppressed — that flag is a REQUEST parameter, not a
 * local toggle, because the server decides what the payload contains.
 */
@Component({
  selector: 'app-visit-report-page',
  templateUrl: './visit-report-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    FormsModule,
    Btn,
    Alert,
    Loading,
    Selection,
    DatePipe,
    StatusBadge,
  ],
})
export class VisitReportPage {
  private readonly api = inject(ReportsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);

  protected readonly report = signal<VisitReport | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Bound to the letterhead switch; changing it re-fetches. */
  protected readonly printMode = signal(false);

  /** The first test's template drives the shared chrome (header/footer/body). */
  protected readonly template = computed(() => this.report()?.tests?.[0]?.template ?? null);

  protected readonly isCritical = isCriticalFlag;

  constructor() {
    const printMode = this.route.snapshot.queryParamMap.get('printMode') === 'true';
    this.printMode.set(printMode);
    this.load();
  }

  protected setPrintMode(value: boolean): void {
    this.printMode.set(value);
    this.load();
  }

  protected load(): void {
    const visitId = this.route.snapshot.paramMap.get('visitId');
    if (!visitId) return;

    this.loading.set(true);
    this.error.set(null);

    this.api.visitReport(visitId, this.printMode()).subscribe({
      next: (report) => {
        this.report.set(report);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(
          error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
        );
        this.loading.set(false);
      },
    });
  }

  /** Reference band for one row, when the template asks to show it. */
  protected rangeOf(parameter: ReportParameter): string {
    if (parameter.normalFrom === null || parameter.normalFrom === undefined) return '';
    return `${parameter.normalFrom} – ${parameter.normalTo}`;
  }

  /** The row background: criticals are tinted with the template's colour. */
  protected rowBackground(test: ReportTest, parameter: ReportParameter, index: number): string {
    if (isCriticalFlag(parameter.flag)) return test.template.body.criticalColor;
    return index % 2 === 1 ? test.template.body.altRowColor : 'transparent';
  }

  protected print(): void {
    window.print();
  }
}
