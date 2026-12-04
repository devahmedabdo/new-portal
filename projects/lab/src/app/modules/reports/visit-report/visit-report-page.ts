import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { ReportOutput, ReportSheet, ReportTest, VisitReport, reportLook } from '@lab-shared/reports';
import { Alert, Btn, Loading, MenuItem, PageHeadActions, Popup, Selection, ToastService } from '@space/ui';

import { VisitStatus } from '../../../core/models/lis.enums';
import { PERM } from '../../../core/permissions/perm-keys';
import { FEATURE, FeaturesService } from '../../../core/system/features.service';
import { VisitsApi } from '../../visits/data-access/visits.api';
import { WhatsappMessageRow } from '../../whatsapp/data-access/whatsapp.models';
import { VisitWhatsappTrail } from '../../whatsapp/send/visit-whatsapp-trail';
import { WhatsappResultSender } from '../../whatsapp/send/whatsapp-result-sender';
import { resultSendMode } from '../../whatsapp/send/whatsapp-send.helpers';
import { ReportsApi } from '../data-access/reports.api';
import { VisitSettingsService } from '../../../core/settings/visit-settings';
import { switchMap } from 'rxjs';
import { copyText } from '../../patient-access/shared/copy-text';

/**
 * A visit's result report (`/reports/visits/:visitId`) — API guide section 5.9.
 *
 * The API assembles the data; the page is `ReportSheet`, the component the
 * template designer previews with, drawn at its paper size. Print and PDF go
 * through `ReportOutput`: printing follows the template's print settings for
 * the lab's own paper, a PDF keeps the header and footer. The switch shows the
 * printed look before printing.
 */
/**
 * What identifies a test inside one visit's report: its code, else its name.
 * A visit carries a test once, so neither repeats within a report.
 */
export const reportTestKey = (test: Pick<ReportTest, 'code' | 'name'>): string => test.code || test.name;

@Component({
  selector: 'app-visit-report-page',
  templateUrl: './visit-report-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    FormsModule,
    RouterLink,
    Btn,
    Alert,
    Loading,
    Selection,
    Popup,
    MenuItem,
    PageHeadActions,
    ReportSheet,
    VisitWhatsappTrail,
  ],
})
export class VisitReportPage {
  private readonly api = inject(ReportsApi);
  private readonly output = inject(ReportOutput);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly toaster = inject(ToastService);
  private readonly permissions = inject(PermissionsService);
  private readonly features = inject(FeaturesService);
  private readonly visitsApi = inject(VisitsApi);
  private readonly whatsapp = inject(WhatsappResultSender);
  private readonly visitSettings = inject(VisitSettingsService);

  /** The report as the server sent it — every verified test of the visit. */
  private readonly loaded = signal<VisitReport | null>(null);
  /**
   * The tests left OUT, by key. Kept as what is excluded rather than what is
   * chosen, so every test is in until somebody takes it out, and a reload (the
   * previous-results switch) keeps the choice for the tests it still finds.
   */
  private readonly excluded = signal<ReadonlySet<string>>(new Set());

  /**
   * The report on screen, and the one Print, Export PDF and WhatsApp use: the
   * server's, with only the tests picked. Each output takes this one object, so
   * the three can never disagree about what was chosen.
   */
  protected readonly report = computed<VisitReport | null>(() => {
    const report = this.loaded();
    const out = this.excluded();
    if (!report || out.size === 0) return report;
    return { ...report, tests: report.tests.filter((test) => !out.has(reportTestKey(test))) };
  });

  /** Every test of the visit, ticked or not — what the picker lists. */
  protected readonly testChoices = computed(() => {
    const out = this.excluded();
    return (this.loaded()?.tests ?? []).map((test) => {
      const key = reportTestKey(test);
      return { key, name: test.name, code: test.code ?? null, chosen: !out.has(key) };
    });
  });
  protected readonly chosenCount = computed(() => this.testChoices().filter((test) => test.chosen).length);

  /**
   * Tests on the report not approved yet — there only where the laboratory
   * prints before approval (visit settings), and said above the sheet.
   */
  protected readonly unapproved = computed(() => (this.report()?.tests ?? []).filter((test) => !test.verifiedAt).length);

  /**
   * What goes on WhatsApp: the report on screen — less the tests not approved
   * yet where the laboratory prints before approval but does not SEND before
   * it. Null when that leaves nothing.
   */
  protected readonly whatsappReady = computed(() => !!this.whatsappReport());
  private readonly whatsappReport = computed<VisitReport | null>(() => {
    const report = this.report();
    if (!report || this.visitSettings.settings().whatsappBeforeApproval) return report;
    const approved = report.tests.filter((test) => !!test.verifiedAt);
    if (approved.length === report.tests.length) return report;
    return approved.length ? { ...report, tests: approved } : null;
  });

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Show the sheet as it prints on the lab's paper, rather than in full. */
  protected readonly asPrinted = signal(false);

  /** The visit this report belongs to — what the back button returns to. */
  protected readonly visitId = signal<string | null>(this.route.snapshot.paramMap.get('visitId'));

  /**
   * Whether the printed sheet would differ from the screen at all. It does in
   * one case only: the template prints on pre-printed letterhead paper and
   * hides its header or footer. Otherwise the "as printed" switch has nothing
   * to show.
   */
  protected readonly printDiffers = computed(() => {
    const report = this.report();
    if (!report) return false;
    const { print } = reportLook(report);
    return print.hideHeader || print.hideFooter;
  });
  protected readonly exporting = signal(false);

