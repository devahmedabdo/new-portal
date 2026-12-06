import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { Alert, Btn, Icon, ToastService } from '@space/ui';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';

import { AuthService } from '../../core/auth/auth.service';
import { PERM } from '../../core/permissions/perm-keys';
import { SUGGESTION_STEPS, Suggestion, SuggestionState, SuggestionsApi } from './data-access/suggestions.api';
import { SuggestionFormData, SuggestionFormModal } from './suggestion-form-modal';

const TONE: Record<SuggestionState, string> = {
  new: 'bg-panel-secondary text-ink-secondary',
  reviewing: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  planned: 'bg-primary-50 text-primary-700 dark:bg-primary-500/10 dark:text-primary-300',
  in_progress: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300',
  done: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  declined: 'bg-error-50 text-error-700 dark:bg-error-500/10 dark:text-error-300',
};

/**
 * Suggestions (`/suggestions`, from the header's menu): what the laboratory
 * asked the platform for — a feature, an improvement, a problem — and where each
 * stands, step by step, with the platform's answer. Every user sends and
 * follows the laboratory's; its author (or a manager) changes or withdraws one
 * while it is still new. `?open=<id>` (the bell) opens that one.
 */
@Component({
  selector: 'app-suggestions-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Alert, Btn, Icon, DatePipe],
  providers: [...provideModal()],
  template: `
    <ng-container *transloco="let t">
      <!-- In the middle of the page, not at its start (the owner, 2026-11-30). -->
      <div class="mx-auto grid w-full max-w-4xl gap-4" data-suggestions>
        <div class="flex flex-wrap items-center gap-3 rounded-2xl border border-edge bg-panel p-4">
          <div class="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/10">
            <sa-icon icon="lamp" [size]="24"></sa-icon>
          </div>
          <p class="min-w-0 grow text-sm text-ink-secondary">{{ t('lis.suggestions.intro') }}</p>
          <sa-btn variant="primary" icon="plus" (clicked)="create()" data-suggestion-new>{{ t('lis.suggestions.new') }}</sa-btn>
        </div>

        @if (failed()) {
          <sa-alert color="error">{{ t('lis.suggestions.loadFailed') }}</sa-alert>
        } @else if (loading() && !rows().length) {
          <p class="py-10 text-center text-sm text-ink-secondary">{{ t('common.loading') }}</p>
        } @else if (!rows().length) {
          <p class="rounded-2xl border border-dashed border-edge py-10 text-center text-sm text-ink-secondary" data-suggestions-empty>{{ t('lis.suggestions.empty') }}</p>
        }

        @for (row of rows(); track row._id) {
          <article class="grid gap-3 rounded-2xl border bg-panel p-4" [class.border-primary-400]="openId() === row._id" [class.border-edge]="openId() !== row._id"
            [attr.id]="'suggestion-' + row._id" [attr.data-suggestion]="row.ref">
            <div class="flex flex-wrap items-start gap-2">
              <div class="min-w-0 grow">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="rounded-full bg-panel-secondary px-2 py-0.5 text-xs text-ink-secondary">{{ t('lis.suggestions.kinds.' + row.kind) }}</span>
                  <h3 class="font-bold text-ink">{{ row.title }}</h3>
                </div>
                <p class="mt-1 text-xs text-ink-secondary">
                  <bdi dir="ltr">#{{ row.ref }}</bdi> · {{ row.authorName }} · {{ row.createdAt | date: 'yyyy-MM-dd' }}
                </p>
              </div>
              <span class="rounded-full px-2.5 py-1 text-xs font-semibold" [class]="tone(row.suggestionState)" [attr.data-state]="row.suggestionState">
                {{ t('lis.suggestions.states.' + row.suggestionState) }}
              </span>
            </div>

            @if (row.suggestionState !== 'declined') {
              <ol class="flex items-center gap-1" [attr.aria-label]="t('lis.suggestions.progress')">
                @for (step of steps; track step; let i = $index) {
                  <li class="flex min-w-0 flex-1 flex-col gap-1">
                    <span class="h-1.5 rounded-full" [class]="i <= stepOf(row) ? 'bg-primary-500' : 'bg-panel-secondary'"></span>
                    <span class="truncate text-[11px]" [class]="i <= stepOf(row) ? 'text-ink' : 'text-ink-secondary'">{{ t('lis.suggestions.states.' + step) }}</span>
                  </li>
                }
              </ol>
            }

            @if (row.reply) {
              <div class="rounded-xl bg-primary-50 p-3 text-sm text-ink dark:bg-primary-500/10" data-suggestion-reply>
                <strong class="mb-1 block text-xs text-primary-700 dark:text-primary-300">{{ t('lis.suggestions.reply') }}</strong>
                <span class="whitespace-pre-line">{{ row.reply }}</span>
              </div>
            }
            @if (row.suggestionState === 'done' && row.doneIn) {
              <p class="text-sm text-emerald-700 dark:text-emerald-300">{{ t('lis.suggestions.doneIn', { version: row.doneIn }) }}</p>
            }

            @if (openId() === row._id) {
              <div class="grid gap-2 border-t border-edge pt-3 text-sm">
                <p class="whitespace-pre-line text-ink">{{ row.details }}</p>
                @if (row.area) {
                  <p class="text-xs text-ink-secondary">{{ t('lis.suggestions.fields.area') }}: {{ row.area }}</p>
                }
                @if (row.hasImage) {
                  @if (imageUrl(); as src) {
                    <img [src]="src" alt="" class="max-h-96 rounded-lg border border-edge" data-suggestion-shot />
                  } @else {
                    <div><sa-btn icon="image" [loading]="loadingImage()" (clicked)="showImage(row)">{{ t('lis.suggestions.showImage') }}</sa-btn></div>
                  }
                }
              </div>
            }

            <div class="flex flex-wrap items-center gap-2">
              <sa-btn variant="" icon="eye" (clicked)="toggle(row)">{{ t(openId() === row._id ? 'lis.suggestions.less' : 'lis.suggestions.more') }}</sa-btn>
              @if (canChange(row)) {
                <sa-btn variant="" icon="edit" (clicked)="edit(row)" data-suggestion-edit>{{ t('common.edit') }}</sa-btn>
                <sa-btn variant="" color="error" icon="delete" (clicked)="remove(row)" data-suggestion-delete>{{ t('lis.suggestions.withdraw') }}</sa-btn>
              }
            </div>
          </article>
        }
      </div>
    </ng-container>
  `,
})
export class SuggestionsPage {
  private readonly api = inject(SuggestionsApi);
  private readonly auth = inject(AuthService);
  private readonly permissions = inject(PermissionsService);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly steps = SUGGESTION_STEPS;
  protected readonly rows = signal<Suggestion[]>([]);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly openId = signal<string | null>(null);
  protected readonly imageUrl = signal<string | null>(null);
  protected readonly loadingImage = signal(false);
  private readonly me = computed(() => String(this.auth.user()?._id ?? ''));

