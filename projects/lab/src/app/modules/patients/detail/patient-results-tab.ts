import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Alert, Badge, Btn, Icon, Loading, Option, Select } from '@space/ui';
import { Subscription } from 'rxjs';

import { RESULT_STATUSES, ResultStatus } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ResultsApi } from '../../results/data-access/results.api';
import {
  ReadingCounts,
  ResultRow,
  ResultTestRef,
  ResultUserRef,
  resultReadings,
  resultTest,
  resultUser,
} from '../../results/data-access/results.models';
import { hasNextPage } from '../data-access/patient-history';
import { TAB_PAGE } from './patient-visits-tab';

/**
 * The patient's results, newest first — what each analysis came to, with the
 * critical readings counted apart from the merely abnormal, in the words the
 * verification queue uses.
 *
 * The one tab that reads its own data: nothing above the tabs needs results,
 * so they are asked for only when this tab is opened (`GET /results?patient=`),
 * a page at a time. The status filter is sent to the server, which lists
 * `status` among a result's filterable fields.
 *
 * Loaded in `ngOnInit`, not the constructor: `patientId` is a required input,
 * unreadable while the component is being built (NG0950).
 */
@Component({
  selector: 'app-patient-results-tab',
  templateUrl: './patient-results-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    ReactiveFormsModule,
    DatePipe,
    LocalizedPipe,
    Alert,
    Badge,
    Btn,
    Icon,
    Loading,
    Select,
    Option,
    StatusBadge,
  ],
})
export class PatientResultsTab implements OnInit {
  readonly patientId = input.required<ObjectId>();

  protected readonly statuses = RESULT_STATUSES;

  private readonly api = inject(ResultsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly status = new FormControl<ResultStatus | ''>('', { nonNullable: true });

  protected readonly rows = signal<ResultRow[]>([]);
  protected readonly total = signal<number | null>(null);
  protected readonly more = signal(false);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);

  private page = 0;
  private request: Subscription | null = null;

  ngOnInit(): void {
    this.status.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load(true));
    this.load(true);
  }

  /** The first page again (`reset`), or the next one after those on screen. */
  protected load(reset = false): void {
    if (reset) this.page = 0;
    const page = this.page + 1;
    const status = this.status.value;

    this.loading.set(true);
    this.failed.set(false);
    this.request?.unsubscribe();
    this.request = this.api
      .list({
        page,
        limit: TAB_PAGE,
        sort: { key: 'createdAt', type: 'desc' },
        columns: status ? { patient: this.patientId(), status } : { patient: this.patientId() },
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.page = page;
          this.rows.update((rows) => (reset ? result.items : [...rows, ...result.items]));
          const pagination = result.pagination;
          this.total.set(pagination?.mode === 'full' ? pagination.total : null);
          this.more.set(hasNextPage(result));
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.failed.set(true);
        },
      });
  }

  protected test(row: ResultRow): ResultTestRef | null {
    return resultTest(row);
  }

  protected readings(row: ResultRow): ReadingCounts {
    return resultReadings(row.items);
  }

  protected verifier(row: ResultRow): ResultUserRef | null {
    return resultUser(row.verifiedBy);
  }
}
