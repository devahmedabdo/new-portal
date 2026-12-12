import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Btn, Loading, Option, Select } from '@space/ui';

import { VISIT_STATUSES, VisitStatus } from '../../../core/models/lis.enums';
import { DoctorTitlePipe } from '../../../shared/doctor-title/doctor-title.pipe';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { VisitDoctor, VisitRow } from '../../visits/data-access/visits.models';

/** Rows drawn at a time; "show more" adds another run. */
export const TAB_PAGE = 20;

type VisitInvoice = { _id: string; code?: string; status?: string; total?: number; remainingAmount?: number };

/**
 * The patient's visits, newest first — from the page's one read of the
 * history, filtered here by status. A row opens the visit in the worklist,
 * where everything that changes it lives: this is the record, not a second
 * visit editor.
 */
@Component({
  selector: 'app-patient-visits-tab',
  templateUrl: './patient-visits-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    ReactiveFormsModule,
    DatePipe,
    LocalizedPipe,
    MoneyPipe,
    DoctorTitlePipe,
    Btn,
    Loading,
    Select,
    Option,
    StatusBadge,
  ],
})
export class PatientVisitsTab {
  readonly visits = input<VisitRow[] | null>(null);
  readonly loading = input(false);

  protected readonly statuses = VISIT_STATUSES;

  private readonly router = inject(Router);

  protected readonly status = new FormControl<VisitStatus | ''>('', { nonNullable: true });
  private readonly statusValue = toSignal(this.status.valueChanges, { initialValue: this.status.value });

  protected readonly shown = signal(TAB_PAGE);

  protected readonly filtered = computed(() => {
    const status = this.statusValue();
    const visits = this.visits() ?? [];
    return status ? visits.filter((visit) => visit.status === status) : visits;
  });

  protected readonly rows = computed(() => this.filtered().slice(0, this.shown()));

  protected showMore(): void {
    this.shown.update((count) => count + TAB_PAGE);
  }

  protected open(visit: VisitRow): void {
    void this.router.navigate(['/visits'], { queryParams: { selected: visit._id } });
  }

  protected doctor(visit: VisitRow): VisitDoctor | null {
    return visit.doctor && typeof visit.doctor !== 'string' ? visit.doctor : null;
  }

  protected invoice(visit: VisitRow): VisitInvoice | null {
    return visit.invoice && typeof visit.invoice !== 'string' ? visit.invoice : null;
  }
}
