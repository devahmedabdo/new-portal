import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Alert, Badge, Btn, Card, Icon, Kpi, Loading, MenuItem, Popup, ToastService } from '@space/ui';
import { EMPTY, Subject, catchError, concatMap, finalize, forkJoin, from, switchMap, toArray } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { FEATURE, FeaturesService } from '../../../core/system/features.service';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TubeChips } from '../../../shared/tube-chips/tube-chips';
import { ResultsApi } from '../../results/data-access/results.api';
import { ResultEntryModal } from '../../results/result-entry-modal';
import { WhatsappResultSender } from '../../whatsapp/send/whatsapp-result-sender';
import { resultSendMode } from '../../whatsapp/send/whatsapp-send.helpers';
import { AddTestsModal, AddTestsModalData } from '../modals/add-tests-modal';
import { CollectSamplesModal, CollectSamplesModalData } from '../modals/collect-samples-modal';
import { sampleGroups } from '../data-access/sample-groups';
import { readingCounts, verifiableResultId, visitProgress } from '../data-access/visit-progress';
import { VisitsApi } from '../data-access/visits.api';
import {
  VisitItem,
  VisitRow,
  canAddTests,
  canCancelVisit,
  canCollect,
  canEnterResult,
  canRemoveTest,
  deriveVisitStatus,
  isVisitCancelled,
  visitPatient,
} from '../data-access/visits.models';
import { SampleLabelPrinter } from '../labels/sample-label-printer';

/** One entry of the visit's actions menu. */
export interface VisitAction {
  key: 'collect' | 'verifyAll' | 'addTests' | 'edit' | 'report' | 'whatsapp' | 'labels' | 'refresh' | 'cancel';
  icon: string;
  /** A translation key; `params` fills it. */
  label: string;
  params?: Record<string, unknown>;
  /** Cancelling the visit — set apart, and drawn in the error colour. */
  danger?: boolean;
}

/**
 * The open visit, beside the visits list — where the lab works a visit through.
 *
 * Samples are collected for the VISIT: one action draws every pending tube at
 * once, grouped by container, under the visit's barcode — its code. Tube labels
 * (one per container, with its tests' codes) print from there where this
 * computer has a barcode printer, or on demand from "print labels".
 *
 * Everything after that happens on the visit's ITEMS, one per test, each offered
 * only at the step it is waiting on: enter or amend the result once the sample
 * is in, and sign it off once entered. "Verify all" signs every entered result in
 * one go; there is no bulk endpoint, so it is one request per result.
 *
 * Picking another visit cancels the load in flight, so a slow answer for the
 * previous visit can never land on this one. After any write the panel reloads
 * in place (keeping what is on screen until the new data arrives) and emits
 * `changed`, because the list beside it shows a status derived from these items.
 */
@Component({
  selector: 'app-visit-workspace',
  templateUrl: './visit-workspace.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Card,
    Alert,
    Btn,
    Popup,
    MenuItem,
    Icon,
    Kpi,
    Badge,
    Loading,
    HasPermDirective,
    LocalizedPipe,
    DatePipe,
    MoneyPipe,
    StatusBadge,
    TubeChips,
  ],
})
export class VisitWorkspace {
  /** The visit to work on; null shows the "pick a visit" state. */
  readonly visitId = input<ObjectId | null>(null);
  /** A test moved on, so the list's status badge for this visit is stale. */
  readonly changed = output<void>();
  /** Narrow screens, where only one side shows: back to the list. */
  readonly back = output<void>();

  protected readonly PERM = PERM;
  protected readonly canAddTests = canAddTests;
  protected readonly canEnterResult = canEnterResult;
  protected readonly verifiableResultId = verifiableResultId;
  protected readonly readingCounts = readingCounts;
  protected readonly canRemoveTest = canRemoveTest;

  private readonly visitsApi = inject(VisitsApi);
  private readonly resultsApi = inject(ResultsApi);
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly labels = inject(SampleLabelPrinter);
  private readonly permissions = inject(PermissionsService);
  private readonly features = inject(FeaturesService);
  private readonly whatsapp = inject(WhatsappResultSender);
  private readonly langService = inject(LangService);
  private readonly router = inject(Router);

