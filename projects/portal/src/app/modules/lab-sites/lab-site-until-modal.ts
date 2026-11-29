import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Btn, Datepicker } from '@space/ui';
import { ModalShell } from '@space/ui-modal';

import { LabSiteRow, LabSitesApi } from './data-access/lab-sites.api';

export interface LabSiteUntilData {
  site: LabSiteRow;
}

/** A local `yyyy-MM-dd` — the shape the picker emits and is seeded with. */
function day(value: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

/**
 * The day a laboratory's page period ends: a paid year (+ one year from the
 * later of today and its current day), any day, or back to the free year — a
 * year after the customer joined.
 */
@Component({
  selector: 'app-lab-site-until-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, Datepicker, ReactiveFormsModule, LocalizedPipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="(site.name | localized) || site.code || ''" size="sm" variant="top">
        <form class="grid gap-4" [formGroup]="form" data-lab-site-until>
          <p class="text-sm text-ink-secondary">{{ t('portal.labSites.untilHint') }}</p>
          <sa-datepicker
            formControlName="until"
            [range]="false"
            format="yyyy-MM-dd"
            [can_clear]="false"
            [label]="t('portal.labSites.fields.until')"
          ></sa-datepicker>
          <div class="flex flex-wrap gap-2">
            <sa-btn icon="plus" (clicked)="addYear()" data-lab-site-add-year>{{ t('portal.labSites.addYear') }}</sa-btn>
            @if (site.untilSet) {
              <sa-btn (clicked)="freeYear()" data-lab-site-free-year>{{ t('portal.labSites.backToFreeYear') }}</sa-btn>
            }
          </div>
        </form>
        <div modalFooter class="flex justify-end gap-2">
          <sa-btn (clicked)="dialogRef.close(false)">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" [loading]="saving()" (clicked)="save(form.controls.until.value)" data-lab-site-until-save>{{ t('common.save') }}</sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class LabSiteUntilModal {
  protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
  protected readonly site = inject<LabSiteUntilData>(DIALOG_DATA).site;
  private readonly api = inject(LabSitesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly saving = signal(false);
  protected readonly form = new FormGroup({
    until: new FormControl<string | null>(this.site.until ? day(new Date(this.site.until)) : null),
  });

  /** A paid year: a year after the later of today and the current day — never a year lost to an early renewal. */
  protected addYear(): void {
    const current = this.form.controls.until.value ? new Date(`${this.form.controls.until.value}T00:00:00`) : new Date();
    const from = current.getTime() > Date.now() ? current : new Date();
    const next = new Date(from);
    next.setFullYear(next.getFullYear() + 1);
    this.form.controls.until.setValue(day(next));
  }

  protected freeYear(): void {
    this.save(null);
  }

  protected save(until: string | null): void {
    this.saving.set(true);
    this.api
      .setUntil(this.site.tenantId, until)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.dialogRef.close(true),
        error: () => this.saving.set(false),
      });
  }
}
