import { DIALOG_DATA } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { LangService, localize } from '@space/core-translate';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, Icon, Loading } from '@space/ui';

import { ObjectId } from '../../../core/models/lis.models';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { VisitsApi } from '../data-access/visits.api';
import { VisitEvent, VisitEventKind } from '../data-access/visits.models';

export interface VisitHistoryModalData {
  visitId: ObjectId;
  code: string;
}

const ICONS: Record<VisitEventKind, string> = {
  registered: 'user-add',
  collected: 'check-mark',
  rejected: 'unavailable',
  cultureReading: 'flask',
  resultEntered: 'edit',
  resultApproved: 'double-check',
  paid: 'money-in',
  paymentCancelled: 'money-out',
  whatsappSent: 'whatsapp',
  cancelled: 'x',
};

/** Written out in full here, so Tailwind finds the class. */
const TONES: Partial<Record<VisitEventKind, string>> = {
  rejected: 'bg-error-100 text-error-700 dark:bg-error-900/40 dark:text-error-300',
  paymentCancelled: 'bg-error-100 text-error-700 dark:bg-error-900/40 dark:text-error-300',
  cancelled: 'bg-error-100 text-error-700 dark:bg-error-900/40 dark:text-error-300',
  resultApproved: 'bg-success-100 text-success-700 dark:bg-success-900/40 dark:text-success-300',
  paid: 'bg-success-100 text-success-700 dark:bg-success-900/40 dark:text-success-300',
  whatsappSent: 'bg-success-100 text-success-700 dark:bg-success-900/40 dark:text-success-300',
};

interface Row {
  key: string;
  kind: VisitEventKind;
  icon: string;
  tone: string;
  at: string;
  /** A person's name; null when nobody did it (an analyser) or nobody was recorded. */
  by: string | null;
  analyser: string | null;
  tests: string;
  detail: Record<string, unknown>;
}

/**
 * Everything that happened to a visit, oldest first, each with WHO did it
 * (the owner, 2026-12-02): registered, its samples drawn or turned away, each
 * result entered — by a person or an analyser — and approved, the payments
 * and their cancelling, the WhatsApp sends, the visit's own cancelling. Built
 * on the server from what each step already stamps (`GET /visits/:id/history`).
 */
