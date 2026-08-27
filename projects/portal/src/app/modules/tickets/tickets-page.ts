import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { DataTable, Toolbar, provideDataTable } from '@space-ui-entity';
import { Alert, Badge } from '@space-ui/ui';

import { TicketBadge } from './components/ticket-badge';
import { TicketsApi } from './data-access/tickets.api';
import { TicketRow } from './data-access/tickets.models';

/**
 * Tickets (`/tickets`) — the support queue.
 *
 * Tickets are not created here; they are opened from customer-success. So the
 * toolbar has no add button, and the row action is "read it".
 *
 * No sort UI: the legacy table offered clickable column sort that only ever
 * reordered the 25 rows of the page you were already looking at, while
 * pagination was server-side. Rather than reproduce a control that lies, sorting
 * is left out until the API accepts a sort parameter — see `hdQueryParams`.
 */
@Component({
  selector: 'app-tickets-page',
  templateUrl: './tickets-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    Toolbar,
    DataTable,
    Badge,
    TicketBadge,
  ],
  providers: [
    provideDataTable<TicketRow>({
      fetch: (query) => inject(TicketsApi).list(query),

      headerKeys: [
        { key: 'id', labelKey: 'hd.tickets.fields.code' },
        { key: 'description', labelKey: 'hd.tickets.fields.title', fixed: true },
        { key: 'priority', labelKey: 'hd.tickets.fields.priority' },
        { key: 'status', labelKey: 'hd.tickets.fields.status' },
        { key: 'createdAt', labelKey: 'hd.tickets.fields.createdAt' },
      ],

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.tickets.emptyTitle',
          descriptionKey: 'hd.tickets.emptyHint',
        },
        filtered: {
          titleKey: 'hd.tickets.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TicketsPage {
  private readonly router = inject(Router);

  protected open(row: TicketRow): void {
    void this.router.navigate(['/tickets', row.uuid]);
  }
}
