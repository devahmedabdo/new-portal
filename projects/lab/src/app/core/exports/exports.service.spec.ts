import { TestBed } from '@angular/core/testing';
import { HttpHeaders, HttpResponse } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '../services/api.service';
import { ExportJob, ExportsService } from './exports.service';

/**
 * Watching a queued export: one "in progress" per click (the toolbar says it,
 * so the watcher does not say it again), the file once it is ready, and a word
 * — not silence — when it is still not ready after five minutes.
 */
describe('ExportsService — watching a job', () => {
  let toasts: string[];
  let state: ExportJob['state'];
  let downloads: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    toasts = [];
    downloads = [];
    state = 'active';
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ApiService,
          useValue: {
            get: (path: string) => of({ jobId: path.split('/')[1], state, progress: 50, result: null, failedReason: null }),
            download: (path: string) => {
              downloads.push(path);
              return of(new HttpResponse({ body: new Blob(['x']), headers: new HttpHeaders({ 'content-disposition': `attachment; filename*=UTF-8''patients-export-2026-11-11.xlsx` }) }));
            },
          },
        },
        { provide: ToastService, useValue: { show: ({ message }: { message: string }) => toasts.push(message) } },
        { provide: TranslocoService, useValue: { translate: (key: string) => key } },
      ],
    });
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
  });

  afterEach(() => vi.useRealTimers());

  it('announces nothing itself when the toolbar already has, and downloads when the job is done', () => {
    const service = TestBed.inject(ExportsService);
    service.track('42', { announce: false });
    expect(toasts).toEqual([]);
    expect(service.pendingJobs()).toEqual(['42']);

    state = 'completed';
    vi.advanceTimersByTime(2000);
    expect(downloads).toEqual(['exports/42/download']);
    expect(toasts).toEqual(['report.ready']);
    expect(service.pendingJobs()).toEqual([]);
  });

  it('announces when asked from the Exports page', () => {
    TestBed.inject(ExportsService).track('7');
    expect(toasts).toEqual(['report.inProgress']);
  });

  it('a job still running after five minutes is let go with a word, and can be watched again', () => {
    const service = TestBed.inject(ExportsService);
    service.track('9', { announce: false });
    vi.advanceTimersByTime(5 * 60 * 1000 + 2000);
    expect(toasts).toEqual(['lis.exports.stillRunning']);
    expect(service.pendingJobs()).toEqual([]);
    service.track('9', { announce: false });
    expect(service.pendingJobs()).toEqual(['9']);
  });
});
