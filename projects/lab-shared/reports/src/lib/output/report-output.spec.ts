import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { reportLook, VisitReport } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportOutput, reportPdfOptions } from './report-output';

/**
 * No "Page 2 of 2" in a PDF: the laboratory does not want page numbers on a
 * report it exports or sends, whatever the template's switch — which numbers a
 * printout only.
 */
describe('a report PDF', () => {
  const numbered = (): VisitReport => {
    const report = sampleReport();
    const template = report.tests[0]?.template;
    if (template) template.print = { ...reportLook(report).print, showPageNumbers: true };
    return report;
  };

  it('carries no page numbers, even with the template switch on', () => {
    const report = numbered();
    expect(reportLook(report).print.showPageNumbers).toBe(true);
    expect(reportPdfOptions(report).pageNumbers).toBeUndefined();
  });

  it("keeps the template's paper, margins and repeating", () => {
    const report = numbered();
    const { page, print } = reportLook(report);
    expect(reportPdfOptions(report)).toMatchObject({
      size: page.size,
      orientation: page.orientation,
      margins: { top: page.marginTop, right: page.marginRight, bottom: page.marginBottom, left: page.marginLeft },
      repeat: print.repeatHeader,
    });
  });
});

/**
 * `exportPdf` and `pdfBlob` draw the sheet off-screen through ONE render, and
 * both must take it away again however the render ends. A sheet left behind
 * after a failure sits in the page for good — and the next export captures
 * beside it.
 */
describe('the report output', () => {
  let output: ReportOutput;

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    output = TestBed.inject(ReportOutput);
  });

  /** A report the sheet cannot draw: it reads the patient's birth date while rendering. */
  const broken = (): VisitReport => ({ ...sampleReport(), patient: null as unknown as VisitReport['patient'] });

  const leftovers = () => document.body.querySelectorAll('lab-report-sheet').length;

  it('offers the PDF as a Blob beside the download', () => {
    expect(typeof output.pdfBlob).toBe('function');
    expect(typeof output.exportPdf).toBe('function');
  });

  it('removes the off-screen sheet when the render throws, on the download path', async () => {
    const before = document.body.childElementCount;
    await expect(output.exportPdf(broken())).rejects.toBeTruthy();
    expect(leftovers()).toBe(0);
    expect(document.body.childElementCount).toBe(before);
  });

  it('removes the off-screen sheet when the render throws, on the Blob path', async () => {
    const before = document.body.childElementCount;
    await expect(output.pdfBlob(broken())).rejects.toBeTruthy();
    expect(leftovers()).toBe(0);
    expect(document.body.childElementCount).toBe(before);
  });
});
