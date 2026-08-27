import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ComponentType } from '@angular/cdk/portal';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space-core-http';
import { BreadcrumbProvider } from '@space-ui/ui';
import { ModalService, provideModal } from '@space-ui/modal';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Datepicker,
  Icon,
  Loading,
  Option,
  Mention,
  SaControl,
  Select,
  MenuItem,
  PageHeadActions,
  Popup,
  Tab,
  TabContent,
  Tabs,
  ToastService,
  Tone,
} from '@space-ui/ui';

import { ActivityEntry, ActivityLog } from '../../shared/activity-log/activity-log';
import { BillsTab } from './tabs/bills-tab';
import { FollowUpModal } from './components/follow-up-modal';
import { FranchiseModal } from './components/franchise-modal';
import { OpenTicketModal } from './components/open-ticket-modal';
import { RenewModal } from './components/renew-modal';
import {
  AccountManagerModal,
  AccountManagerResult,
} from './components/account-manager-modal';
import { ClientInfoTab } from './tabs/client-info-tab';
import { ServicesTab } from './tabs/services-tab';
import { SubscriptionTab } from './tabs/subscription-tab';
import { CustomerSuccessApi } from './data-access/customer-success.api';
import { HdPagination, Id } from '../../core/models/hd.models';
import {
  CS_LOG_STYLE,
  CS_LOG_TYPE,
  CS_PERIODIC_STATUS,
  CS_TASK_TYPES,
  CsClientDetail,
  CsLogEntry,
} from './data-access/customer-success.models';

/**
 * Client 360 (`/customer-success/:key`) — the account manager's working view.
 *
 * This is the shell plus the service log. The remaining tabs (subscription,
 * client info, services & devices, bills, actions) hang off the same aggregate;
 * see the notes at the bottom of this file for what each still needs.
 *
 * The log is the part that earns its place today: it is where every call,
 * meeting and note against the account is recorded, and it is the only tab that
 * both reads and writes on its own.
 */
@Component({
  selector: 'app-client-detail-page',
  templateUrl: './client-detail-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    DatePipe,
    Card,
    Btn,
    Badge,
    Alert,
    Loading,
    Mention,
    SaControl,
    ActivityLog,
    Icon,
    Tone,
    Select,
    Option,
    Datepicker,
    SubscriptionTab,
    ClientInfoTab,
    ServicesTab,
    BillsTab,
    Popup,
    MenuItem,
    PageHeadActions,
    Tabs,
    Tab,
    TabContent,
  ],
  providers: [...provideModal()],
})
export class ClientDetailPage {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(CustomerSuccessApi);
  private readonly route = inject(ActivatedRoute);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly breadcrumb = inject(BreadcrumbProvider);
  private readonly destroyRef = inject(DestroyRef);

  private readonly modals = inject(ModalService);
  private readonly key = this.route.snapshot.paramMap.get('key') ?? '';

