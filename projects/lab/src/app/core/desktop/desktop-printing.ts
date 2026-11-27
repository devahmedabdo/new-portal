import { Provider, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PRINT_DISPATCHER, PrintDispatcher, PrintJob } from '@space/core-print';
import { ToastService } from '@space/ui';

import { DesktopService, PRINT_KINDS, PrintKind, canPrint } from './desktop';

/**
 * Prints with no dialog in the desktop app (D31): a job that says what it is
 * (`report`, `labels`) goes to the printer this PC chose for that kind on
 * *This PC → Printing*. Provided app-wide; it is null — every job opens the
 * dialog, as in any browser — outside the desktop app, and on a shell from
 * before printing was added.
 */
export function provideDesktopPrinting(): Provider {
  return { provide: PRINT_DISPATCHER, useFactory: desktopPrintDispatcher };
}

/** The dispatcher for this page, or null where it cannot print without a dialog. */
export function desktopPrintDispatcher(): PrintDispatcher | null {
  const bridge = inject(DesktopService).bridge;
  if (!canPrint(bridge)) return null;
  const toaster = inject(ToastService);
  const transloco = inject(TranslocoService);
  const say = (key: string, printer: string | undefined, type: 'success' | 'warning' | 'error', icon: string) =>
    toaster.show({ message: transloco.translate(key, { printer: printer ?? '' }), type, icon });

  return async (job: PrintJob) => {
    if (!PRINT_KINDS.includes(job.kind as PrintKind)) return false;
    const page = job.page ? { size: job.page.size, orientation: job.page.orientation } : undefined;
    const result = await bridge.print({ kind: job.kind as PrintKind, title: job.title, page });
    if (result.printed) {
      // Nothing opened, so say where it went: otherwise a click looks like it did nothing.
      say('lis.thisPc.printing.sent', result.printer, 'success', 'print');
      return true;
    }
    // Not printed: the dialog opens next. Say why when it is not simply "none chosen".
    if (result.reason === 'missing') say('lis.thisPc.printing.missing', result.printer, 'warning', 'circle-warning');
    if (result.reason === 'failed') say('lis.thisPc.printing.failed', result.printer, 'error', 'circle-error');
    return false;
  };
}
