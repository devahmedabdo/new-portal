import { DOCUMENT } from '@angular/common';
import { ApplicationRef, EnvironmentInjector, Injectable, createComponent, inject } from '@angular/core';
import { PagedPdfParts, PagedPdfRenderOptions, exportPagedPdf, renderPagedPdf } from '@space/core-export';
import { PrintService } from '@space/core-print';

import {
  Letterhead,
  PAGE_NUMBER_LABELS,
  PX_PER_MM,
  ReportTemplateConfig,
  VisitReport,
  pageMarginCss,
  paperSizeMm,
  reportFileName,
  reportLook,
} from '../report-design.models';
import { ReportSheet } from '../sheet/report-sheet';

/** The page-number line in the report's language. */
const pageNumbersOf = (report: VisitReport): string => PAGE_NUMBER_LABELS[report.language ?? 'en'];

/**
 * A report's PDF pages: its template's paper, margins and repeating — and NO
 * page numbers, whatever the template's switch says. A laboratory does not
 * want "Page 2 of 2" on a report it hands over or sends; the switch numbers a
 * PRINTOUT only.
 */
export function reportPdfOptions(report: VisitReport): PagedPdfRenderOptions {
  const { page, print } = reportLook(report);
  return {
    size: page.size,
    orientation: page.orientation,
    margins: {
      top: page.marginTop,
      right: page.marginRight,
      bottom: page.marginBottom,
      left: page.marginLeft,
    },
    repeat: print.repeatHeader,
    // Between any two rows, but never straight after a test's name or a
    // section heading — those would sit alone at the foot of a page.
    //
    // An analysis with PICTURES breaks only at its own end: its pictures
    // sit in one cell spanning its rows, and a page ending between two of
    // them would cut the photograph in half. The whole analysis moves to
    // the next page instead.
    breakAt:
      'tbody:not([data-report-pictures]) > tr:not([data-keep-with-next]), tbody[data-report-pictures], section',
    // A test whose template takes a full page starts one; the sheet marks where.
    pageBreaks: '[data-page-break]',
  };
}

/**
 * Printing and PDF export of a visit report, both drawn by `ReportSheet` — so
 * paper, PDF and screen never disagree about what a report says.
 *
 * They differ in two ways, on purpose: printing applies the template's `print`
 * settings (a lab printing on its letterhead paper hides the header and footer
 * and keeps their space), and a PDF never does, because a PDF is never on that
 * paper; and a PDF carries no page numbers, which the template's switch adds to
 * a PRINTOUT only. Paper size, orientation, margins and repeating apply to
 * both. A visit whose tests use different templates takes these from the first
 * test's, as the sheet does.
 */
@Injectable({ providedIn: 'root' })
export class ReportOutput {
  private readonly printer = inject(PrintService);
  private readonly appRef = inject(ApplicationRef);
  private readonly injector = inject(EnvironmentInjector);
  private readonly document = inject(DOCUMENT);

  /**
   * The browser's print dialog, through the shared print pipeline — or, in the
   * desktop app on a PC that chose a printer for reports, straight to it.
   */
  print(report: VisitReport): void {
    const { page, print } = reportLook(report);
    this.printer.printComponent(ReportSheet, {
      inputs: { report, mode: 'print' },
      title: reportFileName(report),
      kind: 'report',
      page: {
        size: page.size,
        orientation: page.orientation,
        margin: pageMarginCss(page),
        pageNumbers: print.showPageNumbers ? pageNumbersOf(report) : undefined,
      },
    });
  }

  /**
   * The print dialog for a DESIGN being edited, rather than for a report a
   * laboratory issued.
   *
   * `print()` reads the look off the report's own tests, and a preview's tests
   * belong to no template — so a designer printing through it would get the
   * built-in defaults and none of the paper, margins or print switches it is
   * being used to choose. This takes the look explicitly, which is the same
   * `chrome` the preview beside it is drawing.
   *
   * Always through the dialog, even where reports go straight to a printer:
   * whoever is designing a template is choosing the paper, and the printer.
   */
  printPreview(
    report: VisitReport,
    chrome: ReportTemplateConfig,
    letterhead?: Letterhead | null,
  ): void {
    const { page, print } = chrome;
    this.printer.printComponent(ReportSheet, {
      inputs: { report, chrome, letterhead: letterhead ?? null, mode: 'print' },
      title: reportFileName(report),
      page: {
        size: page.size,
        orientation: page.orientation,
        margin: pageMarginCss(page),
        pageNumbers: print.showPageNumbers ? pageNumbersOf(report) : undefined,
      },
    });
  }

  /** Downloads the report as a paged PDF, with its header and footer. */
  async exportPdf(report: VisitReport): Promise<void> {
    await this.renderOffScreen(report, (parts, options) =>
      exportPagedPdf(parts, { ...options, fileName: reportFileName(report) }),
    );
  }

  /**
   * The SAME PDF `exportPdf` downloads, as a Blob (`application/pdf`), for a
   * report that is uploaded rather than saved — a result sent on WhatsApp. One
   * render behind both, so the file a patient receives is the file the lab
   * exports.
   */
  async pdfBlob(report: VisitReport): Promise<Blob> {
    return this.renderOffScreen(report, (parts, options) => renderPagedPdf(parts, options));
  }

  /**
   * Draws the sheet off-screen in PDF mode, hands its parts and the report's
   * page settings to `produce`, and removes the sheet again — whether the
   * render, the capture or `produce` succeeded or threw.
   */
  private async renderOffScreen<T>(
    report: VisitReport,
    produce: (parts: PagedPdfParts, options: PagedPdfRenderOptions) => Promise<T>,
  ): Promise<T> {
    const { page } = reportLook(report);
    const paper = paperSizeMm(page);
    const width = Math.round((paper.width - page.marginLeft - page.marginRight) * PX_PER_MM);

    const ref = createComponent(ReportSheet, { environmentInjector: this.injector });
    const holder = this.document.createElement('div');

    try {
      ref.setInput('report', report);
      ref.setInput('mode', 'pdf');

      // Off-screen at the width of the page's content box, so text wraps where it
      // will be placed. Explicit hex colours stop the app's oklch tokens reaching
      // the capture. `position: fixed` is also what lets the capture leave the
      // rest of the app out of its copy of the page — most of an export's time
      // before it did (`outsideFrame` in @space/core-export's paged-pdf.ts).
      holder.style.cssText = `position:fixed;top:0;left:-99999px;width:${width}px;background:#ffffff;color:#000000;`;
      holder.appendChild(ref.location.nativeElement);
      this.document.body.appendChild(holder);
      this.appRef.attachView(ref.hostView);
      ref.changeDetectorRef.detectChanges();

      const part = (name: string) => holder.querySelector<HTMLElement>(`[data-report-part="${name}"]`);
      const body = part('body');
      if (!body) throw new Error('The report rendered no body.');

      return await produce(
        // `page-head`, not `header`: what repeats at the top of a page is the
        // letterhead AND the patient block under it, and a second page that
        // does not name the patient is a page that cannot be handed over.
        { header: part('page-head'), body, footer: part('footer') },
        reportPdfOptions(report),
      );
    } finally {
      this.appRef.detachView(ref.hostView);
      ref.destroy();
      holder.remove();
    }
  }
}
