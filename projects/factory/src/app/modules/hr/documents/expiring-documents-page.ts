import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Badge, Btn, Kpi, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { FilterPanel } from '../../../shared/filter-panel/filter-panel';
import { EmployeeDocumentsApi } from '../data-access/hr.api';
import { ExpiringDocuments, expiryColor } from '../data-access/hr.models';

/**
 * The windows worth one click. A week is "what expires before I am back", a
 * month is the default notice period, and the longer two are what a renewal
 * budget is planned against.
 */
const WINDOWS: readonly number[] = [7, 30, 60, 90];

/** What the screen opens on, and what Reset goes back to. */
const DEFAULT_WINDOW = 30;

/**
 * Documents needing renewal (`/hr/documents/expiring`) — the list HR actually
 * works from.
 *
 * Expired AND expiring-soon in one call, most urgent first, because chasing them
 * is one job rather than two. `windowDays` defaults to 30: enough notice to renew
 * a residency permit, short enough that the list stays actionable.
 *
 * Documents with NO expiry date never appear here at all — a birth certificate
 * does not lapse, and padding the list with things that cannot expire is how a
 * work permit gets lost in it.
 */
@Component({
  selector: 'app-expiring-documents-page',
  templateUrl: './expiring-documents-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    DatePipe,
    SaControl,
    Select,
    Option,
    Btn,
    Badge,
    Alert,
    Kpi,
    FilterPanel,
  ],
})
export class ExpiringDocumentsPage {
  protected readonly expiryColor = expiryColor;
  protected readonly loading = signal(true);
  protected readonly result = signal<ExpiringDocuments | null>(null);

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(EmployeeDocumentsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly filters = this.fb.group({
    windowDays: this.fb.control<number | string>(DEFAULT_WINDOW),
    state: this.fb.control<'' | 'expired' | 'expiring_soon'>(''),
    employeeId: this.fb.control<ObjectId | null>(null),
  });

  protected readonly windows = WINDOWS;

  /**
   * The filter values as a signal. A reactive form is not one, and the applied
   * count, the chosen window chip and the disabled Reset all read from it.
   */
  private readonly value = signal(this.filters.getRawValue());

  /** The window chip to show as chosen, or none when the number was typed. */
  protected readonly activeWindow = computed<number | null>(() => {
    const days = Number(this.value().windowDays);
    return WINDOWS.includes(days) ? days : null;
  });

  /** Filters set to something other than their default — the panel count. */
  protected readonly applied = computed(() => {
    const { windowDays, state, employeeId } = this.value();
    let count = 0;
    if (Number(windowDays) !== DEFAULT_WINDOW) count += 1;
    if (state) count += 1;
    if (employeeId) count += 1;
    return count;
  });

  constructor() {
    this.filters.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.value.set(this.filters.getRawValue()));

    this.load();
  }

  /**
   * A window chip reloads on the spot. This screen already loads on open, so
   * asking for a second click to see the same list over a different window
   * would be asking for nothing.
   */
  protected chooseWindow(days: number): void {
    this.filters.patchValue({ windowDays: days });
    this.load();
  }

  protected reset(): void {
    this.filters.reset({ windowDays: DEFAULT_WINDOW, state: '', employeeId: null });
    this.load();
  }

  protected load(): void {
    const { windowDays, state, employeeId } = this.filters.getRawValue();
    const days = Number(windowDays);

    this.loading.set(true);
    this.api
      .expiring({
        windowDays: Number.isFinite(days) && days > 0 ? Math.trunc(days) : undefined,
        state: state || undefined,
        employeeId: employeeId ?? undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.result.set(result);
          this.loading.set(false);
        },
        error: () => {
          this.result.set(null);
          this.loading.set(false);
        },
      });
  }
}
