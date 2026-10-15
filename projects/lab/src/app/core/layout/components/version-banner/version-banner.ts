import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn } from '@space/ui';

import { BuildVersionService } from '../../../system/build-version.service';

/**
 * Says when this page is a different version from the laboratory server it
 * talks to — a page left open while the server was updated — and offers the
 * reload that brings the matching screens. Silent everywhere else.
 */
@Component({
  selector: 'app-version-banner',
  imports: [TranslocoDirective, Alert, Btn],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (versions.mismatch()) {
      <ng-container *transloco="let t">
        <sa-alert color="warning" class="mb-4 block">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <span>{{ t('lis.buildVersion.mismatch', { page: versions.page(), server: versions.server() }) }}</span>
            <sa-btn variant="primary" icon="reload" (clicked)="versions.reload()">{{ t('lis.buildVersion.reload') }}</sa-btn>
          </div>
        </sa-alert>
      </ng-container>
    }
  `,
})
export class VersionBanner {
  protected readonly versions = inject(BuildVersionService);
}
