import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { Observable, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { MoveOnlineApi, MoveStatus } from './data-access/move-online.api';
import { MoveOnlinePage } from './move-online-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const NONE: MoveStatus = { stage: null, running: null, error: null, history: [] };

function render(status: MoveStatus, api: Partial<Record<keyof MoveOnlineApi, () => Observable<MoveStatus>>> = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: MoveOnlineApi, useValue: { status: () => of(status), connect: () => of(status), run: () => of(status), cancel: () => of(NONE), ...api } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(MoveOnlinePage);
  fixture.detectChanges();
  return fixture;
}

const text = (fixture: ReturnType<typeof render>) => fixture.nativeElement.textContent as string;

describe('MoveOnlinePage', () => {
  it('starts by asking for the migration key, and offers nothing to cancel', () => {
    const fixture = render(NONE);
    expect(text(fixture)).toContain('lis.moveOnline.fields.key');
    expect(text(fixture)).toContain('lis.moveOnline.actions.connect');
    expect(text(fixture)).not.toContain('lis.moveOnline.actions.cancel');
  });

  it('shows what the checks found — the blockers in words — and the next step', () => {
    const fixture = render({
      ...NONE,
      stage: 'connected',
      error: { step: 'check', message: '1 problem must be solved', at: '2026-10-14T10:00:00Z' },
      check: {
        at: '2026-10-14T10:00:00Z',
        collections: [{ name: 'refreshtokens', rows: 3, moves: 0, reason: 'sign-in sessions' }],
        documents: 120,
        files: { count: 4, bytes: 9000 },
        blockers: [{ code: 'no-backup', message: 'Backups are not set up' }],
        warnings: [{ code: 'connectors', message: '2 analyser connectors' }],
      },
    });
    expect(text(fixture)).toContain('lis.moveOnline.blockers.no-backup');
    expect(text(fixture)).toContain('lis.moveOnline.warnings.connectors');
    expect(text(fixture)).toContain('lis.moveOnline.failed');
    expect(text(fixture)).toContain('lis.moveOnline.actions.check');
    expect(text(fixture)).toContain('lis.moveOnline.actions.cancel');
  });

  it('while copying: read-only, the progress, and no button to press', () => {
    const fixture = render({
      ...NONE,
      stage: 'moving',
      frozen: true,
      running: { step: 'move', startedAt: '2026-10-14T10:00:00Z', progress: { label: 'patients', done: 50, total: 200 } },
    });
    expect(text(fixture)).toContain('lis.moveOnline.frozen');
    expect(text(fixture)).toContain('lis.moveOnline.running');
    expect(text(fixture)).toContain('patients');
    expect(text(fixture)).not.toContain('lis.moveOnline.actions.resume');
    expect(text(fixture)).not.toContain('lis.moveOnline.actions.cancel');
  });

  it('asks for the laboratory’s code before the switch, and says why it was refused', async () => {
    const fixture = render(
      { ...NONE, stage: 'verified', frozen: true },
      { run: () => throwError(() => new ApiValidationError('Type the laboratory’s code to confirm.', { code: ['mismatch'] })) },
    );
    expect(text(fixture)).toContain('lis.moveOnline.fields.code');
    const button = [...fixture.nativeElement.querySelectorAll('sa-btn')].find((b: Element) => b.textContent?.includes('lis.moveOnline.actions.switch')) as HTMLElement;
    // The button inside: `(clicked)` is what the page listens to, as everywhere.
    (button.querySelector('button') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    expect(text(fixture)).toContain('lis.moveOnline.refused.code.mismatch');
  });

  it('once moved: where the laboratory went, and nothing left to do', () => {
    const fixture = render({ ...NONE, stage: 'completed', frozen: true, movedTo: 'https://lab.example.com' });
    expect(text(fixture)).toContain('lis.moveOnline.completed.title');
    expect(text(fixture)).not.toContain('lis.moveOnline.actions.');
  });
});
