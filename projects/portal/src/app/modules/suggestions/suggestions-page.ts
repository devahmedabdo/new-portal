import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Alert, Btn, Icon, SaControl, ToastService } from '@space/ui';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';

import { SuggestionCountsService } from '../../core/errors/suggestion-counts.service';
import { PERM } from '../../core/permissions/perm-keys';
import { SUGGESTION_STATES, SuggestionRow, SuggestionState, SuggestionsApi } from './data-access/suggestions.api';
import { SuggestionAnswerData, SuggestionAnswerModal } from './suggestion-answer-modal';

/** The state's pill — the lab's own colours, so a suggestion reads the same on both sides. */
const PILL: Record<SuggestionState, string> = {
  new: 'bg-panel-secondary text-ink-secondary',
  reviewing: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  planned: 'bg-primary-50 text-primary-700 dark:bg-primary-500/10 dark:text-primary-300',
  in_progress: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300',
  done: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  declined: 'bg-error-50 text-error-700 dark:bg-error-500/10 dark:text-error-300',
};

/** The road a suggestion travels — the lab's steps; a declined one leaves it. */
const STEPS: SuggestionState[] = ['new', 'reviewing', 'planned', 'in_progress', 'done'];

/**
 * Customer suggestions (`/suggestions`, the owner, 2026-11-29): what the
 * laboratories asked for from their own app — features, improvements, problems
 * — newest first, each answered here: where it stands, a reply the laboratory
 * reads, a note it never does. The number beside the entry is the new ones.
 */
