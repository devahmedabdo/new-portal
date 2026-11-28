import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ListQuery } from '@space/core-http';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { ModalService, provideModal } from '@space/ui-modal';
import {
  Alert,
  Badge,
  BreadcrumbProvider,
  Btn,
  Icon,
  Kpi,
  Loading,
  Tab,
  TabContent,
  Tabs,
  TooltipDirective,
} from '@space/ui';
import { Observable, catchError, distinctUntilChanged, filter, forkJoin, map, of, switchMap, tap } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { InvoicesApi, PaymentsApi } from '../../accounting/data-access/accounting.api';
import { PaymentRow } from '../../accounting/data-access/accounting.models';
import { AgeParts, ageDaysOf, ageParts } from '../../results/data-access/results.models';
import { VisitsApi } from '../../visits/data-access/visits.api';
import {
  HISTORY_PAGE_SIZE,
  HistoryList,
  INVOICE_ID_CHUNK,
  PatientHistory,
  chunk,
  fetchAllPages,
  latest,
  patientBilling,
  paymentDate,
} from '../data-access/patient-history';
import { PatientsApi } from '../data-access/patients.api';
import { PatientRow } from '../data-access/patients.models';
import { PatientFormModal } from '../patient-form-modal';
import { PatientInvoicesTab } from './patient-invoices-tab';
import { PatientOverviewTab } from './patient-overview-tab';
import { PatientPaymentsTab } from './patient-payments-tab';
import { PatientResultsTab } from './patient-results-tab';
import { PatientSignInCode } from '../../patient-access/shared/patient-sign-in-code';
import { PatientVisitsTab } from './patient-visits-tab';

/** Newest first, as every list on the page reads. */
const NEWEST: ListQuery['sort'] = { key: 'createdAt', type: 'desc' };

/**
 * One patient, whole (`/patients/:id`): who they are, what they owe, and
 * everything the lab has done for them — visits, invoices, payments, results.
 *
 * **One read of the history serves the whole page.** The server has no
 * per-patient summary, so the page lists the patient's visits, invoices and
 * payments in full (`patient-history.ts`) and the headline figures, the charts
 * and three of the tabs are all worked out from those rows. The tabs do not
 * ask again, and so can never disagree with the figures above them. Results
 * are the exception: nothing above the tabs needs them, so their tab reads
 * them itself, a page at a time, when it is opened.
 *
 * Payments carry an invoice and no patient, so they are asked for by the
 * patient's invoice ids (`invoice[in]`) — which is why the payments tab needs
 * `invoices:view` as well as `payments:view`.
 *
 * Each list, figure and tab is absent when the viewer lacks the permission its
 * endpoint is guarded on. The checks are a `computed`: the permission store is
 * a signal, and a plain field could read it before it was filled.
 *
 * The tabs are lazy (`render_if_active` + `tabContent`) and keep the open one
 * in `?tab_url=`. `paramMap`, not a snapshot: the router reuses this page from
 * one patient to the next. `liveDocument()` is not used — a patient is a
 * record, not a document with a lifecycle.
 */
@Component({
  selector: 'app-patient-detail-page',
  templateUrl: './patient-detail-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    RouterLink,
    MoneyPipe,
    Alert,
    Badge,
    Btn,
    Icon,
    Kpi,
    Loading,
    Tabs,
    Tab,
    TabContent,
    TooltipDirective,
    HasPermDirective,
    PatientOverviewTab,
    PatientVisitsTab,
    PatientInvoicesTab,
    PatientPaymentsTab,
    PatientResultsTab,
    PatientSignInCode,
  ],
  providers: [...provideModal()],
})
export class PatientDetailPage {
  protected readonly PERM = PERM;

  private readonly route = inject(ActivatedRoute);
  private readonly patientsApi = inject(PatientsApi);
  private readonly visitsApi = inject(VisitsApi);
  private readonly invoicesApi = inject(InvoicesApi);
  private readonly paymentsApi = inject(PaymentsApi);
  private readonly modals = inject(ModalService);
  private readonly permissions = inject(PermissionsService);
  /* The route's trail stops at "Patients"; the trailing crumb is the patient's name. */
  private readonly breadcrumb = inject(BreadcrumbProvider);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly id = signal<ObjectId | null>(null);
  protected readonly patient = signal<PatientRow | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal(false);

  protected readonly history = signal<PatientHistory | null>(null);
  protected readonly historyLoading = signal(false);
  protected readonly historyFailed = signal(false);

  /** Bumped to read again: the patient after an edit, the history after a payment. */
  private readonly patientVersion = signal(0);
  private readonly historyVersion = signal(0);

