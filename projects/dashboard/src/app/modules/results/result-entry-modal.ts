import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space-core-http';
import { LocalizedPipe } from '@space-core-translate';
import { ModalShell } from '@space-ui/modal';
import { Alert, Btn, Loading, SaControl, ToastService } from '@space-ui/ui';

import { ObjectId } from '../../core/models/lis.models';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { TestDefinitionsApi } from '../test-catalog/data-access/test-catalog.api';
import { TestParameter } from '../test-catalog/data-access/test-catalog.models';
import { VisitItem } from '../visits/data-access/visits.models';
import {
  formatRange,
  ResultReferenceRange,
} from '../reference-profiles/data-access/reference-profiles.models';
import { ResultsApi } from './data-access/results.api';
import { ResultRow, resultParameterId } from './data-access/results.models';

interface ResultModalData {
  item: VisitItem;
}

/** One row of the entry form: the parameter and what the tech typed. */
interface ParameterEntry {
  parameter: TestParameter;
  value: string;
}

/**
 * Enter or amend the results for one visit item (API guide section 5.6).
 *
 * `value` goes to the server as a STRING for every parameter type — the
 * backend parses it, picks the reference range matching the patient's gender
 * and age, and computes the flag. Nothing is flagged client-side: the ranges
 * shown here are the parameter's own bands, for orientation only.
 *
 * Re-posting for an item that already has a result AMENDS it and clears any
 * prior verification; amending an already-verified item is rejected with 400.
 */
@Component({
  selector: 'app-result-entry-modal',
  templateUrl: './result-entry-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Btn,
    Alert,
    Loading,
    LocalizedPipe,
    StatusBadge,
  ],
})
export class ResultEntryModal {
  private readonly testsApi = inject(TestDefinitionsApi);
  private readonly resultsApi = inject(ResultsApi);
  private readonly dialogRef = inject(DialogRef<boolean>);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected readonly item = inject<ResultModalData>(DIALOG_DATA).item;

  protected readonly entries = signal<ParameterEntry[]>([]);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly notes = signal<string>('');

  /** True once this item already carries a result — the save AMENDS it. */
  protected readonly isAmendment = computed(() => !!this.item.result?.items?.length);

  /** Flags from the previous save, so the tech sees what the last entry produced. */
  protected readonly previousFlags = computed(() => {
    const map = new Map<ObjectId, string>();
    for (const entry of this.item.result?.items ?? []) {
      map.set(String(entry.parameter), entry.flag);
    }
    return map;
  });

  /**
   * The interval each previous value was judged against (API guide section 13).
   * A copy, frozen at evaluation time — so it stays right even if the lab has
   * edited the profile since.
   */
  protected readonly previousRanges = computed(() => {
    const map = new Map<ObjectId, ResultReferenceRange>();
    for (const entry of this.item.result?.items ?? []) {
      if (entry.referenceRange) map.set(String(entry.parameter), entry.referenceRange);
    }
    return map;
  });

  protected readonly canSave = computed(
    () => this.entries().some((entry) => entry.value.trim().length > 0) && !this.saving(),
  );

  constructor() {
    this.testsApi.parameters(this.item.test._id).subscribe({
      next: (parameters) => {
        const previous = new Map(
          (this.item.result?.items ?? []).map((entry) => [
            String(entry.parameter),
            entry.value,
          ]),
        );
        this.entries.set(
          [...(parameters ?? [])]
            .sort((a, b) => a.order - b.order)
            .map((parameter) => ({
              parameter,
              // An amendment starts from what was entered last time.
              value: previous.get(parameter._id) ?? '',
            })),
        );
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.serverError.set(
          error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
        );
        this.loading.set(false);
      },
    });
  }

  protected setValue(parameterId: ObjectId, value: string): void {
    this.entries.update((entries) =>
      entries.map((entry) =>
        entry.parameter._id === parameterId ? { ...entry, value } : entry,
      ),
    );
  }

  /**
   * The interval to show beside a parameter.
   *
   * The snapshot on the previous result wins: that is the interval the value was
   * actually judged against, resolved from this patient and this visit's sample
   * context. The parameter's own `referenceRanges[0]` is only a fallback for a
   * first entry — it is one arbitrary band out of several and is not chosen for
   * this patient at all, so it is orientation, never the verdict.
   */
  protected rangeLabel(parameter: TestParameter): string {
    const unit = parameter.unit ? ` ${parameter.unit}` : '';

    const snapshot = this.previousRanges().get(parameter._id);
    if (snapshot) {
      const label = formatRange(snapshot);
      return label ? `${label}${snapshot.displayText ? '' : unit}` : '';
    }

    const legacy = parameter.referenceRanges?.[0];
    if (!legacy) return '';
    return `${legacy.normalFrom} – ${legacy.normalTo}${unit}`;
  }

  /** True when the range shown for a parameter is the frozen snapshot. */
  protected isSnapshot(parameter: TestParameter): boolean {
    return this.previousRanges().has(parameter._id);
  }

  protected submit(): void {
    if (!this.canSave()) return;

    // Only parameters that were actually filled in are sent.
    const items = this.entries()
      .filter((entry) => entry.value.trim().length > 0)
      .map((entry) => ({ parameterId: entry.parameter._id, value: entry.value.trim() }));

    this.saving.set(true);
    this.serverError.set(null);

    this.resultsApi
      .enter(this.item._id, { items, notes: this.notes().trim() || null })
      .subscribe({
        next: (result: ResultRow) => {
          // Criticals raise an alert server-side; say so, because someone now
          // has to acknowledge it before the workflow can move on.
          const critical = result.items?.some(
            (entry) => entry.flag === 'critical_low' || entry.flag === 'critical_high',
          );
          this.toaster.show({
            message: this.transloco.translate(
              critical ? 'lis.results.savedCritical' : 'lis.results.saved',
            ),
            icon: critical ? 'circle-warning' : 'circle-check',
            type: critical ? 'warning' : 'success',
          });
          this.dialogRef.close(true);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.serverError.set(
            error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
          );
        },
      });
  }

  protected close(): void {
    this.dialogRef.close(false);
  }

  protected readonly parameterIdOf = resultParameterId;
}
