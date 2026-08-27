import { ExportEnvelope, ExportFormat, ExportRenderer } from '@space-core-export';
import { Observable } from 'rxjs';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  Provider,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';

import { ApiValidationError, ListQuery } from '@space-core-http';
import { injectDataTable } from '../data-table-provider';
import { Icon, TooltipDirective, ToastService, Btn, Popup, MenuItem } from '@space-ui/ui';
import { provideToolbarItem } from '../toolbar/toolbar-items-provider';

// ----- export capability ----------------------------------------------------

/** A list's export endpoint + report title — read by the export toolbar item. */
export interface ExportConfig {
  /** Endpoint hit in export mode (often the same as the list's, defaults to it). */
  path: string;
  /** Report title sent as `?export=<title>` — a string or a lazy getter. */
  title: string | (() => string);
}

/** Resolved export config for the page (absent when the list has no export). */
export const ExportProvider = new InjectionToken<ExportConfig>(
  'ExportProvider',
);

/**
 * Queueing an export either hands back a job id (the server builds the
 * workbook in a worker) or an inline envelope to render here.
 */
export type ExportResult =
  | { kind: 'queued'; message: string; jobId: string }
  | { kind: 'file'; envelope: ExportEnvelope };

/**
 * The one thing this toolbar needs from an app's HTTP layer.
 *
 * Declared as a token rather than importing the app's `ApiService`: a lib that
 * reaches into `projects/*` binds itself to one app, and it also drags that
 * app's whole source tree into this lib's ng-packagr compilation, which is
 * what broke `rootDir` for the package build.
 *
 * Apps wire it with `{ provide: EXPORT_API_CLIENT, useExisting: ApiService }`.
 */
export interface ExportApiClient {
  export(
    path: string,
    query: ListQuery,
    title: string,
    filters: Record<string, string>,
  ): Observable<ExportResult>;
}

export const EXPORT_API_CLIENT = new InjectionToken<ExportApiClient>('EXPORT_API_CLIENT');

interface ExportChoice {
  format: ExportFormat;
  labelKey: string;
  icon: string;
}

const CHOICES: readonly ExportChoice[] = [
  { format: 'csv', labelKey: 'report.csv', icon: 'csv' },
  { format: 'xlsx', labelKey: 'report.excel', icon: 'xls' },
  { format: 'pdf', labelKey: 'report.pdf', icon: 'pdf' },
  { format: 'print', labelKey: 'report.print', icon: 'print' },
];

/**
 * The Export toolbar control, contributed by `provideDataTable({ export })`.
 * Self-serves from the page's ListStore + ExportProvider: on pick it
 * gathers the current query and the human-readable filter labels the store
 * collected, hits the list endpoint in export mode, and either renders the
 * returned envelope (CSV/Excel/PDF/Print) or toasts the queued/no-data result.
 */
@Component({
  selector: 'app-export-item',
  host: { class: 'contents' },
  imports: [OverlayModule, TranslocoDirective, Icon, Btn, Popup, MenuItem, TooltipDirective],
  templateUrl: './export-item.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExportItem {
  private readonly store = injectDataTable<unknown>();
  private readonly config = inject(ExportProvider);
  private readonly api = inject(EXPORT_API_CLIENT);
  private readonly renderer = inject(ExportRenderer);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly choices = CHOICES;
  protected readonly open = signal(false);
  protected readonly busy = signal(false);


  protected pick(format: ExportFormat): void {
    this.open.set(false);
    if (this.busy()) return;

    // `title` is a transloco key (everything in the app uses keys) → translate
    // it for the `?export=` report name and the downloaded file name.
    const titleKey =
      typeof this.config.title === 'function'
        ? this.config.title()
        : this.config.title;
    const title = this.transloco.translate(titleKey);
    const query = this.store.currentQuery();
    const filters = this.store.activeFilterLabels?.() ?? {};

    this.busy.set(true);
    this.api
      .export(this.config.path, query, title, filters)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          if (result.kind === 'queued') {
            this.busy.set(false);
            this.toaster.show(
              {
                message:
                  this.transloco.translate('report.inProgress'),
                icon: 'reports',
              }
            );
          } else {
            // Stay busy through generation (Excel build / PDF rasterize), not
            // just the fetch — render() resolves once the file is ready.
            void this.renderer
              .render(result.envelope, format, { fileName: title })
              .finally(() => this.busy.set(false));
          }
        },
        error: (error: unknown) => {
          console.log(error)
          this.busy.set(false);
          // 0 rows → backend 422; everything else surfaces via the interceptor's toast.
          if (error instanceof ApiValidationError) {
            this.toaster.show(

              {
                message:
                  this.transloco.translate('report.noData'),
                icon: 'warning',
              }

            );
          }
        },
      });
  }
}

/**
 * Declare a list's report-export capability: provides the export config and
 * contributes the Export toolbar button (CSV/Excel/PDF/Print). The button
 * self-serves from the page's ListStore — reusing the current query and the
 * human-readable filter labels the store collected.
 *
 * Used by `provideDataTable({ export })`; a page with bespoke needs (e.g. a
 * per-tab export endpoint) can still override the config by providing
 * `{ provide: ExportProvider, useFactory: () => ({ … }) }` after it.
 */
export function provideExport(config: ExportConfig): Provider[] {
  return [
    { provide: ExportProvider, useValue: config },
    provideToolbarItem(ExportItem, 25),
  ];
}
