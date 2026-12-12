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
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Alert, Badge, Btn, Card, Icon, Loading, MenuItem, Popup, ToastService, TooltipDirective } from '@space/ui';
import { EMPTY, Subject, catchError, concatMap, finalize, forkJoin, from, switchMap, toArray } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { onLabChanges } from '../../../core/realtime/live-changes';
import { PERM } from '../../../core/permissions/perm-keys';
import { FEATURE, FeaturesService } from '../../../core/system/features.service';
import { DoctorTitlePipe } from '../../../shared/doctor-title/doctor-title.pipe';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TubeChips } from '../../../shared/tube-chips/tube-chips';
import { ResultsApi } from '../../results/data-access/results.api';
import { ResultEntryModal } from '@lab-shared/results';
import { provideLabResultEntry } from '../../results/data-access/lab-result-entry';
import { WhatsappResultSender } from '../../whatsapp/send/whatsapp-result-sender';
import { resultSendMode } from '../../whatsapp/send/whatsapp-send.helpers';
import { AddTestsModal, AddTestsModalData } from '../modals/add-tests-modal';
import { CollectSamplesModal, CollectSamplesModalData } from '../modals/collect-samples-modal';
import { RejectSamplesModal, RejectSamplesModalData } from '../modals/reject-samples-modal';
import { sampleGroups } from '../data-access/sample-groups';
import { readingCounts, verifiableResultId, visitProgress } from '../data-access/visit-progress';
import { VisitsApi } from '../data-access/visits.api';
import {
  SampleRejection,
  VisitItem,
  VisitRow,
  awaitingRecollection,
  canAddTests,
  canRejectSample,
  canCancelVisit,
  canCollect,
  canEnterResult,
  canRemoveTest,
  deriveVisitStatus,
  isHeldForLater,
  isVisitCancelled,
  visitPatient,
  visitPatientId,
} from '../data-access/visits.models';
import { SampleLabelPrinter } from '../labels/sample-label-printer';
import { VisitHistoryModal, VisitHistoryModalData } from '../history/visit-history-modal';
import { VisitDocumentsPrinter } from '../print/visit-documents-printer';
import { patientAge } from '../data-access/patient-age';
import { VisitSettingsService } from '../../../core/settings/visit-settings';
import { AiExplainModal, AiExplainModalData } from '../ai-explain/ai-explain-modal';
import { clinicalLines, recordedAnswers } from '../clinical-questions/clinical-summary';
import { ClinicalAnswersModal, ClinicalAnswersModalData } from '../clinical-questions/clinical-answers-modal';

/** One thing the visit can do next — a button in its place, or an entry of its menu. */
export interface VisitAction {
  key:
    | 'collect'
    | 'verifyAll'
    | 'addTests'
    | 'edit'
    | 'report'
    | 'whatsapp'
    | 'labels'
    | 'jobOrder'
    | 'aiExplain'
    | 'invoice'
    | 'history'
    | 'refresh'
    | 'cancel';
  icon: string;
  /** A translation key; `params` fills it. */
  label: string;
  params?: Record<string, unknown>;
  /** Cancelling the visit — set apart, and drawn in the error colour. */
  danger?: boolean;
}

/** A test's secondary action — an icon on a wide screen, an entry of its row's menu on a phone. */
export interface RowAction {
  key: 'amendVerified' | 'reject' | 'label' | 'collectLabel' | 'remove';
  icon: string;
  label: string;
  danger?: boolean;
}

/** One stage of the visit's progress line. */
interface ProgressSegment {
  key: 'verified' | 'awaitingVerification' | 'awaitingResult' | 'awaitingSample';
  count: number;
  /** Its share of the bar, in percent. */
  share: number;
  /** Written out in full here, so Tailwind finds the class. */
  tone: string;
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
    TooltipDirective,
    Badge,
    Loading,
    HasPermDirective,
    LocalizedPipe,
    DatePipe,
    MoneyPipe,
    DoctorTitlePipe,
    StatusBadge,
    TubeChips,
    RouterLink,
  ],
})
export class VisitWorkspace {
  /** The visit to work on; null shows the "pick a visit" state. */
  readonly visitId = input<ObjectId | null>(null);
  /** A test moved on, so the list's status badge for this visit is stale. */
  readonly changed = output<void>();
  /** Narrow screens, where only one side shows: back to the list. */
  readonly back = output<void>();

