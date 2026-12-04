import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PRINT_DISPATCHER, PrintDispatcher } from '@space/core-print';
import { ToastService } from '@space/ui';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { DesktopPrintResult, DesktopService, SpaceDesktop } from './desktop';
import { provideDesktopPrinting } from './desktop-printing';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/**
 * The lab app's half of printing with no dialog (D31): `PRINT_DISPATCHER`
 * hands a report or a label to the shell, which prints it on the printer this
 * PC chose for its kind. What it pins is that the dialog is never lost: in a
 * browser and on an older shell there is no dispatcher at all, and a job the
 * shell did not print comes back `false` — the dialog's cue — with a word on
 * why when the person can act on it.
 */
function setup(bridge: Partial<SpaceDesktop> | null) {
  const show = vi.fn();
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      { provide: DesktopService, useValue: { bridge, present: !!bridge } },
      { provide: ToastService, useValue: { show } },
      provideDesktopPrinting(),
    ] as never[],
  });
  return { dispatch: TestBed.inject(PRINT_DISPATCHER, null, { optional: true }) as PrintDispatcher | null, show };
}

const shell = (answer: DesktopPrintResult) => {
  const print = vi.fn().mockResolvedValue(answer);
  return { print, bridge: { version: 1, printers: vi.fn(), savePrinters: vi.fn(), print } as Partial<SpaceDesktop> };
};

describe('desktop printing — PRINT_DISPATCHER', () => {
  it('none in a browser: every job opens the dialog, as before', () => {
    expect(setup(null).dispatch).toBeNull();
  });

  it('none on a shell from before printing (no print call on its bridge)', () => {
    expect(setup({ version: 1 } as Partial<SpaceDesktop>).dispatch).toBeNull();
  });

  it('a label goes to the shell with its paper, and the person is told where it went', async () => {
    const { print, bridge } = shell({ printed: true, printer: 'ZDesigner GK420t' });
    const { dispatch, show } = setup(bridge);
    await expect(dispatch!({ kind: 'labels', title: 'labels-V-00156', page: { size: '50mm 25mm', margin: '0' } })).resolves.toBe(true);
    expect(print).toHaveBeenCalledWith({ kind: 'labels', title: 'labels-V-00156', page: { size: '50mm 25mm', orientation: undefined } });
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ type: 'success', message: 'lis.thisPc.printing.sent' }));
  });

  it('no printer chosen for the kind: the dialog, without a word', async () => {
    const { bridge } = shell({ printed: false, reason: 'ask' });
    const { dispatch, show } = setup(bridge);
    await expect(dispatch!({ kind: 'report' })).resolves.toBe(false);
    expect(show).not.toHaveBeenCalled();
  });

  it('the printer chosen is gone from this PC: the dialog, and a warning saying which', async () => {
    const { bridge } = shell({ printed: false, reason: 'missing', printer: 'Old office printer' });
    const { dispatch, show } = setup(bridge);
    await expect(dispatch!({ kind: 'report' })).resolves.toBe(false);
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning', message: 'lis.thisPc.printing.missing' }));
  });

  it('a kind the app does not know is never sent', async () => {
    const { print, bridge } = shell({ printed: true });
    const { dispatch } = setup(bridge);
    await expect(dispatch!({ kind: 'envelope' })).resolves.toBe(false);
    expect(print).not.toHaveBeenCalled();
  });
});