  protected readonly visit = signal<VisitRow | null>(null);
  protected readonly items = signal<VisitItem[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly patient = computed(() => visitPatient(this.visit()));
  /**
   * Cancelled — the one status the items cannot derive. Nothing more is done
   * on such a visit, so every step it would otherwise offer is withdrawn.
   */
  protected readonly cancelled = computed(() => isVisitCancelled(this.visit()));
  /** Derived from the items exactly as the backend derives it — unless cancelled. */
  protected readonly status = computed(() => (this.cancelled() ? 'cancelled' : deriveVisitStatus(this.items())));
  protected readonly progress = computed(() => visitProgress(this.items()));
  /** Entered and not yet signed off — what "verify all" signs. */
  protected readonly verifiable = computed(() =>
    this.cancelled() ? [] : this.items().flatMap((item) => verifiableResultId(item) ?? []),
  );
  /** Tests still waiting for their sample — what "collect samples" draws. */
  protected readonly pendingCount = computed(() => (this.cancelled() ? 0 : this.items().filter(canCollect).length));
  /** No result entered yet, and not cancelled — the server also wants no payment standing. */
  protected readonly canCancel = computed(() => canCancelVisit(this.visit(), this.items()));
  /**
   * Who cancelled it, when `cancelledBy` arrived populated: their name in the
   * page's language — `name` is `{ ar, en }`, never a string — else their username.
   */
  protected readonly cancelledBy = computed(() => {
    const by = this.visit()?.cancelledBy;
    if (!by || typeof by === 'string') return null;
    const name = by.name ? localize(by.name, this.langService.lang() as 'ar' | 'en') : '';
    return name || by.username || null;
  });

  /** Send on WhatsApp: the plan's feature AND `whatsapp:create` — the server re-checks both. */
  protected readonly canSendWhatsapp = computed(
    () => this.features.has(FEATURE.whatsapp) && this.permissions.has(PERM.whatsappCreate),
  );
  /**
   * The status the send rule reads: `cancelled` and `delivered` are the
   * server's to say — the items cannot derive them — and otherwise the status
   * the panel shows.
   */
  private readonly whatsappStatus = computed(() => {
    const stored = this.visit()?.status;
    return stored === 'cancelled' || stored === 'delivered' ? stored : this.status();
  });
  /** ready · confirm · hidden (FRONTEND.md §3). */
  protected readonly whatsappMode = computed(() => resultSendMode(this.whatsappStatus()));

  /**
   * Everything the visit can do next, as ONE menu instead of a row of buttons:
   * groups of actions — the work, what prints or goes out, the visit itself,
   * and cancelling it apart at the bottom — each offered under exactly the
   * conditions its button used to show under, permission included. A group
   * with nothing in it is left out, so a divider never sits between nothing.
   */
  protected readonly actionGroups = computed<VisitAction[][]>(() => {
    const visit = this.visit();
    if (!visit) return [];
    const can = (perm: string) => this.permissions.has(perm);
    const cancelled = this.cancelled();
    const pending = this.pendingCount();
    const verifiable = this.verifiable().length;
    const editable = canAddTests(visit) && can(PERM.visitsUpdate);
    const signed = this.progress().verified > 0;

    const work: (VisitAction | false)[] = [
      pending > 0 && can(PERM.visitsUpdate) && { key: 'collect', icon: 'check-mark', label: 'lis.visits.collectSamples.action', params: { count: pending } },
      verifiable > 0 && can(PERM.resultsUpdate) && { key: 'verifyAll', icon: 'double-check', label: 'lis.visits.workspace.verifyAll', params: { count: verifiable } },
      editable && { key: 'addTests', icon: 'plus', label: 'lis.visits.addTests.action' },
      editable && { key: 'edit', icon: 'edit', label: 'common.edit' },
    ];
    const output: (VisitAction | false)[] = [
      // The report prints verified results only; with none it has nothing to show.
      signed && can(PERM.labReportsView) && { key: 'report', icon: 'print', label: 'common.print' },
      signed && this.canSendWhatsapp() && this.whatsappMode() !== 'hidden' && { key: 'whatsapp', icon: 'whatsapp', label: 'lis.whatsapp.send.action' },
      // One label per container, with its tests' codes — for a desk with a barcode printer.
      this.items().length > 0 && !cancelled && { key: 'labels', icon: 'qr-code', label: 'lis.visits.labels.print' },
    ];
    const itself: VisitAction[] = [{ key: 'refresh', icon: 'reload', label: 'lis.visits.workspace.refresh' }];
    const danger: (VisitAction | false)[] = [
      this.canCancel() && can(PERM.visitsCancel) && { key: 'cancel', icon: 'unavailable', label: 'lis.visits.cancel.action', danger: true },
    ];

    return [work, output, itself, danger]
      .map((group) => group.filter((action): action is VisitAction => !!action))
      .filter((group) => group.length > 0);
  });

  /** One menu item, chosen: the same work its button used to start. */
  protected run(action: VisitAction, visit: VisitRow): void {
    switch (action.key) {
      case 'collect': return this.collectSamples(visit);
      case 'verifyAll': return this.verifyAll();
      case 'addTests': return this.addTests(visit);
      case 'edit': void this.router.navigate(['/visits', visit._id, 'edit']); return;
      case 'report': void this.router.navigate(['/reports/visits', visit._id]); return;
      case 'whatsapp': return this.sendWhatsapp(visit);
      case 'labels': return this.printLabels(visit);
      case 'refresh': return this.refresh();
      case 'cancel': return this.cancelVisit(visit);
    }
  }

  /** `null` clears the panel and cancels whatever is loading. */
  private readonly load$ = new Subject<{ id: ObjectId; keep: boolean } | null>();

  constructor() {
    this.load$
      .pipe(
        switchMap((request) => {
          this.error.set(null);
          if (!request) {
            this.visit.set(null);
            this.items.set([]);
            this.loading.set(false);
            return EMPTY;
          }
          if (!request.keep) {
            this.visit.set(null);
            this.items.set([]);
          }
          this.loading.set(true);
          return forkJoin({
            visit: this.visitsApi.get(request.id),
            items: this.visitsApi.items(request.id),
          }).pipe(
            catchError((error: unknown) => {
              this.error.set(this.messageOf(error));
              return EMPTY;
            }),
            finalize(() => this.loading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ visit, items }) => {
        this.visit.set(visit);
        this.items.set(items ?? []);
      });

    effect(() => {
      const id = this.visitId();
      untracked(() => this.load$.next(id ? { id, keep: false } : null));
    });
  }

  /** Reload in place, keeping the current data on screen meanwhile. */
  protected refresh(): void {
    const id = this.visitId();
    if (id) this.load$.next({ id, keep: true });
  }

  /** More tests on this visit — priced, and its invoice re-priced, server-side. */
  protected addTests(visit: VisitRow): void {
    const data: AddTestsModalData = {
      visitId: visit._id,
      visitCode: visit.code,
      existingTestIds: this.items().map((item) => item.test._id),
    };
    this.modalService
      .open(AddTestsModal, { data }, 'top')
      .closed.subscribe((added) => {
        if (added) this.afterChange();
      });
  }

  /**
   * Collect the visit's samples — every pending tube at once, one row per
   * container. Labels print from the dialog where this computer prints them.
   */
  protected collectSamples(visit: VisitRow): void {
    const data: CollectSamplesModalData = { visit, items: this.items() };
    this.modalService
      .open(CollectSamplesModal, { data }, 'top')
      .closed.subscribe((collected) => {
        if (collected) this.afterChange();
      });
  }

  /**
   * One label per container for every test on the visit — to reprint a label,
   * or to label tubes before they are drawn. It changes nothing, so seeing the
   * visit is all it needs.
   */
  protected printLabels(visit: VisitRow): void {
    this.labels.print(visit, sampleGroups(this.items()));
  }

  /**
   * One label for one test.
   *
   * What a test added to a visit whose tubes are already in the rack needs: a
   * label naming that analysis, on the visit's own barcode, so it can go to the
   * bench without drawing a second sample.
   */
  protected printTestLabel(visit: VisitRow, item: VisitItem): void {
    const group = sampleGroups(this.items()).find((candidate) =>
      candidate.items.some((row) => row._id === item._id),
    );
    if (group) this.labels.printTest(visit, group, item);
  }

  /**
   * Take a test off the visit while nothing has been read from it — no result,
   * not the last one; a drawn sample is no bar. The invoice is re-priced
   * server-side; a refusal (a result entered meanwhile, more paid than the visit
   * would then cost) stays in the dialog.
   */
  protected removeTest(item: VisitItem): void {
    const visitId = this.visitId();
    if (!visitId) return;
    void this.confirm
      .ask({
        titleKey: 'lis.visits.removeTest.title',
        messageKey: 'lis.visits.removeTest.message',
        color: 'error',
        action: () => this.visitsApi.removeTest(visitId, item._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toast('lis.visits.removeTest.done');
        this.afterChange();
      });
  }

  /**
   * Whether a click on the row itself opens its result — the same two
   * conditions the row's own button shows under, so the row never offers what
   * the button would not.
   */
  protected rowOpensResult(item: VisitItem): boolean {
    return !this.cancelled() && canEnterResult(item) && this.permissions.has(PERM.resultsCreate);
  }

  protected rowClicked(item: VisitItem): void {
    if (this.rowOpensResult(item)) this.enterResult(item);
  }

  /** Enter or amend the results for one test. */
  protected enterResult(item: VisitItem): void {
    this.modalService
      .open(ResultEntryModal, { data: { item } }, 'top')
      .closed.subscribe((saved) => {
        if (saved) this.afterChange();
      });
  }

  /** Supervisor sign-off for one test's result. */
  protected verify(item: VisitItem): void {
    const resultId = verifiableResultId(item);
    if (!resultId) return;

    void this.confirm
      .ask({
        titleKey: 'lis.results.verifyTitle',
        messageKey: 'lis.results.verifyMessage',
        color: 'success',
        action: () => this.resultsApi.verify(resultId),
      })
      .then((ok) => {
        if (!ok) return;
        this.toast('lis.results.verified');
        this.afterChange();
      });
  }

  /**
   * Signs off every entered result on the visit. One request at a time, so a
   * refusal stops the run where it happened and the dialog shows why; the panel
   * reloads either way, because the results before the refusal were signed.
   */
  protected verifyAll(): void {
    const ids = this.verifiable();
    if (!ids.length) return;

    let attempted = false;
    void this.confirm
      .ask({
        titleKey: 'lis.visits.workspace.verifyAllTitle',
        messageKey: 'lis.visits.workspace.verifyAllMessage',
        color: 'success',
        action: () => {
          attempted = true;
          return from(ids).pipe(
            concatMap((id) => this.resultsApi.verify(id)),
            toArray(),
          );
        },
      })
      .then((ok) => {
        if (ok) this.toast('lis.visits.workspace.verifiedAll', { count: ids.length });
        if (attempted) this.afterChange();
      });
  }

  /**
   * The visit's result on WhatsApp: the report is read the way Export PDF reads
   * it, and asked about first when not every result is signed off.
   */
  protected sendWhatsapp(visit: VisitRow): void {
    void this.whatsapp.open({ visitId: visit._id, visitStatus: this.whatsappStatus() });
  }

  /**
   * Cancel the visit — registered by mistake, or the patient left. The server
   * marks it and cancels its invoice; nothing is deleted. A refusal stays on the
   * dialog: payments still standing on the invoice (cancelled first, from the
   * visit's page), or a result entered meanwhile.
   */
  protected cancelVisit(visit: VisitRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.visits.cancel.title',
        messageKey: 'lis.visits.cancel.message',
        confirmKey: 'lis.visits.cancel.action',
        color: 'error',
        icon: 'unavailable',
        action: () => this.visitsApi.cancel(visit._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('lis.visits.cancel.done'),
          icon: 'unavailable',
          type: 'error',
        });
        this.afterChange();
      });
  }

  private afterChange(): void {
    this.refresh();
    this.changed.emit();
  }

  private toast(key: string, params?: Record<string, unknown>): void {
    this.toaster.show({
      message: this.transloco.translate(key, params),
      icon: 'circle-check',
      type: 'success',
    });
  }

  private messageOf(error: unknown): string {
    return error instanceof Error && error.message
      ? error.message
      : this.transloco.translate('common.loadError');
  }
}
