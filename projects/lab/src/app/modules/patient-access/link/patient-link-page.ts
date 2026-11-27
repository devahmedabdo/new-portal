import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { Alert, Btn, Loading } from '@space/ui';

import { PatientAccessApi } from '../data-access/patient-access.api';
import { PatientLinkAnswer } from '../data-access/patient-access.models';
import { PatientSessionStore } from '../data-access/patient-session';
import { PatientFrame } from '../shared/patient-frame';
import { PatientReportView } from '../shared/patient-report-view';

/**
 * `/r/:token` — what the link in a result message, and the QR on a printed
 * report, open: THAT visit's results and its PDF, with no code to type.
 *
 * One visit only. "All my results" goes through the phone sign-in, so a link
 * forwarded to a doctor — or a report left on a desk — shows one report and
 * not a family's history.
 */
@Component({
  selector: 'app-patient-link-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, Alert, Btn, Loading, PatientFrame, PatientReportView],
  template: `
    <ng-container *transloco="let t">
      <app-patient-frame [lab]="answer()?.lab ?? null">
        @if (loading()) {
          <sa-loading classes="h-60"></sa-loading>
        } @else if (error(); as message) {
          <sa-alert color="error" data-patient-error>{{ message }}</sa-alert>
        } @else if (answer(); as found) {
          <div class="flex flex-col gap-4">
            <div>
              <h1 class="text-xl font-bold text-ink" data-patient-name>{{ found.visit.patient.name }}</h1>
              <p class="text-sm text-ink-secondary">
                {{ found.visit.createdAt | date: 'yyyy/MM/dd' : undefined : 'en-US' }}
                · <bdi class="font-mono">{{ found.visit.code }}</bdi>
              </p>
            </div>

            @if (found.withheld) {
              <sa-alert color="warning" data-patient-withheld>{{ t('patientAccess.report.withheld') }}</sa-alert>
            } @else if (found.report; as report) {
              <app-patient-report-view [report]="report" />
            } @else {
              <sa-alert color="neutral" data-patient-not-ready>{{ t('patientAccess.report.notReady') }}</sa-alert>
            }

            <div class="rounded-lg border border-panel-active p-3">
              <p class="text-sm text-ink">{{ t('patientAccess.link.allTitle') }}</p>
              @if (found.signIn || signedInHere()) {
                <sa-btn class="mt-2" variant="edge" icon="user" (clicked)="allResults()" data-patient-all-results>
                  {{ t('patientAccess.link.all') }}
                </sa-btn>
              } @else {
                <p class="mt-1 text-xs text-ink-secondary">{{ t('patientAccess.link.askLab') }}</p>
              }
            </div>
          </div>
        }
      </app-patient-frame>
    </ng-container>
  `,
})
export class PatientLinkPage {
  private readonly api = inject(PatientAccessApi);
  private readonly sessions = inject(PatientSessionStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly answer = signal<PatientLinkAnswer | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal('');

  /** Already signed in to this laboratory on this phone: "all my results" needs no code. */
  protected readonly signedInHere = computed(() => {
    const session = this.sessions.session();
    return !!session && session.lab.code === this.answer()?.lab.code;
  });

  constructor() {
    // The observable, not a snapshot: a second link opened in this tab reuses the page.
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => this.load(params.get('token') ?? ''));
  }

  protected allResults(): void {
    if (this.signedInHere()) {
      void this.router.navigate(['/patient/results']);
      return;
    }
    void this.router.navigate(['/patient'], { queryParams: { lab: this.answer()?.lab.code } });
  }

  private load(token: string): void {
    this.loading.set(true);
    this.error.set('');
    this.answer.set(null);
    this.api.byLink(token).subscribe({
      next: (answer) => {
        this.answer.set(answer);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.error.set(
          error instanceof ApiError && error.message && error.status !== 0
            ? error.message
            : this.transloco.translate(error instanceof ApiError && error.status === 0 ? 'errors.network' : 'common.loadError'),
        );
      },
    });
  }
}
