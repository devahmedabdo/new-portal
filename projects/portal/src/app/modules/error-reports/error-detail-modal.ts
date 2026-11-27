import { DatePipe } from '@angular/common';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ModalShell } from '@space/ui-modal';
import { Alert, Badge, Btn, Loading } from '@space/ui';

import { PERM } from '../../core/permissions/perm-keys';
import { ErrorReportsApi } from './data-access/error-reports.api';
import { ErrorGroupDetail, ErrorState } from './data-access/error-reports.models';

export interface ErrorDetailData {
  id: string;
}

/**
 * One error: what it is, where, how often and at whom, its stack (decoded to
 * files and lines when it came from a laboratory's own server whose release's
 * symbols the platform holds), its latest occurrences — and the decision.
 * Closes with the new state when one was set, so the list refreshes.
 */
@Component({
  selector: 'app-error-detail-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Badge, Btn, Alert, Loading, HasPermDirective, DatePipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('portal.errors.detailTitle')" size="lg" variant="top">
        @if (loading()) {
          <sa-loading classes="h-40"></sa-loading>
        } @else if (failed()) {
          <sa-alert color="error">{{ t('portal.errors.loadFailed') }}</sa-alert>
        } @else if (group(); as g) {
          <div class="grid gap-4" data-error-detail>
            <div>
              <h3 class="break-words text-base font-semibold text-ink">{{ g.title }}</h3>
              <p class="mt-1 font-mono text-xs text-ink-secondary">{{ g.where || '—' }}</p>
            </div>

            <dl class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt class="text-xs text-ink-secondary">{{ t('portal.errors.fields.app') }}</dt>
                <dd>{{ t('portal.errors.apps.' + g.app) }}</dd>
              </div>
              <div>
                <dt class="text-xs text-ink-secondary">{{ t('portal.errors.fields.count') }}</dt>
                <dd class="font-semibold">{{ g.count }}</dd>
              </div>
              <div>
                <dt class="text-xs text-ink-secondary">{{ t('portal.errors.fields.firstSeen') }}</dt>
                <dd>{{ g.firstSeenAt | date: 'yyyy-MM-dd HH:mm' }}</dd>
              </div>
              <div>
                <dt class="text-xs text-ink-secondary">{{ t('portal.errors.fields.lastSeen') }}</dt>
                <dd>{{ g.lastSeenAt | date: 'yyyy-MM-dd HH:mm' }}</dd>
              </div>
            </dl>

            <div class="flex flex-wrap gap-1.5">
              <sa-badge [color]="g.deployment === 'offline' ? 'warning' : 'primary'" [full_rounded]="true">{{ t('portal.errors.deployments.' + g.deployment) }}</sa-badge>
              @for (tenant of g.tenants; track tenant) {
                <sa-badge color="neutral" [full_rounded]="true">{{ tenant }}</sa-badge>
              }
              @for (version of g.versions; track version) {
                <sa-badge color="secondary" [full_rounded]="true">v{{ version }}</sa-badge>
              }
              @if (g.reopened) {
                <sa-badge color="error" [full_rounded]="true">{{ t('portal.errors.reopened', { count: g.reopened }) }}</sa-badge>
              }
            </div>

            @if (g.stack) {
              <pre class="max-h-72 overflow-auto rounded-lg bg-panel-secondary p-3 text-[11px] leading-5 text-ink" dir="ltr" data-error-stack>{{ g.stack }}</pre>
            }

            <div>
              <h4 class="mb-2 text-sm font-semibold">{{ t('portal.errors.latest') }}</h4>
              <ul class="flex flex-col divide-y divide-edge rounded-lg border border-edge text-xs">
                @for (event of g.events; track event._id) {
                  <li class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2" data-error-event>
                    <span class="text-ink-secondary">{{ event.at | date: 'yyyy-MM-dd HH:mm:ss' }}</span>
                    @if (event.tenantCode) {
                      <span class="font-medium">{{ event.tenantCode }}</span>
                    }
                    @if (event.method || event.path) {
                      <span class="font-mono" dir="ltr">{{ event.method }} {{ event.path }}</span>
                    }
                    @if (event.version) {
                      <span class="text-ink-secondary">v{{ event.version }}</span>
                    }
                  </li>
                } @empty {
                  <li class="px-3 py-2 text-ink-secondary">{{ t('portal.errors.noEvents') }}</li>
                }
              </ul>
            </div>
          </div>
        }

        <div modalFooter class="flex flex-wrap items-center justify-end gap-2">
          @if (group(); as g) {
            <ng-container *appHasPerm="PERM.errorReportsUpdate">
              @if (g.state !== 'open') {
                <sa-btn icon="reload" [loading]="saving() === 'open'" (clicked)="set('open')" data-set-open>{{ t('portal.errors.actions.reopen') }}</sa-btn>
              }
              @if (g.state !== 'ignored') {
                <sa-btn icon="eye-slash" [loading]="saving() === 'ignored'" (clicked)="set('ignored')" data-set-ignored>{{ t('portal.errors.actions.ignore') }}</sa-btn>
              }
              @if (g.state !== 'resolved') {
                <sa-btn variant="primary" color="success" icon="circle-check" [loading]="saving() === 'resolved'" (clicked)="set('resolved')" data-set-resolved>
                  {{ t('portal.errors.actions.resolve') }}
                </sa-btn>
              }
            </ng-container>
          }
          <sa-btn (clicked)="close()">{{ t('portal.errors.close') }}</sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class ErrorDetailModal {
  protected readonly PERM = PERM;
  private readonly data = inject<ErrorDetailData>(DIALOG_DATA);
  private readonly dialogRef = inject(DialogRef);
  private readonly api = inject(ErrorReportsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly group = signal<ErrorGroupDetail | null>(null);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly saving = signal<ErrorState | null>(null);
  private changed: ErrorState | null = null;

  constructor() {
    this.api
      .detail(this.data.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (group) => {
          this.group.set(group);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  protected set(state: ErrorState): void {
    this.saving.set(state);
    this.api
      .setState(this.data.id, state)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(null);
          this.changed = state;
          const current = this.group();
          if (current) this.group.set({ ...current, state });
          this.close();
        },
        error: () => this.saving.set(null),
      });
  }

  protected close(): void {
    this.dialogRef.close(this.changed);
  }
}