@Component({
  selector: 'app-suggestions-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Alert, Btn, Icon, SaControl, FormsModule, DatePipe, LocalizedPipe, HasPermDirective],
  providers: [...provideModal()],
  template: `
    <ng-container *transloco="let t">
      <!--
        The laboratory's own suggestions page, seen from the platform (the owner,
        2026-11-30): the same cards, state, steps and reply — and here, whose it
        is, and the answer.
      -->
      <div class="grid gap-4" data-portal-suggestions>
        <div class="grid gap-3 rounded-2xl border border-edge bg-panel p-4">
          <div class="flex flex-wrap items-center gap-3">
            <div class="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/10">
              <sa-icon icon="lamp" [size]="24"></sa-icon>
            </div>
            <p class="min-w-0 grow text-sm text-ink-secondary">{{ t('portal.suggestions.description') }}</p>
            <div class="w-full sm:w-64">
              <sa-control name="search" [(ngModel)]="search" (keyup.enter)="load()" [placeholder]="t('portal.suggestions.searchPlaceholder')"></sa-control>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="rounded-full border px-3 py-1 text-sm" [class.border-primary-500]="!state()" [class.text-primary-700]="!state()"
              [class.border-edge]="!!state()" (click)="filter(null)" data-filter-all>
              {{ t('common.all') }}
            </button>
            @for (s of states; track s) {
              <button type="button" class="rounded-full border px-3 py-1 text-sm" [class.border-primary-500]="state() === s" [class.text-primary-700]="state() === s"
                [class.border-edge]="state() !== s" (click)="filter(s)" [attr.data-filter]="s">
                {{ t('portal.suggestions.states.' + s) }}
              </button>
            }
          </div>
        </div>

        @if (failed()) {
          <sa-alert color="error">{{ t('portal.suggestions.loadFailed') }}</sa-alert>
        } @else if (loading() && !rows().length) {
          <p class="py-10 text-center text-sm text-ink-secondary">{{ t('common.loading') }}</p>
        } @else if (!rows().length) {
          <p class="rounded-2xl border border-dashed border-edge py-10 text-center text-sm text-ink-secondary" data-portal-suggestions-empty>{{ t('portal.suggestions.empty') }}</p>
        }

        @for (row of rows(); track row._id) {
          <article class="grid gap-3 rounded-2xl border border-edge bg-panel p-4" [attr.data-portal-suggestion]="row.ref">
            <div class="flex flex-wrap items-start gap-2">
              <div class="min-w-0 grow">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="rounded-full bg-panel-secondary px-2 py-0.5 text-xs text-ink-secondary">{{ t('portal.suggestions.kinds.' + row.kind) }}</span>
                  <h3 class="font-bold text-ink">{{ row.title }}</h3>
                </div>
                <p class="mt-1 text-xs text-ink-secondary">
                  <span class="font-medium text-ink">{{ (row.customer?.name | localized) || row.customer?.code }}</span>
                  · {{ row.authorName || '—' }} · <bdi dir="ltr">#{{ row.ref }}</bdi> · {{ row.createdAt | date: 'yyyy-MM-dd' }}
                  @if (row.source === 'offline') { · {{ t('portal.suggestions.offline') }} }
                </p>
              </div>
              <span class="rounded-full px-2.5 py-1 text-xs font-semibold" [class]="pill(row.suggestionState)" [attr.data-state]="row.suggestionState">
                {{ t('portal.suggestions.states.' + row.suggestionState) }}
              </span>
            </div>

            @if (row.suggestionState !== 'declined') {
              <ol class="flex items-center gap-1" [attr.aria-label]="t('portal.suggestions.fields.state')" data-portal-suggestion-steps>
                @for (step of steps; track step; let i = $index) {
                  <li class="flex min-w-0 flex-1 flex-col gap-1">
                    <span class="h-1.5 rounded-full" [class]="i <= stepOf(row) ? 'bg-primary-500' : 'bg-panel-secondary'"></span>
                    <span class="truncate text-[11px]" [class]="i <= stepOf(row) ? 'text-ink' : 'text-ink-secondary'">{{ t('portal.suggestions.states.' + step) }}</span>
                  </li>
                }
              </ol>
            }

            <p class="line-clamp-3 whitespace-pre-line text-sm text-ink-secondary">{{ row.details }}</p>

            @if (row.reply) {
              <div class="rounded-xl bg-primary-50 p-3 text-sm text-ink dark:bg-primary-500/10" data-portal-suggestion-reply>
                <strong class="mb-1 block text-xs text-primary-700 dark:text-primary-300">{{ t('portal.suggestions.fields.reply') }}</strong>
                <span class="whitespace-pre-line">{{ row.reply }}</span>
              </div>
            }
            @if (row.suggestionState === 'done' && row.doneIn) {
              <p class="text-sm text-emerald-700 dark:text-emerald-300">{{ t('portal.suggestions.fields.doneIn') }}: <bdi dir="ltr">{{ row.doneIn }}</bdi></p>
            }

            <div class="flex flex-wrap items-center gap-2">
              <sa-btn *appHasPerm="PERM.tenantsUpdate" variant="primary" icon="edit" (clicked)="answer(row)" data-portal-suggestion-answer>{{ t('portal.suggestions.answer') }}</sa-btn>
              <sa-btn *appHasPerm="PERM.tenantsUpdate" variant="" color="error" icon="delete" (clicked)="remove(row)" data-portal-suggestion-delete></sa-btn>
            </div>
          </article>
        }
      </div>
    </ng-container>
  `,
})
export class SuggestionsPage {
  private readonly api = inject(SuggestionsApi);
  private readonly counts = inject(SuggestionCountsService);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly PERM = PERM;

  protected readonly states = SUGGESTION_STATES;
  protected readonly state = signal<SuggestionState | null>(null);
  protected search = '';
  protected readonly rows = signal<SuggestionRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .list({ suggestionState: this.state() ?? undefined, search: this.search.trim() || undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.rows.set(rows ?? []);
          this.failed.set(false);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  protected filter(state: SuggestionState | null): void {
    this.state.set(state);
    this.load();
  }

  protected readonly steps = STEPS;

  protected pill(state: SuggestionState): string {
    return PILL[state] ?? PILL.new;
  }

  protected stepOf(row: SuggestionRow): number {
    return STEPS.indexOf(row.suggestionState);
  }

  protected answer(row: SuggestionRow): void {
    const ref = this.modals.open(SuggestionAnswerModal, { data: { suggestion: row } satisfies SuggestionAnswerData }, 'top');
    ref.closed.subscribe((changed) => {
      if (!changed) return;
      this.toaster.show({ icon: 'circle-check', type: 'success', message: this.transloco.translate('portal.suggestions.answered') });
      this.load();
      this.counts.refresh();
    });
  }

  protected remove(row: SuggestionRow): void {
    void this.confirm
      .ask({ titleKey: 'portal.suggestions.deleteTitle', messageKey: 'portal.suggestions.deleteMessage', color: 'error', action: () => this.api.remove(row._id) })
      .then((ok) => {
        if (!ok) return;
        this.load();
        this.counts.refresh();
      });
  }
}
