import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { ModalService, provideModal } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Icon,
  Option,
  SaControl,
  Select,
  Tone,
  TooltipDirective,
} from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { AuditFilters, AuditLogsApi } from '../../core/services/audit-logs.api';
import { AuditLogRow, AuditValueSummary, auditValue } from '../../core/models/erp.models';
import { TimeAgoPipe } from '../../shared/time-ago.pipe';
import { AuditEntryModal } from './audit-entry-modal';
import { auditRecordLink } from './audit-routes';
import { actionColor, actionIcon } from './audit-actions';

/** How many changed fields a row shows before it says "and N more". */
const INLINE_CHANGES = 3;

/**
 * The audit trail (`/audit-logs`) — who did what, to which record, when.
 *
 * READ-ONLY, and there is nothing to add: rows are written by the server on
 * every create, update and delete in a module with auditing on. So this screen
 * has no toolbar actions at all, which is deliberate rather than unfinished.
 *
 * ## What a row says
 *
 * The three questions in order: WHEN, WHAT HAPPENED, WHO. "What happened" is a
 * sentence — the action, the kind of record, and the record's own NAME, which
 * the server resolves against the module's collection. The version that named a
 * collection and an ObjectId could only be read by somebody willing to go and
 * query the database.
 *
 * The changed fields sit under it with their own labels rather than their column
 * names, capped at three with the rest behind the row's details: a write that
 * touched eleven fields is one line and a count, not eleven lines.
 *
 * ## What is not shown here, and why
 *
 * The stored payloads are asymmetrical — the whole previous document against the
 * patch that was applied — so the diff is computed by the server, which knows
 * which side means what. The raw pair is in the details modal, after the diff.
 *
 * ENTRIES LAPSE AFTER 90 DAYS by a TTL index on the collection, with no archive.
 * The screen says so, because "the trail goes back to the beginning" is the
 * natural assumption and it is wrong.
 *
 * Two more absences worth knowing before hunting for them: READS are not logged
 * — nothing records who looked at a salary, because logging every read would
 * bury the writes — and a payroll run's individual payslip rows are not audited
 * line by line, only the period's transitions.
 */
@Component({
  selector: 'app-audit-logs-page',
  templateUrl: './audit-logs-page.html',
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
    SaControl,
    Badge,
    Btn,
    Icon,
    Tone,
    Alert,
    RouterLink,
    TooltipDirective,
    TimeAgoPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<AuditLogRow>({
      fetch: (query) => inject(AuditLogsApi).list(query),

      /*
       * ONE column for the event, because it is one sentence.
       *
       * Five columns asked a reader to assemble "who did what to which record"
       * out of cells laid side by side — at a glance rate of one row per line,
       * with the changed fields squeezed into whatever space the widest column
       * left them.
       */
      headerKeys: [
        { key: 'what', labelKey: 'factory.audit.what', fixed: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      /*
       * `from` and `to` are plain params on this endpoint rather than a range
       * segment, so they are ordinary filter columns — which is also why they
       * are text inputs rather than a range picker.
       */
      filter: { active: true, columns: ['module', 'action', 'userId', 'from', 'to'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.audit.emptyTitle',
          descriptionKey: 'factory.audit.emptyHint',
        },
        filtered: {
          titleKey: 'factory.audit.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class AuditLogsPage {
  protected readonly actionColor = actionColor;
  protected readonly actionIcon = actionIcon;

  /**
   * What the filters offer, from the server.
   *
   * Hardcoded before, and wrong in both directions: it listed seventeen modules
   * whether or not the trail held any of them, and four actions where the enum
   * has sixteen — so filtering for a deletion, which is stored as `soft_delete`,
   * matched nothing and read as an empty trail rather than as a wrong filter.
   */
  protected readonly filters = signal<AuditFilters>({ modules: [], actions: [] });

  private readonly api = inject(AuditLogsApi);
  private readonly lang = inject(LangService);
  private readonly modalService = inject(ModalService);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.api
      .filters()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => this.filters.set(result));
  }

  protected value(input: unknown): string {
    return auditValue(input, this.lang.lang());
  }

  /**
   * The link to the record itself, or null.
   *
   * Null for a module with no details page and for a record that is gone —
   * see `auditRecordLink`.
   */
  protected recordLink(row: AuditLogRow): string[] | null {
    return auditRecordLink(row.module, row.entityId, row.entityExists);
  }

  /**
   * The server's description of a value too big to print — a role's four
   * hundred permission codes arrive as `{ summary: 'list', count, added,
   * removed }` rather than as the codes.
   */
  protected summary(input: unknown): AuditValueSummary | null {
    const value = input as AuditValueSummary | null;
    return value && typeof value === 'object' && 'summary' in value ? value : null;
  }

  /** That description, as a phrase in the reader's language. */
  protected count(input: unknown, t: (key: string, params?: object) => string): string {
    const value = this.summary(input);
    if (!value) return this.value(input);
    if (value.summary === 'list') return t('factory.audit.listCount', { count: value.count });
    if (value.summary === 'object') return t('factory.audit.fieldCount', { count: value.count });
    return value.preview ?? t('factory.audit.textLength', { count: value.count });
  }

  /** Whether a side of a change has nothing to show — a field that was unset. */
  protected isEmpty(input: unknown): boolean {
    return input === null || input === undefined || input === '';
  }

  /** The exact stamp, for the tooltip behind "two hours ago". */
  protected stamp(value: string | Date | undefined): string {
    if (!value) return '';
    const date = new Date(value);
    const pad = (part: number) => String(part).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  /** The fields shown on the row; the rest are behind the details. */
  protected shown(row: AuditLogRow) {
    return (row.changes ?? []).slice(0, INLINE_CHANGES);
  }

  protected hiddenCount(row: AuditLogRow): number {
    return Math.max(0, (row.changes ?? []).length - INLINE_CHANGES);
  }

  /**
   * The entry in full — and, with `focus`, opened on the record's own history.
   *
   * One modal for both because they are one question asked at two depths: what
   * happened here, and what else has happened to this record.
   */
  protected open(row: AuditLogRow, focus?: 'history'): void {
    this.modalService.open(AuditEntryModal, { data: { entry: row, focus } }, 'top');
  }
}
