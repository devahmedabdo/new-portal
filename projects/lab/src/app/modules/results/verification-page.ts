import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { LangService, localize } from '@space/core-translate';
import { ConfirmService, ModalService, injectModalHost, provideModal } from '@space/ui-modal';
import { Badge, Btn, Icon, Option, Select, ToastService } from '@space/ui';
import {
  DataTable,
  DateRangeFilter,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { ObjectId } from '../../core/models/lis.models';
import { ResultStatus } from '../../core/models/lis.enums';
import { PERM } from '../../core/permissions/perm-keys';
import { ResultsApi } from './data-access/results.api';
import {
  AgeParts,
  ReadingCounts,
  ResultPatientRef,
  ResultRow,
  ResultUserRef,
  ageDaysOf,
  ageParts,
  canQuickVerify,
  canVerify,
  enteringInstrument,
  resultPatient,
  resultReadings,
  resultTest,
  resultUser,
} from './data-access/results.models';
import {
  VerificationReviewData,
  VerificationReviewModal,
  VerificationReviewOutcome,
} from './verification-review-modal';
import { onLabChanges } from '../../core/realtime/live-changes';

/**
 * What the queue holds: everything entered and not yet signed.
 *
 * `resulted` is what every entry and every amendment writes. `amended` is in the
 * server's enum and nothing writes it today — an amendment is `resulted` with
 * `isAmended` set — but the verify endpoint accepts it, so a row carrying it is
 * one somebody can still sign and belongs here rather than nowhere.
 *
 * Pinned in `fetch`, not offered as a filter: `pending` has nothing to sign and
 * `verified` is already signed, so a status picker on a sign-off queue could
 * only ever narrow it to rows that cannot be acted on.
 */
export const QUEUE_STATUSES: readonly ResultStatus[] = ['resulted', 'amended'];

/**
 * Verification queue (`/results/verification`) — API guide section 5.6.
 *
 * A supervisor signs results off from here, so each row says what is being
 * signed: WHOSE result (the patient, with sex and age), WHICH analysis, WHAT the
 * values came to — critical readings counted apart from the merely abnormal, so
 * a critical never hides inside "3 out of range" — and WHO entered it and when.
 *
 * Clicking a row opens the review (`?review=<resultId>`, so a reload or a shared
 * link reopens it): every value beside its unit, flag, the interval it was
 * judged against and the patient's earlier values, then Verify. A result whose
 * values are ALL in range and which carries no picture can also be signed from
 * the row — the rule labs use for auto-verification; anything else is signed
 * from its review, with the values on screen.
 *
 * Signing flips the visit item to `verified` and may complete the visit, so the
 * row leaves the queue. The endpoint refuses a result that is still `pending`
 * or already signed (400, with the reason), which the confirm dialog and the
 * review both show in place.
 *
 * A result carries no visit id — only its visit item — so the row cannot link
 * to "its visit"; the review offers the patient's visits instead.
 */
@Component({
  selector: 'app-verification-page',
  templateUrl: './verification-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    DateRangeFilter,
    Select,
    Option,
    Btn,
    Badge,
    Icon,
    HasPermDirective,
    DatePipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ResultRow>({
      // The status is the queue itself, so it is pinned AFTER the filters: no
      // link or stale URL can widen the list to rows that cannot be signed.
      fetch: (query) =>
        inject(ResultsApi).list({
          ...query,
          columns: { ...(query.columns ?? {}), status: [...QUEUE_STATUSES] },
        }),

      headerKeys: [
        { key: 'patient', labelKey: 'lis.results.queue.fields.patient', fixed: true },
        { key: 'test', labelKey: 'lis.results.queue.fields.test' },
        { key: 'readings', labelKey: 'lis.results.queue.fields.readings' },
        { key: 'enteredBy', labelKey: 'lis.results.queue.fields.enteredBy', hideable: true },
        { key: 'actions', labelKey: 'common.actions' },
      ],

      limiter: true,
      // Everything the server lets a result list be narrowed by (its
      // `allowed_filter_fields`), bar the status the queue pins.
      filter: { active: true, columns: ['createdAt', 'patient', 'test', 'performedBy'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.results.queueEmptyTitle',
          descriptionKey: 'lis.results.queueEmptyHint',
        },
        filtered: {
          titleKey: 'lis.results.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class VerificationPage {
  protected readonly PERM = PERM;
  protected readonly canQuickVerify = canQuickVerify;
  protected readonly patientOf = resultPatient;
  protected readonly testOf = resultTest;
  protected readonly userOf = resultUser;
  /** An analyser's result has no person behind it — its analyser is shown instead. */
  protected readonly instrumentOf = enteringInstrument;
  protected readonly readingsOf: (row: ResultRow) => ReadingCounts = (row) =>
    resultReadings(row.items);
  /** A culture's organisms, in one line: "Escherichia coli · Enterococcus faecalis". */
  protected cultureOrganisms(row: ResultRow): string {
    return (row.culture?.isolates ?? []).map((isolate) => isolate.organism.name).join(' · ');
  }

  private readonly api = inject(ResultsApi);
  private readonly store = injectDataTable<ResultRow>();
  /** A result entered or signed on another PC (or by an analyser): the queue follows, quietly. */
  private readonly live = onLabChanges(['results', 'visits'], () => this.store.revalidate());
  private readonly confirm = inject(ConfirmService);
  private readonly modalService = inject(ModalService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly langService = inject(LangService);
  private readonly permissions = inject(PermissionsService);

  /**
   * Which pickers can be offered. Each reads a `/lookup` behind its own module's
   * view permission, and a field whose options come back 403 looks exactly like
   * one with nothing in it.
   */
  protected readonly canPick = {
    patients: this.permissions.has(PERM.patientsView),
    tests: this.permissions.has(PERM.testDefinitionsView),
    users: this.permissions.has(PERM.usersView),
  };

  /** The review, deep-linked as `?review=<resultId>`. */
  private readonly reviewRoute = injectModalHost().bind({
    param: 'review',
    open: (id) => this.openReview(id),
  });

  // ----- drawing a row ---------------------------------------------------------

  protected ageOf(patient: ResultPatientRef): AgeParts | null {
    return ageParts(ageDaysOf(patient.dateOfBirth));
  }

  /** A user's name in the page's language, else their username. */
  protected userName(user: ResultUserRef | null): string {
    if (!user) return '';
    const name = user.name ? localize(user.name as never, this.langService.lang() as 'ar' | 'en') : '';
    return name || user.username;
  }

  // ----- reviewing and signing -------------------------------------------------

  protected review(row: ResultRow): void {
    this.reviewRoute.open(row._id);
  }

  private openReview(id: ObjectId) {
    const row = this.store.items().find((candidate) => candidate._id === id) ?? null;
    const ref = this.modalService.open<
      VerificationReviewModal,
      VerificationReviewData,
      VerificationReviewOutcome
    >(
      VerificationReviewModal,
      { data: { resultId: id, row, hasNext: !!this.nextAfter(id) } },
      'top',
    );

    ref.closed.subscribe((outcome) => {
      if (!outcome?.verified) {
        // Nothing signed here — but a refusal ("already verified") means the
        // row is stale, so the list is read again quietly either way.
        this.store.revalidate();
        return;
      }
      // Chosen BEFORE the signed row leaves the list, so "next" is the row that
      // followed it rather than whatever slid into its place.
      const next = outcome.next ? this.nextAfter(id) : null;
      this.signedOff(id);
      // After the route has dropped this review's param — opening the next one in
      // the same tick would be cancelled by that navigation.
      if (next) setTimeout(() => this.reviewRoute.open(next._id));
    });
    return ref;
  }

  /**
   * One-click sign-off, offered only where `canQuickVerify` holds: every value
   * in range, no picture to look at. The confirm dialog owns the wait and shows
   * the server's refusal in place.
   */
  protected quickVerify(row: ResultRow): void {
    if (!canQuickVerify(row)) return;

    let attempted = false;
    void this.confirm
      .ask({
        titleKey: 'lis.results.verifyTitle',
        messageKey: 'lis.results.queue.quickVerifyMessage',
        color: 'success',
        icon: 'check-mark',
        action: () => {
          attempted = true;
          return this.api.verify(row._id);
        },
      })
      .then((ok) => {
        if (ok) {
          this.toaster.show({
            message: this.transloco.translate('lis.results.verified'),
            icon: 'circle-check',
            type: 'success',
          });
          this.signedOff(row._id);
        } else if (attempted) {
          // Refused and then dismissed: somebody else signed it, most likely.
          this.store.revalidate();
        }
      });
  }

  /** Signed — the row leaves the queue at once, and the page refills behind it. */
  private signedOff(id: ObjectId): void {
    this.store.removeItems((candidate) => candidate._id === id);
    this.store.revalidate();
  }

  /**
   * The row "verify and next" goes to: the next signable one below this, else
   * the first above it. Null when this is the last one on the page.
   */
  private nextAfter(id: ObjectId): ResultRow | null {
    const rows = this.store.items().filter((candidate) => canVerify(candidate));
    const index = rows.findIndex((candidate) => candidate._id === id);
    if (index === -1) return rows[0] ?? null;
    return rows[index + 1] ?? rows.find((_, position) => position !== index) ?? null;
  }
}