@Component({
  selector: 'app-visit-history-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, MoneyPipe, ModalShell, Alert, Btn, Icon, Loading],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.visits.history.title')" [subtitle]="data.code" size="md" variant="top">
        @if (loading()) {
          <sa-loading></sa-loading>
        } @else if (error(); as message) {
          <sa-alert color="error" class="mb-3 block">{{ message }}</sa-alert>
          <sa-btn icon="reload" (clicked)="load()">{{ t('common.retry') }}</sa-btn>
        } @else {
          <ol class="relative grid gap-3 border-s border-edge ps-5" data-visit-history>
            @for (row of rows(); track row.key) {
              <li class="relative" [attr.data-visit-event]="row.kind">
                <span class="absolute -start-[1.95rem] top-0 grid size-7 place-items-center rounded-full ring-4 ring-panel {{ row.tone }}"
                  aria-hidden="true">
                  <sa-icon [icon]="row.icon" [size]="14"></sa-icon>
                </span>
                <div class="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p class="text-sm font-medium text-ink">{{ t('lis.visits.history.kinds.' + row.kind) }}</p>
                  <time class="text-xs text-ink-secondary" dir="ltr">{{ row.at | date: 'yyyy-MM-dd HH:mm' }}</time>
                </div>
                <p class="text-xs text-ink-secondary" data-visit-event-by>
                  @if (row.analyser) {
                    {{ t('lis.visits.history.byAnalyser', { name: row.analyser }) }}
                  } @else if (row.by) {
                    {{ t('lis.visits.history.by', { name: row.by }) }}
                  } @else {
                    {{ t('lis.visits.history.nobody') }}
                  }
                </p>
                @if (row.tests) {
                  <p class="mt-0.5 text-xs text-ink">{{ row.tests }}</p>
                }
                @switch (row.kind) {
                  @case ('rejected') {
                    <p class="mt-0.5 text-xs text-error-700 dark:text-error-300">
                      {{ t('lis.visits.rejectSamples.reasons.' + row.detail['reason']) }}
                      @if (row.detail['note']) { · {{ row.detail['note'] }} }
                    </p>
                  }
                  @case ('cultureReading') {
                    <p class="mt-0.5 text-xs text-ink-secondary">{{ t('lis.cultures.stage.' + row.detail['stage']) }}</p>
                  }
                  @case ('resultEntered') {
                    @if (row.detail['amended']) {
                      <p class="mt-0.5 text-xs text-warning-700 dark:text-warning-300">
                        {{ t('lis.visits.history.amended') }}
                        @if (row.detail['reason']) { · {{ row.detail['reason'] }} }
                      </p>
                    }
                  }
                  @case ('paid') {
                    <p class="mt-0.5 text-xs text-ink">
                      {{ asNumber(row.detail['amount']) | money }} · {{ t('lis.paymentMethod.' + row.detail['method']) }}
                    </p>
                  }
                  @case ('paymentCancelled') {
                    <p class="mt-0.5 text-xs text-ink">
                      {{ asNumber(row.detail['amount']) | money }}
                      @if (row.detail['reason']) { · {{ row.detail['reason'] }} }
                    </p>
                  }
                  @case ('whatsappSent') {
                    <p class="mt-0.5 text-xs text-ink-secondary">
                      <span dir="ltr">{{ row.detail['phone'] }}</span>
                      @if (row.detail['status']) { · {{ t('lis.whatsapp.status.' + row.detail['status']) }} }
                    </p>
                  }
                  @case ('cancelled') {
                    @if (row.detail['reason']) {
                      <p class="mt-0.5 whitespace-pre-line text-xs text-ink-secondary">{{ row.detail['reason'] }}</p>
                    }
                  }
                }
              </li>
            } @empty {
              <li class="text-sm text-ink-secondary">{{ t('common.noData') }}</li>
            }
          </ol>
        }
      </sa-modal-shell>
    </ng-container>
  `,
})
export class VisitHistoryModal {
  protected readonly data = inject<VisitHistoryModalData>(DIALOG_DATA);
  private readonly api = inject(VisitsApi);
  private readonly langService = inject(LangService);
  private readonly transloco = inject(TranslocoService);

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  private readonly events = signal<VisitEvent[]>([]);

  protected readonly rows = computed<Row[]>(() => {
    const lang = this.langService.lang() as 'ar' | 'en';
    const text = (value: unknown) => (value && typeof value === 'object' ? localize(value as never, lang) : String(value ?? ''));
    return this.events().map((event, index) => {
      const detail = event.detail ?? {};
      const analyser = detail['analyser'];
      return {
        key: `${index}-${event.kind}`,
        kind: event.kind,
        icon: ICONS[event.kind] ?? 'dot',
        tone: TONES[event.kind] ?? 'bg-panel-secondary text-ink-secondary',
        at: event.at,
        by: event.by ? text(event.by.name) || event.by.username || null : null,
        // `true` when the analyser was not named.
        analyser: analyser ? (typeof analyser === 'string' ? analyser : '—') : null,
        tests: (event.tests ?? []).map(text).filter(Boolean).join(' · '),
        detail,
      };
    });
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.history(this.data.visitId).subscribe({
      next: (history) => {
        this.events.set(history?.events ?? []);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(error instanceof ApiError && error.message ? error.message : this.transloco.translate('common.loadError'));
        this.loading.set(false);
      },
    });
  }

  protected asNumber(value: unknown): number | null {
    return typeof value === 'number' ? value : null;
  }
}