  /**
   * Another PC wrote THIS visit — or something the server could not tie to a visit (a payment): the
   * panel reloads in place, keeping what is on screen until the new data arrives. Editing happens in
   * modals, never in this panel, so there is nothing unsaved here to lose.
   */
  private readonly live = onLabChanges(['visits', 'results', 'payments'], (changes) => {
    const id = this.visitId();
    if (id && changes.some((change) => change.area === 'all' || !change.visitId || change.visitId === String(id))) this.refresh();
  });

  protected readonly PERM = PERM;
  protected readonly canAddTests = canAddTests;
  protected readonly verifiableResultId = verifiableResultId;
  protected readonly readingCounts = readingCounts;
  protected readonly awaitingRecollection = awaitingRecollection;
  protected readonly isHeldForLater = isHeldForLater;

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
  private readonly viewport = inject(ViewportService);
  private readonly documents = inject(VisitDocumentsPrinter);
  /** How the laboratory runs its visits: steps it skips, what goes out before approval. */
  protected readonly visitSettings = inject(VisitSettingsService);
  /** The laboratory draws one tube per main section (`tubePerSection`) — labels and dialogs follow it. */
  protected readonly bySection = computed(() => this.visitSettings.settings().tubePerSection);

  /** A phone: each test's secondary actions fold into one menu, so its row keeps one line of buttons. */
  protected readonly compact = this.viewport.isMobile;

