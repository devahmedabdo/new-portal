import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Option, Select, Selection, ToastService } from '@space/ui';

import { ObjectId } from '../../core/models/lis.models';
import { MergeApi } from './data-access/merge.api';
import { HOLDS_ORDER, MAX_MERGED, MergeKind, MergeResult, PatientReviewRecord, ReviewRecord } from './data-access/merge.models';
import { defaultOption, FieldOption, fieldOptions, MERGE_FIELDS, MergeField, mergeWarnings, profileOf, suggestedKeep } from './merge-fields';

export interface MergeReviewData {
  kind: MergeKind;
  /** The records to put side by side — a group from the duplicates list, or rows picked on a list. */
  ids: ObjectId[];
}

/** A field of the record kept, with what it may become. */
interface FieldRow {
  field: MergeField;
  options: FieldOption[];
  chosen: FieldOption | null;
  /** The kept record's own value is not what it will hold. */
  changes: boolean;
}

/**
 * The records side by side, and the merge — `/merge/<kind>`'s one write.
 *
 * Two steps, because a merge has no undo. REVIEW: the person picks the record
 * kept and ticks every record they know is the same person; nothing starts
 * ticked, whatever the names say (the owner, 2026-12-01: merging is manual
 * only). Where the ticked records disagree on a field, the person picks the
 * value the kept record will hold. CONFIRM: exactly what will move, what the
 * kept record will change, and what will be deleted — and a box saying they
 * checked — before the one button that does it.
 *
 * Files of both sexes take, by default, the sex with the most visits (the
 * owner, 2026-12-01) — the same rule the merge of a whole list applies; the
 * person sees it, and may pick the other, in the fields below the table.
 *
 * Closes with the `MergeResult`, or nothing when cancelled.
 */
@Component({
  selector: 'app-merge-review-modal',
  templateUrl: './merge-review-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, ModalShell, Btn, Alert, Badge, Selection, Select, Option],
})
export class MergeReviewModal {
  private readonly data = inject<MergeReviewData>(DIALOG_DATA);
  private readonly ref = inject<DialogRef<MergeResult | undefined>>(DialogRef);
  private readonly api = inject(MergeApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly kind: MergeKind = this.data.kind;
  protected readonly isPatients = this.kind === 'patients';
  protected readonly fields = MERGE_FIELDS[this.kind];
  protected readonly holdsOrder = HOLDS_ORDER[this.kind];
  protected readonly maxMerged = MAX_MERGED;

  protected readonly records = signal<ReviewRecord[]>([]);
  /** Asked for, and no longer a live record — merged or deleted meanwhile. */
  protected readonly missing = signal<ObjectId[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly keepId = signal<ObjectId | null>(null);
  protected readonly ticked = signal<ReadonlySet<ObjectId>>(new Set());
  /** The option the person picked per field; a field not here is on its default. */
  private readonly picked = signal<ReadonlyMap<string, string>>(new Map());

  protected readonly step = signal<'review' | 'confirm'>('review');
  protected readonly sure = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);

  protected readonly kept = computed(() => this.records().find((record) => record._id === this.keepId()) ?? null);
  /** The records to fold into the one kept, in the order listed. */
  protected readonly merging = computed(() =>
    this.records().filter((record) => record._id !== this.keepId() && this.ticked().has(record._id)),
  );
  protected readonly others = computed(() => this.records().filter((record) => record._id !== this.keepId()));
  protected readonly allTicked = computed(() => this.others().length > 0 && this.merging().length === this.others().length);

  protected readonly fieldRows = computed<FieldRow[]>(() => {
    const kept = this.kept();
    if (!kept) return [];
    const picked = this.picked();
    return this.fields.map((field) => {
      const options = fieldOptions(field, kept, this.merging());
      const chosen =
        options.find((option) => option.id === picked.get(field.key)) ?? defaultOption(field, kept, options, [kept, ...this.merging()]);
      const own = field.value(kept);
      const changes = !!chosen && JSON.stringify(chosen.value ?? null) !== JSON.stringify(own ?? null);
      return { field, options, chosen, changes };
    });
  });

  /** Only the fields with something to decide or something that changes. */
  protected readonly decisions = computed(() => this.fieldRows().filter((row) => row.options.length > 1 || row.changes));

  protected readonly warnings = computed(() => {
    const kept = this.kept();
    return kept && this.merging().length ? mergeWarnings(this.kind, [kept, ...this.merging()]) : [];
  });

  /** The files to merge are of both sexes — patients only. */
  protected readonly mixedSex = computed(() => {
    const kept = this.kept();
    if (!this.isPatients || !kept) return false;
    return new Set([kept, ...this.merging()].map((record) => (record as PatientReviewRecord).gender)).size > 1;
  });

  /** The sex the kept file will carry, where the files are of both. */
  protected readonly chosenSex = computed(() => {
    if (!this.mixedSex()) return null;
    const row = this.fieldRows().find((candidate) => candidate.field.key === 'gender');
    return (row?.chosen?.value as string | undefined) ?? null;
  });

  /** Once the person has said which sex, the "both sexes" warning has had its answer. */
  protected readonly confirmWarnings = computed(() =>
    this.warnings().filter((warning) => !(warning.key === 'mixedSex' && this.chosenSex())),
  );

  /** Everything the ticked records hold, which moves to the one kept. */
  protected readonly moving = computed(() =>
    this.holdsOrder
      .map((collection) => ({
        collection,
        count: this.merging().reduce((sum, record) => sum + (record.holds[collection] ?? 0), 0),
      }))
      .filter((row) => row.count > 0),
  );

  constructor() {
    this.load(this.data.ids);
  }

  /** After a failed read: the records on screen, or the ones first asked for. */
  protected retry(): void {
    this.load(this.records().length ? this.records().map((record) => record._id) : this.data.ids);
  }

  protected load(ids: readonly ObjectId[]): void {
    if (!ids.length) {
      // A merge by hand starts empty: its picker adds each record.
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.loadError.set(null);
    this.api
      .review(this.kind, ids)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (review) => {
          this.records.set(review.records);
          this.missing.set(review.missing);
          const live = new Set(review.records.map((record) => record._id));
          this.ticked.update((ticked) => new Set([...ticked].filter((id) => live.has(id))));
          if (!this.keepId() || !live.has(this.keepId()!)) this.keepId.set(suggestedKeep(review.records)?._id ?? null);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          this.loadError.set(this.messageOf(error, 'common.loadError'));
          this.loading.set(false);
        },
      });
  }

