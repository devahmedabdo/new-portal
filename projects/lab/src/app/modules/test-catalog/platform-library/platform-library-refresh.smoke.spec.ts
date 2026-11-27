import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { Observable, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { CatalogueApi, PlatformLibraryRefresh as Refresh, PlatformLibraryStatus } from '../data-access/catalogue.api';
import { PlatformLibraryRefresh } from './platform-library-refresh';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const HELD: PlatformLibraryStatus = { version: 'v1', takenAt: '2026-11-17T18:00:00Z', counts: { catalogue_template_tests: 180 } };

function render(api: { libraryStatus(): Observable<PlatformLibraryStatus>; refreshLibrary(): Observable<Refresh> }) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      { provide: CatalogueApi, useValue: api },
    ] as never[],
  });
  const fixture = TestBed.createComponent(PlatformLibraryRefresh);
  fixture.detectChanges();
  return fixture;
}

describe('the platform library, on a laboratory’s own server', () => {
  it('in the cloud (no such route) it draws nothing', () => {
    const fixture = render({ libraryStatus: () => throwError(() => ({ status: 404 })), refreshLibrary: () => of({} as Refresh) });
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-platform-library]')).toBeNull();
  });

  it('on an offline server: when it was taken, and a refresh that tells the screen around it', () => {
    let refreshed = 0;
    const fixture = render({
      libraryStatus: () => of(HELD),
      refreshLibrary: () => of({ outcome: 'updated', relinked: 3, unmatched: 0, status: { ...HELD, version: 'v2' } } as Refresh),
    });
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-platform-library]')?.textContent).toContain('lis.platformLibrary.takenAt');
    fixture.componentRef.instance.updated.subscribe(() => refreshed++);
    (host.querySelector('[data-platform-library-refresh] button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(refreshed).toBe(1);
    expect(host.querySelector('[data-platform-library-message]')?.textContent).toContain('lis.platformLibrary.updated');
  });

  it('no internet is said in words, and the screen is not asked to list again', () => {
    let refreshed = 0;
    const fixture = render({ libraryStatus: () => of(HELD), refreshLibrary: () => of({ outcome: 'failed', reason: 'unreachable', status: HELD } as Refresh) });
    fixture.componentRef.instance.updated.subscribe(() => refreshed++);
    (fixture.nativeElement.querySelector('[data-platform-library-refresh] button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(refreshed).toBe(0);
    expect(fixture.nativeElement.querySelector('[data-platform-library-message]')?.textContent).toContain('lis.platformLibrary.failed.unreachable');
  });
});
