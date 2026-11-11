import { DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { HttpResponse } from '@angular/common/http';
import { Observable, of, timer } from 'rxjs';
import { catchError, filter, switchMap, take, tap } from 'rxjs/operators';
import { TranslocoService } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import { ListQuery, Paginated } from '@space/core-http';
import { ApiService } from '../services/api.service';

/**
 * Async exports (API guide section 8).
 *
 *   1. POST /<module>/export?<list filters>  -> { jobId }
 *   2. GET  /exports/:jobId                  -> { state, progress, result }
 *   3. GET  /exports/:jobId/download         -> .xlsx stream
 *
 * Step 1 lives in `ApiService.export()` so the shared export toolbar button
 * keeps working; this service owns steps 2 and 3. A `notification.created`
 * socket event also fires when a job finishes — polling is the fallback for
 * when the socket is down, and it is what makes the flow work end to end.
 */

export type ExportState = 'waiting' | 'active' | 'completed' | 'failed';

export interface ExportJob {
  jobId: string;
  state: ExportState;
  /** 0-100. */
  progress: number;
  result: unknown | null;
  failedReason: string | null;
  /** Present on the list endpoint. */
  module?: string;
  createdAt?: string;
}

/** How often a queued job is re-checked, and how long we keep trying. */
const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;

@Injectable({ providedIn: 'root' })
export class ExportsService {
  private readonly api = inject(ApiService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly document = inject(DOCUMENT);

  static readonly PATH = 'exports';

  /** Jobs this tab is currently watching — drives an "exporting…" indicator. */
  private readonly pending = signal<readonly string[]>([]);
  readonly pendingJobs = this.pending.asReadonly();

  /** The current user's export jobs (`exports:view_all` widens it to the tenant). */
  list(query?: ListQuery): Observable<Paginated<ExportJob>> {
    return this.api.list<ExportJob>(ExportsService.PATH, query);
  }

  status(jobId: string): Observable<ExportJob> {
    return this.api.get<ExportJob>(`${ExportsService.PATH}/${jobId}`);
  }

  /** Streams the workbook. Only the job's owner in the same tenant may fetch it. */
  download(jobId: string): Observable<HttpResponse<Blob>> {
    return this.api.download(`${ExportsService.PATH}/${jobId}/download`);
  }

  /**
   * Watch a queued job until it finishes, then hand the workbook to the
   * browser. Safe to call more than once for the same job — the second call
   * is ignored while the first is still watching.
   *
   * `announce: false` when the caller has already said "in progress" (the
   * toolbar's Export button does): two identical toasts for one click read as
   * two exports. A job still not finished after five minutes is let go WITH a
   * word — it is still on the Exports page — rather than in silence, and
   * forgotten here so watching it again from that page works.
   */
  track(jobId: string, { announce = true }: { announce?: boolean } = {}): void {
    if (this.pending().includes(jobId)) return;
    this.pending.update((jobs) => [...jobs, jobId]);
    if (announce) this.toast('report.inProgress', 'reports');
    const forget = () => this.pending.update((jobs) => jobs.filter((id) => id !== jobId));

    const attempts = Math.ceil(POLL_TIMEOUT_MS / POLL_INTERVAL_MS);
    timer(0, POLL_INTERVAL_MS)
      .pipe(
        take(attempts),
        switchMap(() => this.status(jobId).pipe(catchError(() => of(null)))),
        filter(
          (job): job is ExportJob =>
            !!job && (job.state === 'completed' || job.state === 'failed'),
        ),
        take(1),
        tap(forget),
      )
      .subscribe({
        next: (job) => {
          if (job.state === 'failed') {
            this.toast('report.failed', 'circle-error', 'error');
            return;
          }
          this.saveFile(jobId);
        },
        // Out of attempts with no answer: still running (or stuck) — say where it is.
        complete: () => {
          if (!this.pending().includes(jobId)) return;
          forget();
          this.toast('lis.exports.stillRunning', 'clock');
        },
      });
  }

  /** Fetch a finished workbook and let the browser save it. */
  saveFile(jobId: string, fileName?: string): void {
    this.download(jobId).subscribe({
      next: (response) => {
        const blob = response.body;
        if (!blob) return;
        const name = fileName ?? this.fileNameOf(response) ?? `export-${jobId}.xlsx`;
        const url = URL.createObjectURL(blob);
        const link = this.document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        URL.revokeObjectURL(url);
        this.toast('report.ready', 'download', 'success');
      },
      error: () => this.toast('report.failed', 'circle-error', 'error'),
    });
  }

  /** `Content-Disposition: attachment; filename="visits-export.xlsx"`. */
  private fileNameOf(response: HttpResponse<Blob>): string | null {
    const header = response.headers.get('content-disposition');
    const match = header?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
    return match ? decodeURIComponent(match[1]) : null;
  }

  private toast(key: string, icon: string, type: 'success' | 'error' | 'info' = 'info'): void {
    this.toaster.show({ message: this.transloco.translate(key), icon, type });
  }
}