  /** A record found by hand — a spelling the duplicates list could not match — added and ticked. */
  protected add(value: unknown): void {
    const id = value ? String(value) : '';
    if (!id || this.records().some((record) => record._id === id)) return;
    if (this.records().length > this.maxMerged) return;
    this.ticked.update((ticked) => new Set([...ticked, id]));
    this.load([...this.records().map((record) => record._id), id]);
  }

  protected keep(id: ObjectId): void {
    this.keepId.set(id);
    // The kept record cannot also be merged away.
    this.ticked.update((ticked) => new Set([...ticked].filter((other) => other !== id)));
    this.picked.set(new Map());
  }

  protected tick(id: ObjectId, on: boolean): void {
    this.ticked.update((ticked) => {
      const next = new Set(ticked);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  protected tickAll(on: boolean): void {
    this.ticked.set(new Set(on ? this.others().map((record) => record._id) : []));
  }

  protected choose(field: MergeField, optionId: string): void {
    this.picked.update((picked) => new Map(picked).set(field.key, optionId));
  }

  protected display(field: MergeField, value: unknown): string {
    return field.display(value, (key, params) => this.transloco.translate(key, params));
  }

  protected valueOf(field: MergeField, record: ReviewRecord): string {
    return this.display(field, field.value(record));
  }

  protected code(record: ReviewRecord): string | null {
    return (record as PatientReviewRecord).code ?? null;
  }

  protected label(record: ReviewRecord | null): string {
    if (!record) return '';
    const code = this.code(record);
    return code ? `${code} · ${record.name}` : record.name;
  }

  protected toConfirm(): void {
    if (!this.kept() || !this.merging().length) return;
    this.sure.set(false);
    this.saveError.set(null);
    this.step.set('confirm');
  }

  protected merge(): void {
    const kept = this.kept();
    if (!kept || !this.merging().length || !this.sure() || this.saving()) return;
    const chosen = new Map(this.fieldRows().map((row) => [row.field.key, row.chosen]));
    const profile = profileOf(this.fields, kept, chosen);
    this.saving.set(true);
    this.saveError.set(null);
    this.api
      .merge(this.kind, {
        keep: kept._id,
        merge: this.merging().map((record) => record._id),
        ...(Object.keys(profile).length ? { profile } : {}),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          this.toaster.show({
            icon: 'badge-check',
            type: 'success',
            message: this.transloco.translate(`lis.merge.${this.kind}.done`, {
              count: result.merged,
              kept: result.kept.code ?? result.kept.name,
            }),
          });
          this.ref.close(result);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.saveError.set(this.messageOf(error, 'common.error'));
        },
      });
  }

  protected close(): void {
    this.ref.close(undefined);
  }

  private messageOf(error: unknown, fallbackKey: string): string {
    if (error instanceof ApiValidationError) {
      const details = Object.values(error.errors ?? {}).flat().filter(Boolean);
      return details.length ? details.join(' ') : error.message;
    }
    return error instanceof ApiError ? error.message : this.transloco.translate(fallbackKey);
  }
}