  protected readonly client = signal<CsClientDetail | null>(null);
  protected readonly logs = signal<CsLogEntry[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly savingNote = signal(false);
  protected readonly endingTask = signal<number | string | null>(null);

  protected readonly noteForm = this.fb.group({
    comment: this.fb.control('', Validators.required),
  });

  /** Subscription lapsed — derived here because the API sends only the date. */
  protected readonly expired = computed(() => {
    const at = this.client()?.expire_at;
    return !!at && new Date(at).getTime() < Date.now();
  });

  /**
   * How alive the account looks, from the last sale put through it.
   *
   * Thresholds carried over from the legacy strip: a sale today or
   * yesterday is active, under ten days is slowing, beyond that is idle.
   * No signal at all is said to be unknown rather than guessed as idle —
   * a client the API sends nothing for has not been shown to be quiet.
   */
  protected readonly activity = computed(() => {
    const days = daysSince(this.client()?.extra?.sales);

    if (days === null) return { key: 'unknown', tone: 'neutral' } as const;
    if (days <= 1) return { key: 'active', tone: 'primary' } as const;
    if (days < 10) return { key: 'slowing', tone: 'warning' } as const;
    return { key: 'idle', tone: 'error' } as const;
  });

  /** How long they have been a client, in days. */
  protected readonly tenureDays = computed(() => daysSince(this.client()?.created_at));

  /**
   * The account manager's last verdict on the client, with a color.
   *
   * The six values are a judgement, not a lifecycle — "hesitant" and
   * "unsatisfied" are the ones worth catching across the card, so they carry
   * the same warning/error treatment the activity dot uses rather than being
   * left as plain text among the dates.
   */
  protected readonly periodic = computed(() => {
    const status = this.client()?.periodic_status;
    if (!status) return null;

    return { status, tone: PERIODIC_TONE[status] ?? 'neutral' } as const;
  });

  /**
   * The plan name as the client record gives it, or null.
   *
   * Kept apart from the displayed value because the renew form matches plans
   * on this string — an em-dash placeholder matches nothing and would read as
   * a plan that no longer exists.
   */
  private readonly rawPlanName = computed(() => {
    const plan = this.client()?.plan;
    const name = typeof plan === 'string' ? plan : plan?.name;
    return name?.trim() || null;
  });

  protected readonly planName = computed(() => this.rawPlanName() ?? '—');

  /**
   * Every task on the account, open and finished alike.
   *
   * This used to filter to `endable` only, which dropped a task from the
   * screen the moment it was completed — so the record of what had been done
   * for a client simply vanished. `endable` gates the end BUTTON instead,
   * which is what it means.
   */
  protected readonly tasks = computed(() => this.client()?.tasks ?? []);

  /** Still to do — the count the header leads with. */
  protected readonly openTaskCount = computed(
    () => this.tasks().filter((task) => task.endable).length,
  );

  /**
   * The log in the shape the shared timeline renders.
   *
   * Unlike tickets, this endpoint sends no `style` block, so the icon/tone
   * pairing comes from `CS_LOG_STYLE` here — the component stays server-driven
   * and the mapping lives with the types it describes.
   */
  protected readonly entries = computed<ActivityEntry[]>(() =>
    this.logs().map((log) => ({
      title: this.transloco.translate(`hd.cs.logType.${log.type}`),
      body: log.comment,
      author: log.creator?.name ?? null,
      at: log.created_at ?? log.creator?.created_at ?? null,
      style: CS_LOG_STYLE[Number(log.type)] ?? null,
    })),
  );

  constructor() {
    this.load();
  }

  /**
   * Reads the aggregate. Also used to refresh it after a write that changes
   * something the summary card shows — see `runModal`.
   *
   * `loading` stays true for a refresh as well as a first read; the template
   * decides what to do with that. With a client already on screen it dims the
   * card rather than replacing the page with a spinner.
   */
  private load(): void {
    this.loading.set(true);
    this.loadError.set(null);

    // Page one is about to be re-read, so the paging state goes back to what
    // page one means. Without this, "load more" would resume from a page no
    // longer on screen, or refuse to fetch because an earlier run hit the end.
    this.loadedLogPages.set(1);
    this.logsExhausted.set(false);

    this.api
      .detail(this.key)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (client) => {
          this.client.set(client);

          // `logs` is `{ items, pagination }` on this endpoint, but a bare
          // array is tolerated so a shape change does not blank the timeline.
          const envelope = Array.isArray(client.logs)
            ? { items: client.logs, pagination: undefined }
            : (client.logs ?? { items: [], pagination: undefined });
          this.logs.set(envelope.items ?? []);
          this.logPage.set(envelope.pagination ?? null);

          this.loading.set(false);
          this.breadcrumb.dynamicLabel.set(client.trade_name || client.name || this.key);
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

  /**
   * How a picked user is written into the note body.
   *
   * `<sa-mention>` would otherwise emit its own `<br sa_id="…">` markup. This
   * is the API's shape, and the same one `<app-mention-text>` parses when the
   * note is rendered back into the log — so a mention survives the round trip
   * instead of arriving as literal tags.
   */
  protected readonly mentionTag = (token: { id: string | number; name: string }): string =>
    `<b i="${token.id}">@${token.name}</b>`;

  // ----- account manager -------------------------------------------------------

  /**
   * Reassign the account manager.
   *
   * A modal, not an inline field: the summary card is a read-only glance and
   * a combobox appearing inside it shifted the rows around on every click.
   *
   * The response is the log entry the change produced, so it goes onto the
   * timeline the same way a note does — a reassignment is an event in the
   * client’s history, not a silent field edit.
   */
  protected assignManager(): void {
    const client = this.client();
    if (!client) return;

    this.modals
      .open(
        AccountManagerModal,
        { data: { registerUuid: client.register_uuid, current: client.accountant } },
        'top',
      )
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((closed) => {
        const result = closed as AccountManagerResult | null;
        if (!result) return;

        this.client.update((current) =>
          current ? { ...current, accountant: { id: result.id, name: result.name } } : current,
        );
        if (result.entry) this.logs.update((logs) => [result.entry as CsLogEntry, ...logs]);
      });
  }
  protected addNote(): void {
    const client = this.client();
    if (!client || this.savingNote()) return;
    if (this.noteForm.invalid) {
      this.noteForm.markAllAsTouched();
      return;
    }

    this.savingNote.set(true);
    this.api
      .addNote({ register_id: client.register_id, comment: this.noteForm.getRawValue().comment })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (entry) => {
          this.savingNote.set(false);
          this.noteForm.reset({ comment: '' });
          // The response is the created entry, so prepend rather than refetch.
          this.logs.update((current) => [
            entry ?? { id: Date.now(), type: CS_LOG_TYPE.note, comment: null },
            ...current,
          ]);
          this.toaster.show({
            message: this.transloco.translate('hd.cs.noteAdded'),
            icon: 'circle-check',
            type: 'success',
          });
        },
        error: () => this.savingNote.set(false),
      });
  }

  /**
   * A tab did something the log records.
   *
   * Every mutation on this aggregate answers with the log entry it produced,
   * so the timeline stays current without refetching the whole client — and
   * the operator sees their own action land.
   */
  /**
   * Pagination for the log, seeded from the aggregate's first page.
   *
   * The "show more" button is derived from it exactly as the legacy did:
   * `current * per < total`. That single condition covers both halves of the
   * behaviour — the button never appears when the first page already holds
   * everything, and it disappears once the last page has been pulled in.
   */
  protected readonly logPage = signal<HdPagination | null>(null);
  protected readonly loadingMore = signal(false);

  /** How many pages of log are on screen. The aggregate is page one. */
  private readonly loadedLogPages = signal(1);

  /**
   * Set once a fetch comes back with nothing left.
   *
   * This is how the end is found when the server never says how long the log
   * is: an empty page is the answer, and it is remembered so the button does
   * not invite the same dead request again.
   */
  private readonly logsExhausted = signal(false);

  /**
   * Whether to offer more log.
   *
   * When the aggregate returned pagination this is the legacy condition,
   * `current * per < total`. When it did not — which is the usual case, the
   * client payload carries the first entries and no counts — the button is
   * offered anyway: pressing it is what discovers whether page two exists.
   * Guessing "no more" from missing information hid the button on clients
   * with hundreds of entries; guessing "maybe" costs one request that the
   * user asked for, and the answer is kept.
   */
  protected readonly hasMoreLogs = computed(() => {
    if (this.logsExhausted()) return false;

    const page = this.logPage();
    if (page) return page.current * page.per < page.total;

    return this.logs().length > 0;
  });

  protected readonly enteringAccount = signal(false);
  protected readonly addingTask = signal(false);

  protected readonly taskTypes = CS_TASK_TYPES;

  protected readonly taskForm = this.fb.group({
    type: this.fb.control<number>(CS_LOG_TYPE.call, Validators.required),
    comment: this.fb.control('', Validators.required),
    created_at: this.fb.control<string | null>(null, Validators.required),
  });

  /** A task whose due date has passed, so the list can say so. */
  protected isOverdue(task: CsLogEntry): boolean {
    const due = task.created_at;
    return !!due && new Date(due).getTime() < Date.now();
  }

  protected taskStyle(task: CsLogEntry): { icon: string; color: string } {
    return CS_LOG_STYLE[Number(task.type)] ?? { icon: 'file', color: 'neutral' };
  }


  /**
   * Pulls the next page and appends it — the log reads newest-first.
   *
   * The page number is counted here rather than read off the pagination,
   * because there may not be any: this has to work from a first page that
   * arrived inside the client aggregate with no counts attached.
   */
  protected loadMoreLogs(): void {
    const client = this.client();
    if (!client || this.loadingMore() || this.logsExhausted()) return;

    const next = (this.logPage()?.current ?? this.loadedLogPages()) + 1;
    this.loadingMore.set(true);

    this.api
      .logs(client.register_id, { page: next })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.loadingMore.set(false);

          const items = result.items ?? [];
          this.logs.update((current) => [...current, ...items]);
          this.loadedLogPages.set(next);

          if (result.pagination?.mode === 'full') {
            this.logPage.set({
              current: result.pagination.current,
              per: result.pagination.per,
              total: result.pagination.total,
            });
          }

          // Nothing came back, so that was the end — whatever was or was not
          // said about totals.
          if (!items.length) this.logsExhausted.set(true);
        },
        error: () => this.loadingMore.set(false),
      });
  }

  /**
   * Opens the client's own dashboard in a new tab.
   *
   * The window is opened from inside the subscribe, which a popup blocker can
   * reject because it is no longer in the click's call stack. That is accepted:
   * the alternative is opening a blank tab before the request and leaving it
   * stranded when the request fails, which is worse for the common case.
   */
  protected enterAccount(): void {
    const client = this.client();
    if (!client || this.enteringAccount()) return;

    this.enteringAccount.set(true);
    this.api
      .requestAccess(client.register_uuid)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (grant) => {
          this.enteringAccount.set(false);
          if (grant?.url) window.open(grant.url, '_blank', 'noopener');
        },
        error: (error: unknown) => {
          this.enteringAccount.set(false);
          // 409 is not a fault: the client simply has support access switched
          // off, and saying so is more use than a generic failure.
          const conflict = error instanceof ApiError && error.status === 409;
          this.toaster.show({
            message: this.transloco.translate(
              conflict ? 'hd.cs.accessDisabled' : 'errors.generic',
            ),
            icon: 'circle-error',
            type: 'error',
          });
        },
      });
  }

  protected addTask(): void {
    const client = this.client();
    if (!client || this.addingTask()) return;
    if (this.taskForm.invalid) {
      this.taskForm.markAllAsTouched();
      return;
    }

    const value = this.taskForm.getRawValue();
    this.addingTask.set(true);

    this.api
      .addTask({
        register_id: client.register_id,
        type: value.type,
        comment: value.comment,
        created_at: value.created_at,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (task) => {
          this.addingTask.set(false);
          this.taskForm.reset({ type: CS_LOG_TYPE.call, comment: '', created_at: null });
          // The response is the created task, so it goes straight onto the
          // open list rather than costing a refetch of the whole aggregate.
          if (task) {
            this.client.update((current) =>
              current ? { ...current, tasks: [task, ...(current.tasks ?? [])] } : current,
            );
          }
          this.toaster.show({
            message: this.transloco.translate('hd.cs.taskAdded'),
            icon: 'circle-check',
            type: 'success',
          });
        },
        error: () => this.addingTask.set(false),
      });
  }

  /**
   * Runs one of the client's one-off operations.
   *
   * Each is its own dialog rather than a tab: they are things you do TO the
   * client and then leave, not a view of it. Every one answers with the log
   * entry it produced, so the timeline updates without refetching.
   */
  protected openRenew(grace = false): void {
    const client = this.client();
    if (!client) return;

    // Reloaded: a renewal moves `expire_at`, and with it the expiry badge,
    // the grace shortcut and the plan on the card.
    this.runModal(
      RenewModal,
      {
        registerId: client.register_id,
        registerUuid: client.register_uuid,
        expireAt: client.expire_at ?? null,
        planName: this.rawPlanName(),
        grace,
      },
      { reload: true },
    );
  }

  protected openTicket(): void {
    const client = this.client();
    if (!client) return;
    this.runModal(OpenTicketModal, { registerUuid: client.register_uuid });
  }

  protected openFranchise(): void {
    const client = this.client();
    if (!client) return;
    this.runModal(FranchiseModal, { registerUuid: client.register_uuid });
  }

  protected openFollowUp(): void {
    const client = this.client();
    if (!client) return;

    // Reloaded: a follow-up writes `periodic_status` and `periodic_at`, both
    // of which the card shows.
    this.runModal(FollowUpModal, { registerId: client.register_id }, { reload: true });
  }

  /**
   * Opens a dialog and folds whatever it hands back into the page.
   *
   * Most writes only add a log entry, which is cheap to splice in. A few
   * change what the summary card itself reads — a renewal moves the expiry
   * and the plan, a follow-up sets the periodic verdict and its date — and
   * those cannot be derived from the returned entry, so `reload` re-reads the
   * aggregate instead. The entry is not prepended in that case: the fresh
   * read already contains it, and doing both would show it twice.
   */
  private runModal(
    component: ComponentType<unknown>,
    data: unknown,
    options: { reload?: boolean } = {},
  ): void {
    this.modals
      .open(component, { data }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        // A dismissed dialog closes with nothing; there is no write to fold in.
        if (!result) return;

        if (options.reload) {
          this.load();
          return;
        }

        // `true` means "it worked but produced no entry"; anything else is one.
        if (result !== true) this.prependLog(result as CsLogEntry);
      });
  }

  /**
   * A lapsed client whose expiry is within the last three days can be given a
   * short grace window instead of a full renewal.
   */
  protected readonly canGrace = computed(() => {
    const at = this.client()?.expire_at;
    if (!at || !this.expired()) return false;
    const daysLapsed = (Date.now() - new Date(at).getTime()) / 86_400_000;
    return daysLapsed <= GRACE_WINDOW_DAYS;
  });

  protected prependLog(entry: CsLogEntry): void {
    this.logs.update((current) => [entry, ...current]);
  }

  protected endTask(task: CsLogEntry): void {
    if (this.endingTask() !== null) return;
    this.endingTask.set(task.id);

    this.api
      .endTask(task.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.endingTask.set(null);
          /*
           * Mark it done, do not remove it. The list shows finished tasks as
           * well as open ones, so dropping the row here would make a task
           * disappear the moment it was completed — which is exactly what
           * the open-only filter used to do.
           */
          this.client.update((current) =>
            current
              ? {
                  ...current,
                  tasks: (current.tasks ?? []).map((t) =>
                    t.id === task.id ? { ...t, endable: false } : t,
                  ),
                }
              : current,
          );
          this.toaster.show({
            message: this.transloco.translate('hd.cs.taskEnded'),
            icon: 'circle-check',
            type: 'success',
          });
        },
        error: () => this.endingTask.set(null),
      });
  }
}

/**
 * A color per periodic verdict, sharing the activity dot's palette.
 *
 * Keyed off `CS_PERIODIC_STATUS` rather than bare numbers, so a renumbering
 * on the API surfaces as a missing key here instead of silently repainting
 * the card with someone else's verdict.
 */
const PERIODIC_TONE: Record<number, 'neutral' | 'success' | 'warning' | 'error'> = {
  [CS_PERIODIC_STATUS.unknown]: 'neutral',
  [CS_PERIODIC_STATUS.verySatisfied]: 'success',
  [CS_PERIODIC_STATUS.hesitant]: 'warning',
  [CS_PERIODIC_STATUS.unsatisfied]: 'error',
  [CS_PERIODIC_STATUS.paused]: 'warning',
  [CS_PERIODIC_STATUS.churned]: 'error',
};

/** How long after expiry a short grace extension can still be granted. */
const GRACE_WINDOW_DAYS = 3;

/** Whole days between then and now, or `null` when there is no date. */
function daysSince(value: string | null | undefined): number | null {
  if (!value) return null;
  const at = new Date(value).getTime();
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.floor((Date.now() - at) / 86_400_000));
}
