import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective, PermissionsService } from '@space/core-permissions';
import { Alert, Badge, Btn, SaControl, ToastService } from '@space/ui';
import { ModalShell } from '@space/ui-modal';
import { ReportHistogramView } from '@lab-shared/reports';
import { catchError, of } from 'rxjs';

import { PERM } from '../../core/permissions/perm-keys';
import { InstrumentMessagesApi } from './data-access/instruments.api';
import { ATTENTION_STATUSES, InstrumentMessageRow, statusColor } from './data-access/instruments.models';

interface MessageModalData {
  id: string;
}

/**
 * One message: what the analyser sent, what became of each value, and — when
 * it needs a person — the three ways to resolve it. The analyser's values are
 * never edited here; the result it reached is edited on the visit.
 */
@Component({
  selector: 'app-instrument-message-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, FormsModule, ModalShell, Btn, Badge, Alert, SaControl, HasPermDirective, ReportHistogramView],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.instruments.message.title')" size="lg" variant="top">
        @if (message(); as m) {
          <div class="grid gap-4" data-message-detail>
            <div class="flex flex-wrap items-center gap-2 text-sm">
              <sa-badge [color]="statusColor(m.status)">{{ t('lis.instruments.status.' + m.status) }}</sa-badge>
              <span class="text-ink-secondary">{{ m.receivedAt | date: 'medium' }}</span>
              <span class="text-ink-secondary">·</span>
              <span>{{ t('lis.instruments.message.sample') }}: <bdi class="font-mono">{{ m.sampleId || '—' }}</bdi></span>
              @if (m.visitCode) {
                <span class="text-ink-secondary">·</span>
                <span>{{ t('lis.instruments.message.visit') }}: <bdi class="font-mono">{{ m.visitCode }}</bdi></span>
              }
            </div>

            @if (m.records.length) {
              <div class="overflow-x-auto rounded-lg border border-edge">
                <table class="w-full text-sm">
                  <thead class="bg-panel-secondary text-xs text-ink-secondary">
                    <tr>
                      <th class="p-2 text-start">{{ t('lis.instruments.mapping.code') }}</th>
                      <th class="p-2 text-start">{{ t('lis.instruments.message.value') }}</th>
                      <th class="p-2 text-start">{{ t('lis.instruments.message.unit') }}</th>
                      <th class="p-2 text-start">{{ t('lis.instruments.message.flags') }}</th>
                      <th class="p-2 text-start">{{ t('lis.instruments.message.what') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of m.records; track $index) {
                      <tr class="border-t border-edge align-top">
                        <td class="p-2 font-mono">{{ r.code }}</td>
                        <td class="p-2 font-mono">
                          {{ r.value }}
                          @for (other of r.alternatives || []; track $index) {
                            <!-- The same result in another unit, as the analyser wrote it. -->
                            <div class="text-xs text-ink-secondary">{{ other.value }} {{ other.unit }}</div>
                          }
                        </td>
                        <td class="p-2 text-ink-secondary">{{ r.unit || '' }}</td>
                        <td class="p-2">{{ (r.flags || []).join(' ') }}</td>
                        <td class="p-2 text-xs">
                          <div>{{ fate(m, r.code, t) }}</div>
                          @if (manualOf(m, r.code); as done) {
                            <div class="mt-1 font-medium text-success-600" data-message-manual-done>
                              ✓ {{ t('lis.instruments.message.enteredManually', { value: done.value }) }}
                            </div>
                          } @else if (canEnter() && m.visit && isRefused(m, r.code)) {
                            <!-- The analyser could not enter it: the person types it here, as their own entry. -->
                            <div class="mt-2 flex flex-wrap items-start gap-2" data-message-manual>
                              <sa-control class="w-28" [ngModel]="typed()[r.code] || ''" (ngModelChange)="type(r.code, $event)"
                                [placeholder]="t('lis.instruments.message.manualValue')" data-message-manual-value></sa-control>
                              <sa-btn variant="primary" color="success" icon="save" [loading]="entering() === r.code"
                                [disabled]="!(typed()[r.code] || '').trim()" (clicked)="enter(r.code)" data-message-manual-save>
                                {{ t('lis.instruments.message.enterManually') }}
                              </sa-btn>
                            </div>
                            @if (enterFailed() === r.code) {
                              <div class="mt-1 text-error-500" data-message-manual-error>{{ t('lis.instruments.message.manualRefused') }}</div>
                            }
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }

            @if (m.outcome.applied.length) {
              <div class="flex flex-wrap items-center gap-2 text-sm">
                <span class="font-medium">{{ t('lis.instruments.message.appliedTo') }}</span>
                @for (a of m.outcome.applied; track a.visitItem) {
                  <sa-badge color="success" class="ms-1">{{ a.testName || a.test }}</sa-badge>
                }
              </div>
            }
            @for (s of m.outcome.skipped; track $index) {
              <sa-alert color="warning">{{ (s.testName || '') + ' — ' + t('lis.instruments.reason.' + s.reason) }}</sa-alert>
            }

            @if (m.status === 'unread') {
              <!-- Nothing was read: the fix is the analyser's reading settings, tried on this very message. -->
              <sa-alert color="warning" icon="triangle-info" data-message-unread>
                <div class="grid gap-2">
                  <div class="font-medium">{{ t('lis.instruments.message.unreadTitle') }}</div>
                  <p class="text-sm">{{ t('lis.instruments.message.unreadHint') }}</p>
                  @if (m.instrument) {
                    <div *appHasPerm="PERM.instrumentsUpdate">
                      <sa-btn variant="primary" icon="search" (clicked)="fixReading(m)" data-message-fix-reading>
                        {{ t('lis.instruments.message.fixReading') }}
                      </sa-btn>
                    </div>
                  }
                </div>
              </sa-alert>
            }

            @if (canResolve() && m.status === 'unread') {
              <div class="flex flex-wrap gap-2" *appHasPerm="PERM.instrumentMessagesUpdate">
                <sa-btn variant="edge" color="error" icon="x" [loading]="busy() === 'dismiss'" (clicked)="dismiss()">
                  {{ t('lis.instruments.message.dismiss') }}
                </sa-btn>
              </div>
            } @else if (canResolve()) {
              <div class="grid gap-3 rounded-lg border border-edge p-3" *appHasPerm="PERM.instrumentMessagesUpdate" data-message-actions>
                <div class="text-sm font-medium">{{ t('lis.instruments.message.resolve') }}</div>
                <div class="flex flex-wrap items-end gap-2">
                  <sa-control class="grow" [label]="t('lis.instruments.message.assignTo')" [(ngModel)]="visitCode"
                    [placeholder]="'V-00001'" data-message-visit></sa-control>
                  <sa-btn variant="primary" color="success" icon="link" [loading]="busy() === 'assign'"
                    [disabled]="!visitCode.trim()" (clicked)="assign()">{{ t('lis.instruments.message.assign') }}</sa-btn>
                </div>
                <div class="flex flex-wrap gap-2">
                  <sa-btn variant="edge" icon="reload" [loading]="busy() === 'retry'" (clicked)="retry()">
                    {{ t('lis.instruments.message.retry') }}
                  </sa-btn>
                  <sa-btn variant="edge" color="error" icon="x" [loading]="busy() === 'dismiss'" (clicked)="dismiss()">
                    {{ t('lis.instruments.message.dismiss') }}
                  </sa-btn>
                </div>
                <p class="text-xs text-ink-secondary">{{ t('lis.instruments.message.resolveHint') }}</p>
              </div>
            }

            @if (m.histograms?.length) {
              <!--
                Its histograms, as the server read them: a curve is drawn as the
                report draws it; an image is stored and goes to the report; one
                that could not be read shows the start of what came.
              -->
              <section class="grid gap-2" data-message-histograms>
                <span class="text-sm font-medium text-ink">{{ t('lis.instruments.histograms.title') }}</span>
                <ul class="grid gap-2">
                  @for (h of m.histograms; track $index) {
                    <li class="rounded-lg border border-edge p-2 text-sm" [attr.data-message-histogram]="h.kind">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="font-medium">{{ t('lis.instruments.histograms.kinds.' + h.kind) }}</span>
                        <bdi class="font-mono text-xs text-ink-secondary">{{ h.code }}{{ h.name ? ' · ' + h.name : '' }}</bdi>
                        <sa-badge [color]="h.format === 'unreadable' ? 'warning' : 'success'">
                          {{ t('lis.instruments.histograms.format.' + h.format, { points: h.points?.length ?? 0 }) }}
                        </sa-badge>
                      </div>
                      @if (h.format === 'data') {
                        <div class="mt-2 max-w-xs rounded bg-white p-2 text-black">
                          <figure labReportHistogram [histogram]="{ kind: h.kind, name: h.name, points: h.points, lines: h.lines }"></figure>
                        </div>
                      } @else if (h.format === 'unreadable' && h.preview) {
                        <pre class="mt-2 overflow-auto rounded bg-panel-secondary p-2 text-xs" dir="ltr">{{ h.preview }}</pre>
                      }
                    </li>
                  }
                </ul>
              </section>
            }

            @if (m.raw) {
              <!-- Open on an unread message: the raw text is all there is to look at. -->
              <details [open]="m.status === 'unread'">
                <summary class="cursor-pointer text-sm text-ink-secondary">{{ t('lis.instruments.message.raw') }}</summary>
                <pre class="mt-2 max-h-72 overflow-auto rounded-lg bg-panel-secondary p-3 text-xs" dir="ltr">{{ m.raw }}</pre>
              </details>
            }
          </div>
        } @else {
          <p class="text-sm text-ink-secondary">{{ t('common.loading') }}</p>
        }
      </sa-modal-shell>
    </ng-container>
  `,
})
export class InstrumentMessageModal {
  protected readonly PERM = PERM;
  protected readonly statusColor = statusColor;

  private readonly api = inject(InstrumentMessagesApi);
  private readonly ref = inject(DialogRef);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionsService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly data = inject<MessageModalData>(DIALOG_DATA);

  /** `undefined` while loading, `null` when it could not be read. */
  private readonly loaded = toSignal(this.api.get(this.data.id).pipe(catchError(() => of(null))));
  private readonly updated = signal<InstrumentMessageRow | null>(null);
  protected readonly message = computed(() => this.updated() ?? this.loaded() ?? null);
  protected readonly canResolve = computed(() => {
    const m = this.message();
    return !!m && m.kind === 'result' && ATTENTION_STATUSES.includes(m.status);
  });
  protected readonly busy = signal<'' | 'assign' | 'retry' | 'dismiss'>('');
  protected visitCode = '';

  /**
   * Typing a value from the message IS entering a result: both permissions,
   * as the server asks (the directive's list means "any", so it is checked here).
   */
  protected readonly canEnter = computed(() =>
    this.permissions.hasAll([PERM.instrumentMessagesUpdate, PERM.resultsCreate]),
  );
  /** What the person has typed, per code. */
  protected readonly typed = signal<Record<string, string>>({});
  /** The code being entered now, and the one the server last refused. */
  protected readonly entering = signal('');
  protected readonly enterFailed = signal('');

  protected type(code: string, value: string | null): void {
    this.typed.update((all) => ({ ...all, [code]: value ?? '' }));
    if (this.enterFailed() === code) this.enterFailed.set('');
  }

  /** A code the analyser's value could not be entered for — the place to type it. */
  protected isRefused(m: InstrumentMessageRow, code: string): boolean {
    return m.outcome.refused.some((r) => r.code === code);
  }

  /** What a person already typed for this code from this message. */
  protected manualOf(m: InstrumentMessageRow, code: string) {
    const key = code.trim().toUpperCase();
    return (m.manualEntries ?? []).find((e) => e.code.trim().toUpperCase() === key) ?? null;
  }

  /** The person's own entry, on the message's visit — the same validation as the result form. */
  protected enter(code: string): void {
    const value = (this.typed()[code] ?? '').trim();
    if (!value) return;
    this.entering.set(code);
    this.enterFailed.set('');
    this.api.enter(this.data.id, code, value).subscribe({
      next: (row) => {
        this.entering.set('');
        this.updated.set(row);
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('lis.instruments.message.enteredManually', { value }),
          type: 'success',
        });
        // Nothing left for a person: the message is resolved, and the inbox moves on.
        if (!ATTENTION_STATUSES.includes(row.status)) this.ref.close(true);
      },
      error: () => {
        this.entering.set('');
        this.enterFailed.set(code);
      },
    });
  }

  /** What became of one code — applied, refused and why, unmapped, not ordered. */
  protected fate(m: InstrumentMessageRow, code: string, t: (key: string) => string): string {
    const o = m.outcome;
    const refused = o.refused.find((r) => r.code === code);
    if (refused) return `${t('lis.instruments.reason.' + refused.reason)}${refused.detail ? ` (${refused.detail})` : ''}`;
    if (o.applied.some((a) => a.codes.includes(code))) return t('lis.instruments.fate.applied');
    if (o.unmappedCodes.includes(code)) return t('lis.instruments.fate.unmapped');
    if (o.notOrdered.includes(code)) return t('lis.instruments.fate.notOrdered');
    return '';
  }

  /** To the analyser's reading tab, opened on this message — where the fix is tried before it is saved. */
  protected fixReading(m: InstrumentMessageRow): void {
    this.ref.close();
    void this.router.navigate(['/instruments'], { queryParams: { instrument: m.instrument, reading: m._id } });
  }

  protected assign(): void {
    this.run('assign', this.api.assign(this.data.id, this.visitCode.trim()));
  }

  protected retry(): void {
    this.run('retry', this.api.retry(this.data.id));
  }

  protected dismiss(): void {
    this.run('dismiss', this.api.dismiss(this.data.id), true);
  }

  private run(kind: 'assign' | 'retry' | 'dismiss', call: ReturnType<InstrumentMessagesApi['retry']>, close = false): void {
    this.busy.set(kind);
    call.subscribe({
      next: (row) => {
        this.busy.set('');
        this.updated.set(row);
        if (close || !ATTENTION_STATUSES.includes(row.status)) this.ref.close(true);
      },
      error: () => this.busy.set(''),
    });
  }
}
