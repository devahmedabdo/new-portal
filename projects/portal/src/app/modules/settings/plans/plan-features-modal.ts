import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ModalShell } from '@space-ui/modal';
import { Btn, Option, SaControl, Select, ToastService } from '@space-ui/ui';

import { Id } from '../../../core/models/hd.models';
import { PlansApi } from '../data-access/settings.api';
import { PlanFeatureRow, PlanRow } from '../data-access/settings.models';

export interface PlanFeaturesData {
  plan: PlanRow;
}

/** A line being edited, before it is sent. */
interface DraftFeature {
  id: Id;
  name: string;
  extra_price: number | null;
  counter: number | null;
}

/**
 * Edit the add-ons on a plan.
 *
 * `plans/attach` replaces the whole set, so this builds the complete list and
 * sends it in one call — a line removed here is a line removed on the server.
 * Nothing is sent until the modal is saved, which is what makes it safe to
 * edit and delete rows freely first.
 *
 * The picker is fed by `plan-features` through the cache, which is the same
 * `select/plans/features` catalogue the sales form reads.
 */
@Component({
  selector: 'app-plan-features-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Btn, SaControl, Select, Option],
  templateUrl: './plan-features-modal.html',
})
export class PlanFeaturesModal {
  protected readonly plan = inject<PlanFeaturesData>(DIALOG_DATA).plan;
  protected readonly saving = signal(false);

  /** The set as it will be sent. Seeded from what the plan already carries. */
  protected readonly lines = signal<DraftFeature[]>(
    (this.plan.features ?? []).map((feature) => toDraft(feature)),
  );

  /** Ids already on the list, so the picker cannot add one twice. */
  protected readonly taken = computed(() => new Set(this.lines().map((line) => String(line.id))));

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(PlansApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = this.fb.group({
    id: this.fb.control<Id | null>(null, Validators.required),
    extra_price: this.fb.control<number | null>(null),
    counter: this.fb.control<number | null>(null),
  });

  /** Options come from the select's own fetch; this names the chosen one. */
  protected catalogue = signal<PlanFeatureRow[]>([]);

  protected addLine(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    const id = value.id as Id;
    if (this.taken().has(String(id))) return;

    this.lines.update((lines) => [
      ...lines,
      {
        id,
        name: this.nameOf(id),
        extra_price: value.extra_price,
        counter: value.counter,
      },
    ]);
    this.form.reset();
  }

  /** Pulls a line back into the form to be re-added, as the legacy did. */
  protected editLine(index: number): void {
    const line = this.lines()[index];
    if (!line) return;

    this.removeLine(index);
    this.form.setValue({
      id: line.id,
      extra_price: line.extra_price,
      counter: line.counter,
    });
  }

  protected removeLine(index: number): void {
    this.lines.update((lines) => lines.filter((_, at) => at !== index));
  }

  protected save(): void {
    if (this.saving()) return;
    this.saving.set(true);

    this.api
      .attachFeatures(
        this.plan.uuid,
        this.lines().map((line) => ({
          id: line.id,
          extra_price: line.extra_price,
          counter: line.counter,
        })),
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.toaster.show({
            message: this.transloco.translate('hd.settings.plans.servicesSaved'),
            icon: 'circle-check',
            type: 'success',
          });
          this.dialogRef.close(true);
        },
        error: () => this.saving.set(false),
      });
  }

  protected close(): void {
    this.dialogRef.close(false);
  }

  /**
   * The catalogue names a feature; the plan's own copy names it too. The
   * catalogue is preferred, and the existing line is the fallback for a
   * feature that has since been removed from it.
   */
  private nameOf(id: Id): string {
    const fromCatalogue = this.catalogue().find((entry) => String(entry.id) === String(id));
    if (fromCatalogue?.name) return fromCatalogue.name;

    const existing = this.plan.features?.find((feature) => String(feature.id) === String(id));
    return existing?.name ?? String(id);
  }
}

function toDraft(feature: PlanFeatureRow): DraftFeature {
  return {
    id: feature.id,
    name: feature.name ?? String(feature.id),
    extra_price: feature.extra_price != null ? Number(feature.extra_price) : null,
    counter: feature.counter != null ? Number(feature.counter) : null,
  };
}
