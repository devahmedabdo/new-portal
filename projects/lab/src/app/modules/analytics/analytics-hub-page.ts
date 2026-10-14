import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { Icon } from '@space/ui';

import { ANALYTICS_REPORTS, ReportDefinition, reportDescriptionKey, reportTitleKey } from './analytics-catalog';

/**
 * Every report the user may open, under two headings — money, and the work
 * itself. A report needs `analytics:view` AND the view of what it reads, so a
 * receptionist sees the patients report and not revenue; a heading with
 * nothing in it is not drawn.
 */
@Component({
  selector: 'app-analytics-hub-page',
  templateUrl: './analytics-hub-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, Icon],
})
export class AnalyticsHubPage {
  private readonly permissions = inject(PermissionsService);

  protected readonly titleKey = reportTitleKey;
  protected readonly descriptionKey = reportDescriptionKey;

  protected readonly families = computed(() => {
    const open = (report: ReportDefinition) => report.permissions.every((key) => this.permissions.has(key));
    return (['money', 'work'] as const)
      .map((family) => ({ family, reports: ANALYTICS_REPORTS.filter((report) => report.family === family && open(report)) }))
      .filter((group) => group.reports.length);
  });
}
