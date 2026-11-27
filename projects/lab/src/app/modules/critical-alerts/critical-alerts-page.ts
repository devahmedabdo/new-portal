import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ModalService, provideModal } from '@space/ui-modal';
import { Btn, Option, Select } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { ALERT_STATUSES } from '../../core/models/lis.enums';
import { PERM } from '../../core/permissions/perm-keys';
import { SystemInitService } from '../../core/system/system-init.service';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { CriticalAlertsApi } from '../results/data-access/results.api';
import { CriticalAlertRow } from '../results/data-access/results.models';
import { AcknowledgeAlertModal } from './acknowledge-alert-modal';
import { onLabChanges } from '../../core/realtime/live-changes';

/**
 * Critical alerts (`/critical-alerts`) — API guide section 5.7.
 *
 * This list is the CAP / ISO 15189 audit trail: proof that the lab notified
 * someone about a life-threatening value, when, by whom and through which
 * channel. A pending alert can be acknowledged (someone was reached) or marked
 * failed (nobody could be reached, with a mandatory note); both are one-way.
 */
@Component({
  selector: 'app-critical-alerts-page',
  templateUrl: './critical-alerts-page.html',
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
    HasPermDirective,
    LocalizedPipe,
    DatePipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<CriticalAlertRow>({
      fetch: (query) => inject(CriticalAlertsApi).list(query),

      headerKeys: [
        { key: 'patient', labelKey: 'lis.alerts.fields.patient', fixed: true },
        { key: 'parameter', labelKey: 'lis.alerts.fields.parameter' },
        { key: 'value', labelKey: 'lis.alerts.fields.value' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'receivedBy', labelKey: 'lis.alerts.fields.receivedBy', hideable: true },
        { key: 'createdAt', labelKey: 'lis.alerts.fields.raisedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions' },
      ],

      limiter: true,
      filter: { active: true, columns: ['status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.alerts.emptyTitle',
          descriptionKey: 'lis.alerts.emptyHint',
        },
        filtered: {
          titleKey: 'lis.alerts.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class CriticalAlertsPage {
  protected readonly PERM = PERM;
  protected readonly statuses = ALERT_STATUSES;

  private readonly store = injectDataTable<CriticalAlertRow>();
  /** A critical value entered, or an alert handled, on another PC: the list follows. */
  private readonly live = onLabChanges(['alerts', 'results'], () => this.store.revalidate());
  private readonly modalService = inject(ModalService);
  private readonly system = inject(SystemInitService);

  /** Only a pending alert can still be acknowledged or marked failed. */
  protected isPending(alert: CriticalAlertRow): boolean {
    return alert.status === 'pending';
  }

  /** Who reported a handled alert — the member of staff, by name, else by username; null if unknown. */
  protected reporter(alert: CriticalAlertRow): { ar: string; en: string } | string | null {
    const by = alert.acknowledgedBy;
    if (!by || typeof by === 'string') return null;
    return by.name ?? by.username ?? null;
  }

  /** The embedded name for a populated reference, or a dash. */
  protected nameOf(value: unknown): { ar: string; en: string } | null {
    if (!value || typeof value === 'string') return null;
    return (value as { name?: { ar: string; en: string } }).name ?? null;
  }

  protected act(alert: CriticalAlertRow, mode: 'acknowledge' | 'fail', event: Event): void {
    event.stopPropagation();
    this.modalService
      .open(AcknowledgeAlertModal, { data: { alert, mode } }, 'top')
      .closed.subscribe((done) => {
        if (!done) return;
        this.store.revalidate();
        // The badge in the chrome counts pending alerts — drop this one.
        this.system.removeAlert(alert._id);
      });
  }
}
