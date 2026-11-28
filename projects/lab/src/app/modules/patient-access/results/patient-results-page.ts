import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { Alert, Badge, Btn, Datepicker, Icon, Loading } from '@space/ui';

import { PatientAccessApi } from '../data-access/patient-access.api';
import {
  HomeVisitOffer,
  PatientReportAnswer,
  PatientVisitRow,
  PatientVisits,
  VisitReadiness,
  dayRangeInstants,
  errorStatus,
  labFromHost,
  visitReadiness,
} from '../data-access/patient-access.models';
import { PatientSessionStore } from '../data-access/patient-session';
import { PAGE_HOST } from '../data-access/page-host';
import { PatientFrame } from '../shared/patient-frame';
import { PatientReportView } from '../shared/patient-report-view';

interface DayRange {
  from: string | null;
  to: string | null;
}

/**
 * `/patient/results` — every visit of the patients on the signed-in number,
 * newest first, narrowed by date; each opens its results and its PDF.
 *
 * The list says where each visit stands (ready, partly ready, not yet, or
 * waiting on payment) before anything is opened, so a family's visits read at
 * a glance. A 401 means the week is over: back to the sign-in, for this lab.
 */
@Component({
  selector: 'app-patient-results-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, DatePipe, RouterLink, Alert, Badge, Btn, Datepicker, Icon, Loading, PatientFrame, PatientReportView],
  templateUrl: './patient-results-page.html',
})
export class PatientResultsPage {
  private readonly api = inject(PatientAccessApi);
  private readonly sessions = inject(PatientSessionStore);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);

  protected readonly session = this.sessions.session;
  protected readonly data = signal<PatientVisits | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly range = signal<DayRange>({ from: null, to: null });

  /** The visit open, and what its report request answered. */
  protected readonly openId = signal<string | null>(null);
  protected readonly opened = signal<PatientReportAnswer | null>(null);
  protected readonly openLoading = signal(false);
  protected readonly openError = signal('');

  protected readonly lab = computed(() => this.data()?.lab ?? this.session()?.lab ?? null);
  /** The laboratory takes home visits: a signed-in patient books from here (they never see the sign-in page). */
  protected readonly homeVisit = signal<HomeVisitOffer | null>(null);
  /** On the laboratory's own host it is known by the host; on the lab app's, by `?lab=`. */
  private readonly onOwnHost = !!labFromHost(inject(PAGE_HOST));
  protected readonly bookingQuery = computed((): Record<string, string> => {
    const lab = this.lab();
    return this.onOwnHost || !lab ? {} : { lab: lab.code };
  });
  /** More than one person on the number: each row names whose visit it is. */
  protected readonly family = computed(() => (this.data()?.patients ?? this.session()?.patients ?? []).length > 1);
  protected readonly filtered = computed(() => !!(this.range().from || this.range().to));
  protected readonly readiness = visitReadiness;
  protected readonly stateColor: Record<VisitReadiness, 'success' | 'warning' | 'neutral'> = {
    ready: 'success',
    partial: 'warning',
    withheld: 'warning',
    waiting: 'neutral',
  };

  constructor() {
    const session = this.session();
    if (!session) {
      void this.router.navigate(['/patient'], { replaceUrl: true });
      return;
    }
    this.load();
    this.api.lab(session.lab.code).subscribe({
      next: (context) => this.homeVisit.set(context.homeVisit ?? null),
      // No button rather than an error: the results are what this page is for.
      error: () => undefined,
    });
  }

  protected load(): void {
    const session = this.session();
    if (!session) return this.signInAgain();
    this.loading.set(true);
    this.error.set('');
    this.api.visits(session.access_token, dayRangeInstants(this.range())).subscribe({
      next: (data) => {
        this.data.set(data);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        if (errorStatus(error) === 401) return this.signInAgain();
        this.error.set(this.message(error));
      },
    });
  }

  /** A whole range, or none: a half-picked one waits for its other end. */
  protected setRange(value: Partial<DayRange> | null): void {
    const next = { from: value?.from ?? null, to: value?.to ?? null };
    if (!!next.from !== !!next.to) return;
    this.range.set(next);
    this.close();
    this.load();
  }

  protected clearRange(): void {
    this.setRange(null);
  }

  protected toggle(row: PatientVisitRow): void {
    if (this.openId() === row._id) return this.close();
    const session = this.session();
    if (!session) return this.signInAgain();
    this.openId.set(row._id);
    this.opened.set(null);
    this.openError.set('');
    this.openLoading.set(true);
    this.api.report(session.access_token, row._id).subscribe({
      next: (answer) => {
        if (this.openId() !== row._id) return;
        this.opened.set(answer);
        this.openLoading.set(false);
      },
      error: (error: unknown) => {
        if (this.openId() !== row._id) return;
        this.openLoading.set(false);
        if (errorStatus(error) === 401) return this.signInAgain();
        this.openError.set(this.message(error));
      },
    });
  }

  protected signOut(): void {
    const code = this.lab()?.code;
    this.sessions.clear();
    void this.router.navigate(['/patient'], { queryParams: code ? { lab: code } : {}, replaceUrl: true });
  }

  private close(): void {
    this.openId.set(null);
    this.opened.set(null);
    this.openError.set('');
    this.openLoading.set(false);
  }

  private signInAgain(): void {
    this.signOut();
  }

  private message(error: unknown): string {
    if (error instanceof ApiError && error.message && error.status !== 0) return error.message;
    return this.transloco.translate(error instanceof ApiError && error.status === 0 ? 'errors.network' : 'common.loadError');
  }
}