  protected readonly visit = signal<VisitRow | null>(null);
  protected readonly items = signal<VisitItem[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly patient = computed(() => visitPatient(this.visit()));
  /** The patient's page, for a role that may open it. */
  protected readonly patientLink = computed(() => {
    const id = visitPatientId(this.visit());
    return id && this.permissions.has(PERM.patientsView) ? ['/patients', id] : null;
  });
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

  /**
   * Under the name: age, gender and the referring doctor — what the bench
   * reads before it enters a value. Words are the template's, from the same
   * keys the entry form says "who the intervals are for" with.
   */
  protected readonly patientFacts = computed(() => {
    const patient = this.patient();
    const visit = this.visit();
    const doctor = visit?.doctor && typeof visit.doctor !== 'string' ? visit.doctor.name : null;
    return {
      age: patientAge(patient?.dateOfBirth),
      gender: patient?.gender ?? null,
      doctor,
      // The doctor's page, for a role that may open it — a name typed before the list links nowhere.
      doctorLink:
        visit?.doctor && typeof visit.doctor !== 'string' && this.permissions.has(PERM.doctorsView)
          ? ['/doctors', visit.doctor._id]
          : null,
      // From before the doctors list: the name as it was typed.
      referring: doctor ? null : (visit?.referringDoctor ?? null),
    };
  });

  /**
   * Which branch the visit was booked at. The server sends it populated; an id
   * alone (a server from before that) is named from `/init`'s branches, and a
   * branch neither can name is left out rather than shown as an id.
   */
  protected readonly branchName = computed(() => {
    const branch = this.visit()?.branch;
    if (!branch) return null;
    if (typeof branch !== 'string') return branch.name ?? null;
    return this.features.init()?.branches?.find((known) => String(known._id) === branch)?.name ?? null;
  });

  /**
   * What reception answered to the clinical questions the visit's tests ask —
   * fasting, blood thinners, the last dose — on the visit itself, where the
   * bench reads it before it enters a value. A "no" is shown too: a glucose
   * read without knowing the patient was NOT fasting is read wrong.
   */
  protected readonly clinical = computed(() => clinicalLines(recordedAnswers(this.visit())));

  /**
   * What is still owed on the visit's invoice — said before anyone prints or
   * sends a report — to whoever handles the money. Null when there is nothing
   * to say: no invoice, a cancelled visit, or a role that sees no money.
   */
  protected readonly due = computed<{ remaining: number } | null>(() => {
    const invoice = this.visit()?.invoice;
    if (!invoice || typeof invoice === 'string' || this.cancelled()) return null;
    if (typeof invoice.remainingAmount !== 'number') return null;
    if (!this.permissions.hasAny([PERM.invoicesView, PERM.paymentsCreate])) return null;
    return { remaining: invoice.remainingAmount };
  });

  /**
   * How far the visit's tests have got, as ONE line: "3 of 5 verified", the
   * stages still waiting, and a thin bar. It replaced four stage tiles that
   * took half a phone's screen to say the same.
   */
  protected readonly progressLine = computed(() => {
    const progress = this.progress();
    const stages: Omit<ProgressSegment, 'share'>[] = [
      { key: 'verified', count: progress.verified, tone: 'bg-success-500' },
      { key: 'awaitingVerification', count: progress.awaitingVerification, tone: 'bg-primary-500' },
      { key: 'awaitingResult', count: progress.awaitingResult, tone: 'bg-secondary-500' },
      { key: 'awaitingSample', count: progress.awaitingSample, tone: 'bg-warning-500' },
    ];
    const total = stages.reduce((sum, stage) => sum + stage.count, 0);
    const segments = stages
      .filter((stage) => stage.count > 0)
      .map((stage) => ({ ...stage, share: (stage.count * 100) / total }));
    return {
      total,
      verified: progress.verified,
      segments,
      waiting: segments.filter((segment) => segment.key !== 'verified'),
    };
  });

  /**
   * Each test's secondary actions, by item id: reopening a verified result
   * (with a reason — the entry form asks for it), its tube label, and taking
   * it off the visit. On a cancelled visit, none.
   */
  protected readonly rowActions = computed(() => {
    const can = (perm: string) => this.permissions.has(perm);
    const items = this.items();
    const cancelled = this.cancelled();
    return new Map<ObjectId, RowAction[]>(
      items.map((item) => {
        if (cancelled) return [item._id, []];
        const actions: (RowAction | false)[] = [
          // Reopening a signed result takes the right to sign it too — the server's rule.
          item.status === 'verified' && can(PERM.resultsCreate) && can(PERM.resultsUpdate) && {
            key: 'amendVerified', icon: 'edit', label: 'lis.results.amendVerified.action',
          },
          // Haemolysed, clotted, too little: sent back to be drawn again, with why.
          canRejectSample(item) && can(PERM.visitsUpdate) && {
            key: 'reject', icon: 'unavailable', label: 'lis.visits.rejectSamples.action', danger: true,
          },
          // A tube gets its sample ID when it is drawn: a test still waiting for
          // its sample is drawn here first, and its label prints that ID.
          canCollect(item) && can(PERM.visitsUpdate)
            ? { key: 'collectLabel', icon: 'qr-code', label: 'lis.visits.labels.collectAndPrint' }
            : { key: 'label', icon: 'qr-code', label: 'lis.visits.labels.printTest' },
          // Only while nothing has been read from it, and never the last one.
          canRemoveTest(item, items) && can(PERM.visitsUpdate) && {
            key: 'remove', icon: 'delete', label: 'lis.visits.removeTest.action', danger: true,
          },
        ];
        return [item._id, actions.filter((action): action is RowAction => !!action)];
      }),
    );
  });

  protected runRow(action: RowAction, item: VisitItem, visit: VisitRow): void {
    switch (action.key) {
      case 'amendVerified': return this.enterResult(item);
      case 'label': return this.printTestLabel(visit, item);
      case 'collectLabel': return this.collectSamples(visit, item._id);
      case 'reject': return this.rejectSample(visit, item);
      case 'remove': return this.removeTest(item);
    }
  }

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
  protected readonly whatsappMode = computed(() =>
    resultSendMode(this.whatsappStatus(), this.visitSettings.settings().whatsappBeforeApproval),
  );

  /**
   * Everything the visit can do next, each offered under exactly the conditions
   * its button always showed under, permission included — keyed, and placed by
   * the three lists below. What is not offered is simply absent.
   */
  private readonly offered = computed<Partial<Record<VisitAction['key'], VisitAction>>>(() => {
    const visit = this.visit();
    if (!visit) return {};
    const can = (perm: string) => this.permissions.has(perm);
    const pending = this.pendingCount();
    const verifiable = this.verifiable().length;
    const editable = canAddTests(visit) && can(PERM.visitsUpdate);
    const settings = this.visitSettings.settings();
    const progress = this.progress();
    const signed = progress.verified > 0;
    // Entered and not approved: on the report too where the laboratory allows it.
    const entered = progress.awaitingVerification > 0;
    const hasInvoice = !!visit.invoice;

    const all: (VisitAction | false)[] = [
      // Where the laboratory has no «collect» step the server collects on save, so
      // this is what that left waiting: a test held for later, a sample turned away.
      pending > 0 && can(PERM.visitsUpdate) && { key: 'collect', icon: 'check-mark', label: 'lis.visits.collectSamples.action', params: { count: pending } },
      // Hidden where it has no «approve» step: a result is approved as it is saved.
      verifiable > 0 && !settings.hideApprove && can(PERM.resultsUpdate) && { key: 'verifyAll', icon: 'double-check', label: 'lis.visits.workspace.verifyAll', params: { count: verifiable } },
      editable && { key: 'addTests', icon: 'plus', label: 'lis.visits.addTests.action' },
      editable && { key: 'edit', icon: 'edit', label: 'common.edit' },
      // The report prints verified results — and entered ones where the laboratory allows it.
      (signed || (entered && settings.printBeforeApproval)) && can(PERM.labReportsView) && { key: 'report', icon: 'print', label: 'common.print' },
      (signed || (entered && settings.whatsappBeforeApproval)) && this.canSendWhatsapp() && this.whatsappMode() !== 'hidden' && { key: 'whatsapp', icon: 'whatsapp', label: 'lis.whatsapp.send.action' },
      // One label per container, with its tests' codes — for a desk with a barcode printer.
      this.items().length > 0 && !this.cancelled() && { key: 'labels', icon: 'qr-code', label: 'lis.visits.labels.print' },
      // The bench's paper, and the client's: printed again at any time.
      this.items().length > 0 && !this.cancelled() && { key: 'jobOrder', icon: 'file-text', label: 'lis.visitPrint.jobOrder.action' },
      // The results explained by the laboratory's own AI — once any is entered (2026-12-03).
      (signed || entered) && can(PERM.aiCreate) && can(PERM.labReportsView) && { key: 'aiExplain', icon: 'sparkles', label: 'lis.visits.aiExplain.action' },
      hasInvoice && !this.cancelled() && this.documents.canPrintInvoice() && { key: 'invoice', icon: 'bills', label: 'lis.visitPrint.invoice.action' },
      // Who registered it, who drew its samples, who entered and approved each result.
      { key: 'history', icon: 'history', label: 'lis.visits.history.action' },
      { key: 'refresh', icon: 'reload', label: 'lis.visits.workspace.refresh' },
      this.canCancel() && can(PERM.visitsCancel) && { key: 'cancel', icon: 'unavailable', label: 'lis.visits.cancel.action', danger: true },
    ];
    return Object.fromEntries(all.filter((action): action is VisitAction => !!action).map((action) => [action.key, action]));
  });

  private pick(keys: readonly VisitAction['key'][]): VisitAction[] {
    const offered = this.offered();
    return keys.flatMap((key) => offered[key] ?? []);
  }

  /**
   * The visit's next steps over its tests — drawing the samples, signing the
   * results — as labelled buttons in the "Visit items" heading, beside the
   * tests they act on.
   */
  protected readonly stepActions = computed(() => this.pick(['collect', 'verifyAll']));

  /** What goes out — the printed report and WhatsApp — as icons beside the menu. */
  protected readonly sendActions = computed(() => this.pick(['report', 'whatsapp']));

  /**
   * The rest, in ONE menu: changing the visit, its labels, a fresh read, and
   * cancelling it apart at the bottom. A group with nothing in it is left
   * out, so a divider never sits between nothing.
   */
  protected readonly actionGroups = computed<VisitAction[][]>(() =>
    [['addTests', 'edit'], ['labels', 'jobOrder', 'aiExplain', 'invoice'], ['history', 'refresh'], ['cancel']]
      .map((keys) => this.pick(keys as VisitAction['key'][]))
      .filter((group) => group.length > 0),
  );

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
      case 'jobOrder': return this.documents.jobOrder(visit._id);
      case 'aiExplain': return this.explainWithAi(visit);
      case 'invoice': return this.documents.invoice(visit._id);
      case 'history': return this.openHistory(visit);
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

  /** A rejection's note, who turned the sample away and when — the badge's tooltip. */
  protected rejectionNote(rejection: SampleRejection): string {
    const by = rejection.rejectedBy && typeof rejection.rejectedBy !== 'string'
      ? (rejection.rejectedBy.name ? localize(rejection.rejectedBy.name, this.langService.lang() as 'ar' | 'en') : '') ||
        rejection.rejectedBy.username || ''
      : '';
    const when = rejection.rejectedAt ? new Date(rejection.rejectedAt).toLocaleString(this.langService.lang()) : '';
    return [rejection.note, by, when].filter(Boolean).join(' · ');
  }

  /**
   * A culture's result in a word or two for the row — the organisms grown, or
   * that nothing did — so the visit reads without opening each one. Null on a
   * test that is not a culture, or not entered yet.
   */
  protected cultureSummary(item: VisitItem): { growth: string; organisms: string } | null {
    const culture = item.result?.culture;
    if (!culture?.growth) return null;
    return {
      growth: culture.growth,
      organisms: culture.isolates.map((isolate) => isolate.organism.name).join(' · '),
    };
  }

  /**
   * Turn a sample away — the dialog starts on this test's tube, and the
   * tests go back to waiting for a new sample, with the reason kept.
   */
  protected rejectSample(visit: VisitRow, item: VisitItem): void {
    const data: RejectSamplesModalData = { visit, items: this.items(), item, bySection: this.bySection() };
    this.modalService
      .open(RejectSamplesModal, { data }, 'top')
      .closed.subscribe((rejected) => {
        if (rejected) this.afterChange();
      });
  }

  /**
   * Collect the visit's samples — every pending tube at once, one row per
   * container. Labels print from the dialog where this computer prints them.
   * With `only` — a test's own «barcode» before its sample is drawn — that
   * test's tube alone is ticked, and its label prints with the ID it is given.
   */
  protected collectSamples(visit: VisitRow, only?: ObjectId): void {
    const data: CollectSamplesModalData = { visit, items: this.items(), bySection: this.bySection(), ...(only ? { only } : {}) };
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
    this.labels.print(visit, sampleGroups(this.items(), visit.code, { bySection: this.bySection() }));
  }

  /**
   * One label for one test.
   *
   * What a test added to a visit whose tubes are already in the rack needs: a
   * label naming that analysis, on its tube's sample ID, so it can go to the
   * bench without drawing a second sample.
   */
  protected printTestLabel(visit: VisitRow, item: VisitItem): void {
    const group = sampleGroups(this.items(), visit.code, { bySection: this.bySection() }).find((candidate) =>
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
    return !this.cancelled() && this.entersResult(item) && this.permissions.has(PERM.resultsCreate);
  }

  /**
   * Whether a test takes its result now: once its sample is in and until it is
   * signed — and before the sample where the laboratory allows that, or has no
   * «collect» step at all (a visit saved before it chose so still has pending
   * tests). Never one held for later: its sample is not there to read, and the
   * server refuses the result (`sampleNotCollected`) until it is collected.
   */
  protected entersResult(item: VisitItem): boolean {
    if (canEnterResult(item)) return true;
    if (isHeldForLater(item)) return false;
    const settings = this.visitSettings.settings();
    return item.status === 'pending' && (settings.resultsBeforeCollection || settings.hideCollect);
  }

  /** What reception answered to the clinical questions — in a dialog, from the icon on the visit. */
  protected openClinical(visit: VisitRow): void {
    const data: ClinicalAnswersModalData = { code: visit.code, lines: this.clinical() };
    this.modalService.open(ClinicalAnswersModal, { data }, 'top');
  }

  /** The visit's results explained by the laboratory's own AI — only the patient's sex and age go with them. */
  protected explainWithAi(visit: VisitRow): void {
    const data: AiExplainModalData = { visitId: visit._id, code: visit.code };
    this.modalService.open(AiExplainModal, { data }, 'top');
  }

  /** Who registered the visit, drew its samples, entered and approved each result, took its payments. */
  protected openHistory(visit: VisitRow): void {
    const data: VisitHistoryModalData = { visitId: visit._id, code: visit.code };
    this.modalService.open(VisitHistoryModal, { data }, 'top');
  }

  protected rowClicked(item: VisitItem): void {
    if (this.rowOpensResult(item)) this.enterResult(item);
  }

  /** Enter or amend the results for one test — a verified one with a reason, which the form asks for. */
  protected enterResult(item: VisitItem): void {
    this.modalService
      .open(ResultEntryModal, { data: { item }, providers: [provideLabResultEntry()] }, 'top')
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

    // A critical value among them: the dialog says so, in the warning colour —
    // signing them all at once must not be how one goes unread.
    const critical = this.items().some((item) => !!verifiableResultId(item) && readingCounts(item).critical > 0);

    let attempted = false;
    void this.confirm
      .ask({
        titleKey: 'lis.visits.workspace.verifyAllTitle',
        messageKey: critical ? 'lis.visits.workspace.verifyAllCritical' : 'lis.visits.workspace.verifyAllMessage',
        color: critical ? 'warning' : 'success',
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
