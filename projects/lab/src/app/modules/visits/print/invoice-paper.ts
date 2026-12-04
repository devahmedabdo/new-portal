import { Injectable, signal } from '@angular/core';
import type { PrintPageOptions } from '@space/core-print';

/** What the client's invoice prints on at this computer. */
export type InvoicePaper = 'receipt80' | 'receipt58' | 'A5' | 'A4';
export const INVOICE_PAPERS: readonly InvoicePaper[] = ['receipt80', 'receipt58', 'A5', 'A4'];

const STORAGE_KEY = 'lis.invoicePaper';
const DEFAULT_PAPER: InvoicePaper = 'receipt80';

/** A receipt roll's printable width, in millimetres — the sheet's own width on it. */
export function invoiceWidth(paper: InvoicePaper): number | null {
  if (paper === 'receipt80') return 72;
  if (paper === 'receipt58') return 48;
  return null;
}

/**
 * The job's paper. A sheet of paper is its name. A roll has no page length,
 * so the page is the receipt's own height, worked out from what it prints —
 * otherwise the app's A4 `@page` would apply and the printer would feed a
 * page of blank roll after every receipt.
 */
export function invoicePage(paper: InvoicePaper, lines: number, payments: number): PrintPageOptions {
  if (paper === 'A4' || paper === 'A5') return { size: paper, margin: '10mm' };
  const roll = paper === 'receipt58' ? 58 : 80;
  // A narrow roll wraps a test's name onto a second line more often.
  const perLine = paper === 'receipt58' ? 9 : 7;
  const height = Math.max(100, 75 + lines * perLine + payments * 6 + 45);
  return { size: `${roll}mm ${height}mm`, margin: '3mm 4mm' };
}

function read(): InvoicePaper {
  try {
    const stored = localStorage.getItem(STORAGE_KEY) as InvoicePaper | null;
    return stored && INVOICE_PAPERS.includes(stored) ? stored : DEFAULT_PAPER;
  } catch {
    return DEFAULT_PAPER;
  }
}

/**
 * The paper THIS computer prints the client's invoice on — per device, like
 * the tube labels' size: a receipt printer sits at one reception desk, and
 * the next desk may print on A5 from the office printer.
 */
@Injectable({ providedIn: 'root' })
export class InvoicePaperSettings {
  readonly paper = signal<InvoicePaper>(read());

  set(paper: InvoicePaper): void {
    if (!INVOICE_PAPERS.includes(paper)) return;
    this.paper.set(paper);
    try {
      localStorage.setItem(STORAGE_KEY, paper);
    } catch {
      // Storage refused (private window): the choice still holds for this session.
    }
  }
}