  constructor() {
    let first = true;
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const open = params.get('open');
      if (open) this.open(open);
      // The bell opens a suggestion BECAUSE the platform changed it: clicked on this page, the list
      // it holds is from before, and the new step and reply never showed (found 2026-12-06).
      if (open && !first) this.load();
      first = false;
    });
    this.load();
    this.destroyRef.onDestroy(() => this.dropImage());
  }

  private load(): void {
    this.loading.set(true);
    this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.rows.set(rows ?? []);
          this.failed.set(false);
          this.loading.set(false);
          const open = this.openId();
          if (open) setTimeout(() => document.getElementById(`suggestion-${open}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' }));
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  protected tone(state: SuggestionState): string {
    return TONE[state] ?? TONE.new;
  }

  protected stepOf(row: Suggestion): number {
    return SUGGESTION_STEPS.indexOf(row.suggestionState);
  }

  /** While new: its author, or whoever manages the laboratory. The server checks the same. */
  protected canChange(row: Suggestion): boolean {
    return row.suggestionState === 'new' && (row.authorId === this.me() || this.permissions.has(PERM.labProfileUpdate));
  }

  private open(id: string): void {
    if (this.openId() !== id) this.dropImage();
    this.openId.set(id);
  }

  protected toggle(row: Suggestion): void {
    if (this.openId() === row._id) {
      this.openId.set(null);
      this.dropImage();
    } else this.open(row._id);
  }

  protected showImage(row: Suggestion): void {
    this.loadingImage.set(true);
    this.api
      .image(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => {
          this.loadingImage.set(false);
          this.dropImage();
          this.imageUrl.set(URL.createObjectURL(blob));
        },
        error: () => this.loadingImage.set(false),
      });
  }

  private dropImage(): void {
    const url = this.imageUrl();
    if (url) URL.revokeObjectURL(url);
    this.imageUrl.set(null);
  }

  protected create(): void {
    const ref = this.modals.open(SuggestionFormModal, { data: {} satisfies SuggestionFormData }, 'top');
    ref.closed.subscribe((saved) => {
      if (!saved) return;
      this.toaster.show({ icon: 'circle-check', type: 'success', message: this.transloco.translate('lis.suggestions.sent', { ref: (saved as Suggestion).ref }) });
      this.load();
    });
  }

  protected edit(row: Suggestion): void {
    const ref = this.modals.open(SuggestionFormModal, { data: { suggestion: row } satisfies SuggestionFormData }, 'top');
    ref.closed.subscribe((saved) => {
      if (saved) this.load();
    });
  }

  protected remove(row: Suggestion): void {
    void this.confirm
      .ask({ titleKey: 'lis.suggestions.withdrawTitle', messageKey: 'lis.suggestions.withdrawMessage', color: 'error', action: () => this.api.remove(row._id) })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'delete', type: 'error', message: this.transloco.translate('lis.suggestions.withdrawn') });
        this.load();
      });
  }
}