  /**
   * Print the patient's earlier results under each analysis. Asked of the
   * server rather than filtered here: it is a read the report skips otherwise.
   */
  protected readonly withPrevious = signal(false);
  private static readonly PREVIOUS_COUNT = 3;

  // ----- WhatsApp (FRONTEND.md §3–§4) --------------------------------------------

  /** Send on WhatsApp: the plan's feature AND `whatsapp:create` — the server re-checks both. */
  protected readonly canSendWhatsapp = computed(
    () => this.features.has(FEATURE.whatsapp) && this.permissions.has(PERM.whatsappCreate),
  );
  /** The ✓✓ trail: the feature AND `whatsapp:view`. */
  protected readonly canViewWhatsapp = computed(
    () => this.features.has(FEATURE.whatsapp) && this.permissions.has(PERM.whatsappView),
  );
  /**
   * The visit's status, which the report does not carry — read only where the
   * button can show. `undefined` until it answers; null when it could not be read,
   * which asks before sending.
   */
  private readonly visitStatus = signal<VisitStatus | null | undefined>(undefined);
  /** ready · confirm (not every result signed off — ask) · hidden (cancelled, or not yet known). */
  protected readonly whatsappMode = computed(() => {
    const status = this.visitStatus();
    if (!this.canSendWhatsapp() || status === undefined) return 'hidden';
    return resultSendMode(status, this.visitSettings.settings().whatsappBeforeApproval);
  });
  protected readonly sendingWhatsapp = signal(false);
  /** A culture's visit item, when this is its PRELIMINARY report (`?preliminary=`). */
  protected readonly preliminary = signal<string | null>(null);
  private readonly trail = viewChild(VisitWhatsappTrail);

  constructor() {
    this.loadVisitStatus();
    // Older links still carry `?printMode=true`; it now only picks the preview.
    this.asPrinted.set(this.route.snapshot.queryParamMap.get('printMode') === 'true');
    // Opened from result entry's "print with previous results".
    this.withPrevious.set(this.route.snapshot.queryParamMap.has('previous'));
    // Opened from the cultures page: one culture, reported before its result.
    this.preliminary.set(this.route.snapshot.queryParamMap.get('preliminary'));
    this.load();
  }

  protected load(): void {
    const visitId = this.route.snapshot.paramMap.get('visitId');
    if (!visitId) return;

    this.loading.set(true);
    this.error.set(null);

    // The settings first: whether the report carries results not approved yet.
    this.visitSettings
      .whenLoaded()
      .pipe(
        switchMap((settings) =>
          this.api.visitReport(
            visitId,
            this.withPrevious() ? VisitReportPage.PREVIOUS_COUNT : 0,
            this.preliminary(),
            settings.printBeforeApproval,
          ),
        ),
      )
      .subscribe({
      next: (report) => {
        this.loaded.set(report);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(
          error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
        );
        this.loading.set(false);
      },
    });
  }

  /**
   * Takes a test out of the report, or puts it back. The last one left stays:
   * a report of no tests has nothing to print, and the server would refuse to
   * send it.
   */
  protected toggleTest(key: string): void {
    const out = new Set(this.excluded());
    if (out.has(key)) out.delete(key);
    else if (this.chosenCount() > 1) out.add(key);
    else return;
    this.excluded.set(out);
  }

  /** Every test back in. */
  protected chooseAllTests(): void {
    this.excluded.set(new Set());
  }

  protected togglePrevious(on: boolean): void {
    this.withPrevious.set(on);
    this.load();
  }

  protected print(): void {
    const report = this.report();
    if (report) this.output.print(report);
  }

  private loadVisitStatus(): void {
    const visitId = this.visitId();
    if (!visitId || !this.canSendWhatsapp()) return;
    this.visitsApi.get(visitId).subscribe({
      next: (visit) => this.visitStatus.set(visit?.status ?? null),
      error: () => this.visitStatus.set(null),
    });
  }

  /**
   * The report on screen goes as it is — the document Export PDF downloads,
   * previous results included when they are shown. `row`: a failed send's
   * **Send again** from the trail, forced, to the number it went to.
   */
  protected async sendWhatsapp(row?: WhatsappMessageRow): Promise<void> {
    const visitId = this.visitId();
    if (!visitId || this.sendingWhatsapp()) return;
    this.sendingWhatsapp.set(true);
    try {
      const report = this.whatsappReport();
      if (!report) return;
      const answer = await this.whatsapp.open({
        visitId,
        report,
        visitStatus: this.visitStatus() ?? null,
        phone: row?.phone ?? null,
        force: Boolean(row),
      });
      if (answer) this.trail()?.refresh();
    } finally {
      this.sendingWhatsapp.set(false);
    }
  }

  /** The patient's link, for an SMS or any other way the lab sends it. */
  protected async copyPatientLink(link: string): Promise<void> {
    const done = await copyText(link);
    this.toaster.show({
      message: this.transloco.translate(done ? 'lis.onlineResults.copied' : 'lis.onlineResults.copyFailed'),
      icon: done ? 'circle-check' : 'circle-error',
      type: done ? 'success' : 'error',
    });
  }

  protected async exportPdf(): Promise<void> {
    const report = this.report();
    if (!report || this.exporting()) return;

    this.exporting.set(true);
    try {
      await this.output.exportPdf(report);
    } catch {
      this.toaster.show({
        message: this.transloco.translate('lis.reports.pdfFailed'),
        icon: 'circle-warning',
        type: 'error',
      });
    } finally {
      this.exporting.set(false);
    }
  }
}
