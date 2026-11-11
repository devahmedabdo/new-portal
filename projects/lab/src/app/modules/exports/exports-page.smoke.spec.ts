import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { errorInterceptor } from '../../core/http/error.interceptor';
import { ExportJob } from '../../core/exports/exports.service';
import { ExportsPage } from './exports-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/**
 * Rows as `GET /exports` answers them — `state`, `progress`, `failedReason`,
 * the shape `GET /exports/:jobId` has. The server sent raw job records
 * (`status: 'completed'`) before, and the page read `state`: every badge was a
 * missing key, and a finished export never offered its Download.
 */
const ROWS: ExportJob[] = [
  { jobId: '42', module: 'visits', state: 'completed', progress: 100, result: null, failedReason: null, createdAt: '2026-11-11T09:00:00.000Z' },
  { jobId: '43', module: 'expenses', state: 'failed', progress: 0, result: null, failedReason: 'disk full', createdAt: '2026-11-11T08:00:00.000Z' },
  { jobId: '44', module: 'patients', state: 'active', progress: 40, result: null, failedReason: null, createdAt: '2026-11-11T07:00:00.000Z' },
];

function render() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(ExportsPage) as ComponentFixture<unknown>;
  const settle = () => {
    fixture.detectChanges();
    TestBed.tick();
  };
  settle();
  return { fixture, settle, http: TestBed.inject(HttpTestingController), host: fixture.nativeElement as HTMLElement };
}

describe('the exports page', () => {
  it('renders before its rows arrive', () => {
    expect(render().host.querySelector('app-data-table')).not.toBeNull();
  });

  it('draws each job by its state: Download when finished, the reason when failed, Watch while running', () => {
    const { http, settle, host } = render();
    const [request] = http.match((req) => req.method === 'GET' && req.url.endsWith('/exports'));
    expect(request, 'the page reads /exports').toBeTruthy();
    request.flush({ items: ROWS, pagination: { page: 1, limit: 20, total: 3, pages: 1 } });
    settle();

    const text = host.textContent ?? '';
    for (const state of ['completed', 'failed', 'active']) expect(text).toContain(`lis.exportState.${state}`);
    expect(text).not.toContain('lis.exportState.undefined');
    expect(text.match(/lis\.exports\.download/g)).toHaveLength(1);
    expect(text).toContain('disk full');
    expect(text.match(/lis\.exports\.watch/g)).toHaveLength(1);
    expect(text).toContain('40%');
  });
});
