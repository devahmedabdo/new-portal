import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Btn, Option, Select } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { ExportJob, ExportsService } from '../../core/exports/exports.service';

/**
 * Export jobs (`/exports`) — API guide section 8.
 *
 * Exports are queued: a list page's Export button returns a job id, a worker
 * builds the workbook, and the file is downloaded here (or automatically, once
 * the `notification.created` event arrives). This page is the fallback and the
 * history — with `exports:view_all` it shows every job in the tenant instead
 * of just the current user's.
 */
@Component({
  selector: 'app-exports-page',
  templateUrl: './exports-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    DatePipe,
  ],
  providers: [
    provideDataTable<ExportJob>({
      fetch: (query) => inject(ExportsService).list(query),

      headerKeys: [
        { key: 'jobId', labelKey: 'lis.exports.fields.job', fixed: true },
        { key: 'module', labelKey: 'lis.exports.fields.module' },
        { key: 'state', labelKey: 'common.status' },
        { key: 'progress', labelKey: 'lis.exports.fields.progress' },
        { key: 'createdAt', labelKey: 'lis.exports.fields.queuedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions' },
      ],

      limiter: true,
      filter: { active: true, columns: ['state'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.exports.emptyTitle',
          descriptionKey: 'lis.exports.emptyHint',
        },
        filtered: {
          titleKey: 'lis.exports.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ExportsPage {
  private readonly exports = inject(ExportsService);
  private readonly store = injectDataTable<ExportJob>();

  protected readonly states = ['waiting', 'active', 'completed', 'failed'] as const;

  protected stateColor(state: string): 'neutral' | 'warning' | 'success' | 'error' {
    if (state === 'completed') return 'success';
    if (state === 'failed') return 'error';
    if (state === 'active') return 'warning';
    return 'neutral';
  }

  /** `visits` → "الزيارات"; a module with no name here keeps its code. */
  protected moduleLabel(module: string | undefined, t: (key: string) => string): string {
    if (!module) return '—';
    const key = `lis.exports.modules.${module}`;
    const said = t(key);
    return said && said !== key ? said : module;
  }

  /** Only a finished job has a file behind it. */
  protected canDownload(job: ExportJob): boolean {
    return job.state === 'completed';
  }

  protected download(job: ExportJob, event: Event): void {
    event.stopPropagation();
    this.exports.saveFile(job.jobId);
  }

  /** Re-watch a job that is still running, so it downloads when it finishes. */
  protected watch(job: ExportJob, event: Event): void {
    event.stopPropagation();
    this.exports.track(job.jobId);
  }

  protected refresh(): void {
    this.store.revalidate();
  }
}