  protected readonly can = computed(() => {
    const invoices = this.permissions.has(PERM.invoicesView);
    return {
      visits: this.permissions.has(PERM.visitsView),
      invoices,
      payments: invoices && this.permissions.has(PERM.paymentsView),
      results: this.permissions.has(PERM.resultsView),
    };
  });

  protected readonly age = computed<AgeParts | null>(() => ageParts(ageDaysOf(this.patient()?.dateOfBirth)));

  protected readonly insurance = computed(() => {
    const value = this.patient()?.insuranceCompany;
    return value && typeof value !== 'string' ? value.name : null;
  });

  protected readonly billing = computed(() => {
    const invoices = this.history()?.invoices;
    return invoices ? patientBilling(invoices) : null;
  });

  protected readonly lastVisit = computed(() => {
    const visits = this.history()?.visits;
    return visits ? latest(visits.map((visit) => visit.createdAt)) : null;
  });

  constructor() {
    this.route.paramMap
      .pipe(
        map((params) => params.get('id')),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((id) => {
        this.patient.set(null);
        this.history.set(null);
        this.id.set(id);
      });

    toObservable(computed(() => ({ id: this.id(), version: this.patientVersion() })))
      .pipe(
        filter((ask) => !!ask.id),
        tap(() => {
          this.loading.set(true);
          this.loadError.set(false);
        }),
        switchMap((ask) => this.patientsApi.get(ask.id!).pipe(catchError(() => of(null)))),
        takeUntilDestroyed(),
      )
      .subscribe((patient) => {
        this.loading.set(false);
        if (!patient) {
          this.loadError.set(true);
          return;
        }
        this.patient.set(patient);
        this.breadcrumb.dynamicLabel.set(patient.name || patient.code);
      });

    // Read again when the patient changes, when a permission arrives, and on request.
    toObservable(computed(() => ({ id: this.id(), can: this.can(), version: this.historyVersion() })))
      .pipe(
        filter((ask) => !!ask.id),
        tap(() => {
          this.historyLoading.set(true);
          this.historyFailed.set(false);
        }),
        switchMap((ask) =>
          this.readHistory(ask.id!, ask.can).pipe(
            catchError(() => {
              this.historyFailed.set(true);
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((history) => {
        this.historyLoading.set(false);
        if (history) this.history.set(history);
      });
  }

  protected reload(): void {
    this.patientVersion.update((version) => version + 1);
    this.historyVersion.update((version) => version + 1);
  }

  /** Something on the page moved money — an invoice paid, discounted or cancelled. */
  protected historyChanged(): void {
    this.historyVersion.update((version) => version + 1);
  }

  /** The same modal the list edits with, so there is one patient form in the app. */
  protected edit(): void {
    const id = this.id();
    if (!id) return;
    this.modals
      .open(PatientFormModal, { data: { value: id } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.patientVersion.update((version) => version + 1));
  }

  private readHistory(
    id: ObjectId,
    can: { visits: boolean; invoices: boolean; payments: boolean },
  ): Observable<PatientHistory> {
    const scoped = (page: number): ListQuery => ({
      page,
      limit: HISTORY_PAGE_SIZE,
      sort: NEWEST,
      columns: { patient: id },
    });
    const visits = can.visits ? fetchAllPages((page) => this.visitsApi.list(scoped(page))) : of(null);
    const invoices = can.invoices ? fetchAllPages((page) => this.invoicesApi.list(scoped(page))) : of(null);

    return forkJoin({ visits, invoices }).pipe(
      switchMap(({ visits, invoices }) => {
        const payments: Observable<HistoryList<PaymentRow> | null> =
          can.payments && invoices ? this.readPayments(invoices.rows.map((row) => row._id)) : of(null);
        return payments.pipe(
          map(
            (payments): PatientHistory => ({
              visits: visits?.rows ?? null,
              invoices: invoices?.rows ?? null,
              payments: payments?.rows ?? null,
              complete: [visits, invoices, payments].every((list) => !list || list.complete),
            }),
          ),
        );
      }),
    );
  }

  /** Every payment on these invoices, newest first — asked for a chunk of ids at a time. */
  private readPayments(invoiceIds: readonly ObjectId[]): Observable<HistoryList<PaymentRow>> {
    if (!invoiceIds.length) return of({ rows: [], complete: true });
    const lists = chunk(invoiceIds, INVOICE_ID_CHUNK).map((ids) =>
      fetchAllPages((page) =>
        this.paymentsApi.list({ page, limit: HISTORY_PAGE_SIZE, sort: NEWEST, columns: { invoice: ids } }),
      ),
    );
    return forkJoin(lists).pipe(
      map((runs) => ({
        rows: runs
          .flatMap((run) => run.rows)
          .sort((a, b) => Date.parse(paymentDate(b) ?? '') - Date.parse(paymentDate(a) ?? '') || 0),
        complete: runs.every((run) => run.complete),
      })),
    );
  }
}
