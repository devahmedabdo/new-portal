import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { ExportEnvelope } from './export-envelope';
import { EXPORT_BRANDING } from './export-branding';
import { LangService } from '@space-core-translate';

/**
 * A branded, print-ready HTML rendering of a {@link ExportEnvelope}: the
 * org header (via {@link EXPORT_BRANDING}, optional), the report name, a
 * filters caption and the data table with a trailing totals row. RTL-aware
 * (logical props + the document `dir`).
 *
 * The Report agent renders this into a detached element and hands it to
 * `PrintService.printElement(el, { title })` for both the `pdf` and `print`
 * formats — the browser print dialog (Save as PDF) is the PDF path.
 *
 *   const ref = createComponent(ExportPrintTemplate, { environmentInjector });
 *   ref.setInput('envelope', envelope);
 *   ref.setInput('totals', totals);
 *   ref.changeDetectorRef.detectChanges();
 *   print.printElement(ref.location.nativeElement, { title });
 */
@Component({
  selector: 'app-export-print-template',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './export-print-template.html',
  styles: `
    :host {
      display: block;
    }

    .report-sheet {
      font-family: 'Tajawal', 'Segoe UI', system-ui, sans-serif;
      color: #1a1a1a;
      padding: 24px;
    }

    .report-head {
      display: flex;
      align-items: flex-start;
      gap: 14px;
      margin-bottom: 16px;
      border-bottom: 2px solid #1f6feb;
      padding-bottom: 12px;
    }

    .report-logo {
      width: 56px;
      height: 56px;
      object-fit: contain;
      border-radius: 8px;
      flex-shrink: 0;
    }

    .report-headings {
      min-width: 0;
      flex: 1;
    }

    .report-org {
      font-size: 12px;
      font-weight: 600;
      color: #6b7280;
    }

    .report-title {
      margin: 4px 0 0;
      font-size: 20px;
      font-weight: 700;
      color: #1f6feb;
    }

    .report-filters {
      margin-top: 10px;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .report-chip {
      display: inline-flex;
      align-items: baseline;
      gap: 5px;
      background: #eef4ff;
      border: 1px solid #d7e3fb;
      border-radius: 9999px;
      padding: 3px 11px;
      font-size: 10.5px;
      line-height: 1.5;
    }

    .report-chip .chip-label {
      color: #6b7280;
      font-weight: 600;
    }

    .report-chip .chip-value {
      color: #1f6feb;
      font-weight: 700;
    }

    .report-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }

    .report-table th {
      background: #1f6feb;
      color: #fff;
      font-weight: 700;
      text-align: start;
      padding: 8px 10px;
      border: 1px solid #1f6feb;
    }

    .report-table td {
      padding: 6px 10px;
      border: 1px solid #e5e7eb;
      text-align: start;
    }

    .report-table tbody tr:nth-child(even) td {
      background: #f9fafb;
    }

    /* Totals live in the tbody (not a tfoot) so print renders them ONCE on
       the last page — a tfoot repeats on every page. */
    .report-table tr.report-totals td {
      font-weight: 700;
      background: #eef4ff;
      border-top: 2px solid #1f6feb;
    }

    @media print {
      .report-sheet {
        padding: 0;
      }
      .report-table th,
      .report-table tr.report-totals td,
      .report-chip {
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
    }
  `,
})
export class ExportPrintTemplate {
  /** The parsed report to render. */
  readonly envelope = input.required<ExportEnvelope>();
  /**
   * Pre-computed totals row (parallel to `headers`; blank cells where the
   * column is not summed). The renderer builds it once and passes it in.
   */
  readonly totals = input<(string | number)[] | null>(null);

  private readonly lang = inject(LangService);
  /** Org name + logo — no-op empty defaults when the host app has no tenant. */
  private readonly branding = inject(EXPORT_BRANDING);

  protected readonly rtl = this.lang.rtl;
  protected readonly orgName = this.branding.orgName;
  protected readonly logo = this.branding.logo;

  protected readonly title = computed(() => {
    const name = this.envelope().name;
    return this.lang.lang() === 'ar' ? name.ar : name.en;
  });

  protected readonly headers = computed(() => {
    const lang = this.lang.lang();
    return this.envelope().headers.map((header) => (lang === 'ar' ? header.ar : header.en));
  });

  protected readonly rows = computed(() => this.envelope().rows);

  protected readonly totalsRow = computed(() => this.totals() ?? null);

  /** Applied filters as label/value pairs — rendered as chips. */
  protected readonly filters = computed<{ label: string; value: string }[]>(() => {
    const filters = this.envelope().filters;
    if (!filters) return [];
    return Object.entries(filters)
      .map(([label, value]) => ({ label, value: String(value).trim() }))
      .filter((entry) => entry.value);
  });
}