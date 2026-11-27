import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Btn } from '@space/ui';

import { CatalogueApi, PlatformLibraryStatus } from '../data-access/catalogue.api';

/**
 * On a laboratory's OWN server: when it last took the platform library — the
 * catalogue and the report designs the supplier curates — and a button to take
 * it again (the lab API's `offline/library`). It took the library at activation;
 * this is how a design or an analysis the platform adds later arrives.
 *
 * Renders nothing in the cloud: there `GET /catalogue/library` does not exist,
 * because the library IS the platform's own collections, always current.
 *
 * `(updated)` after a new copy was taken, so the screen around it lists again.
 */
@Component({
  selector: 'app-platform-library-refresh',
  imports: [TranslocoDirective, DatePipe, Btn],
  template: `
    <ng-container *transloco="let t">
      @if (status(); as s) {
        <div class="flex flex-wrap items-center gap-3 text-sm" data-platform-library>
          <span class="text-ink-secondary">
            @if (s.takenAt) {
              {{ t('lis.platformLibrary.takenAt', { at: (s.takenAt | date: 'short') }) }}
            } @else {
              {{ t('lis.platformLibrary.never') }}
            }
          </span>
          <sa-btn icon="reload" [loading]="working()" (clicked)="refresh()" data-platform-library-refresh>{{ t('lis.platformLibrary.refresh') }}</sa-btn>
          @if (message()) {
            <span data-platform-library-message>{{ message() }}</span>
          }
        </div>
      }
    </ng-container>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlatformLibraryRefresh {
  private readonly api = inject(CatalogueApi);
  private readonly transloco = inject(TranslocoService);

  readonly updated = output<void>();

  /** Null in the cloud (no such route) — and nothing is drawn. */
  protected readonly status = signal<PlatformLibraryStatus | null>(null);
  protected readonly working = signal(false);
  protected readonly message = signal('');

  constructor() {
    this.api.libraryStatus().subscribe({ next: (status) => this.status.set(status), error: () => this.status.set(null) });
  }

  protected refresh(): void {
    this.working.set(true);
    this.message.set('');
    this.api.refreshLibrary().subscribe({
      next: (result) => {
        this.working.set(false);
        this.status.set(result.status);
        if (result.outcome === 'failed') {
          const known = ['unreachable', 'not-licensed', 'not-configured'].includes(result.reason ?? '') ? result.reason : 'failed';
          this.message.set(this.transloco.translate(`lis.platformLibrary.failed.${known}`, { why: result.message || result.reason || '' }));
          return;
        }
        this.message.set(this.transloco.translate(result.outcome === 'updated' ? 'lis.platformLibrary.updated' : 'lis.platformLibrary.current'));
        if (result.outcome === 'updated') this.updated.emit();
      },
      error: () => {
        this.working.set(false);
        this.message.set(this.transloco.translate('lis.platformLibrary.failed.failed', { why: '' }));
      },
    });
  }
}
