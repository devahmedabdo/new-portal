import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Breadcrumb, Datepicker, Option, PageTitle, provideBreadcrumb, Select } from '@space-ui/ui';
import { FormsModule } from '@angular/forms';
import { DataTable, FilterColumn, FilterField, FilterMenu, provideDataTable, Toolbar } from '@space-ui-entity';

import { AUDIT_ACTIONS, AuditLogApi, AuditLogRow, auditUsername, changedFields } from './data-access/audit-log.api';

/**
 * Audit log (`/logs`) — API guide section 7.3.
 *
 * Read-only. Each row records who changed what; for updates it carries both
 * the old and the new document, so the changed field names are derived here
 * and the raw pair is available on the expanded row.
 */
@Component({
  selector: 'app-audit-log-page',
  templateUrl: './audit-log-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    FormsModule,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Breadcrumb,
    PageTitle,
    Select,
    Option,
    Badge,
    Datepicker,
    DatePipe,
  ],
  providers: [
    provideBreadcrumb([{ labelKey: 'lis.logs.title', link: ['/logs'] }]),
    provideDataTable<AuditLogRow>({
      fetch: (query) => inject(AuditLogApi).list(query),

      headerKeys: [
        { key: 'createdAt', labelKey: 'lis.logs.fields.when', fixed: true },
        { key: 'userId', labelKey: 'lis.logs.fields.who' },
        { key: 'action', labelKey: 'lis.logs.fields.action' },
        { key: 'module', labelKey: 'lis.logs.fields.module' },
        { key: 'changes', labelKey: 'lis.logs.fields.changes', hideable: true },
      ],

      limiter: true,
      search: { placeholder: 'lis.logs.searchPlaceholder' },
      filter: { active: true, columns: ['action', 'module', 'createdAt'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.logs.emptyTitle',
          descriptionKey: 'lis.logs.emptyHint',
        },
        filtered: {
          titleKey: 'lis.logs.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class AuditLogPage {
  protected readonly actions = AUDIT_ACTIONS;
  protected readonly username = auditUsername;

  /** Rows whose field-level diff is expanded. */
  private readonly expanded = signal<ReadonlySet<string>>(new Set());

  protected isExpanded(row: AuditLogRow): boolean {
    return this.expanded().has(row._id);
  }

  protected toggle(row: AuditLogRow): void {
    const next = new Set(this.expanded());
    if (next.has(row._id)) next.delete(row._id);
    else next.add(row._id);
    this.expanded.set(next);
  }

  /** The field names an update actually touched. */
  protected fields(row: AuditLogRow): string[] {
    return changedFields(row);
  }

  /** Old/new pair for one field, rendered as compact JSON. */
  protected valuePair(row: AuditLogRow, field: string): { before: string; after: string } {
    const stringify = (value: unknown) =>
      value === undefined ? '—' : JSON.stringify(value);
    return {
      before: stringify(row.oldData?.[field]),
      after: stringify(row.newData?.[field]),
    };
  }
}
