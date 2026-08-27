import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space-core-http';
import { Alert, BreadcrumbProvider, Btn, Card, Loading, Option, SaControl, Select, Selection, ToastService } from '@space-ui/ui';

import { ActivityEntry, ActivityLog } from '../../shared/activity-log/activity-log';
import { TicketBadge } from './components/ticket-badge';
import { TicketsApi } from './data-access/tickets.api';
import {
  TICKET_LOG_TYPE,
  TICKET_PRIORITY,
  TICKET_STATUS,
  TicketDetail,
  TicketLog,
} from './data-access/tickets.models';

/**
 * One ticket (`/tickets/:uuid`) — summary, activity timeline, and the single
 * form that comments on it and/or changes its state.
 *
 * The API has one endpoint for all of that (`POST tickets/comment/{uuid}`) and
 * answers with the log entries the change produced, so the timeline is appended
 * to rather than refetched. `comment` is required for every variant, which is
 * why the form has one submit rather than four separate actions.
 */
@Component({
  selector: 'app-ticket-detail-page',
  templateUrl: './ticket-detail-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    DatePipe,
    Card,
    Btn,
    Alert,
    Loading,
    SaControl,
    Select,
    Option,
    Selection,
    TicketBadge,
    ActivityLog,
  ],
})
export class TicketDetailPage {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(TicketsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly breadcrumb = inject(BreadcrumbProvider);

  private readonly uuid = this.route.snapshot.paramMap.get('uuid') ?? '';

  protected readonly ticket = signal<TicketDetail | null>(null);
  protected readonly logs = signal<TicketLog[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saving = signal(false);

  /** The API's enums, in display order, for the two static selects. */
  protected readonly statuses = Object.values(TICKET_STATUS);
  protected readonly priorities = Object.values(TICKET_PRIORITY);
  protected readonly LOG_TYPE = TICKET_LOG_TYPE;

  protected readonly assigneeNames = computed(() =>
    (this.ticket()?.assignee ?? []).map((a) => a.name).join(', '),
  );

  /**
   * The timeline, in the shape the shared log renders. The heading still comes
   * from the entry's `type` (the API sends a number, not a label), but the icon
   * and colour now ride on `style` from the server.
   */
  protected readonly entries = computed<ActivityEntry[]>(() =>
    this.logs().map((log) => ({
      title: this.transloco.translate(`hd.tickets.logType.${log.type}`),
      body: log.comment,
      author: log.creator?.name ?? null,
      at: log.creator?.created_at ?? null,
      style: log.style ?? null,
    })),
  );

  protected readonly form = this.fb.group({
    comment: this.fb.control('', Validators.required),
    // Left null when the agent is only commenting — the field is then omitted
    // from the payload entirely rather than sent as a falsy value.
    status: this.fb.control<number | null>(null),
    priority: this.fb.control<number | null>(null),
    assignee: this.fb.control<number[]>([]),
    notify_customer: this.fb.control(false),
  });

  constructor() {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.loadError.set(null);

    this.api
      .get(this.uuid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (ticket) => {
          this.ticket.set(ticket);
          this.logs.set(ticket.comments ?? []);
          this.loading.set(false);
          // Names the trailing crumb, which the <h1> reads from too.
          this.breadcrumb.dynamicLabel.set(`#${ticket.id}`);
        },
        error: (error: unknown) => {
          this.loading.set(false);
          this.loadError.set(
            (error instanceof ApiError && error.message) ||
              this.transloco.translate('errors.generic'),
          );
        },
      });
  }

  protected submit(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { comment, status, priority, assignee, notify_customer } = this.form.getRawValue();

    this.saving.set(true);
    this.api
      .update(this.uuid, {
        comment,
        ...(status != null ? { status: status as never } : {}),
        ...(priority != null ? { priority: priority as never } : {}),
        ...(assignee.length ? { assignee } : {}),
        notify_customer,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (entries) => {
          this.saving.set(false);
          // The response IS the new timeline tail, so append rather than refetch.
          this.logs.update((current) => [...current, ...(entries ?? [])]);
          this.form.reset({ comment: '', status: null, priority: null, assignee: [], notify_customer: false });
          this.toaster.show({
            message: this.transloco.translate('hd.tickets.commentAdded'),
            icon: 'circle-check',
            type: 'success',
          });
        },
        // The error interceptor already toasted; 422 lands on the fields.
        error: () => this.saving.set(false),
      });
  }
}
