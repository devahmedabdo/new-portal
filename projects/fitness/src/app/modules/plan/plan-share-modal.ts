import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import { Btn, Icon } from '@space/ui';

import { titleCase } from '../../core/exercises/exercise-filter';
import { PlanStore } from '../../core/stores/plan.store';
import { WEEKDAYS } from '../../core/training/plan';
import { planCalendar } from '../../core/training/plan-calendar';
import { encodePlan, shareLink } from '../../core/training/plan-share';
import { describeSets } from '../../core/training/training';
import { canShare, copyText, downloadFile } from '../../shared/files';
import { Toaster } from '../../shared/toaster';

/**
 * Sends the weekly plan to someone — as a link that opens it in their copy of
 * the app (see `plan-share.ts`) — or into the phone's own calendar as an
 * `.ics` file.
 *
 * The system share sheet needs a secure context, so it is offered only where
 * it exists; copying and WhatsApp work everywhere, including the LAN dev server.
 */
@Component({
  selector: 'app-plan-share-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, Icon],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="t('fit.share.title')"
        [subtitle]="t('fit.share.summary', { days: days().length, exercises: plan.all().length })"
        size="md"
      >
        <div class="grid gap-5">
          <section class="grid gap-3">
            <p class="text-sm text-ink-secondary">{{ t('fit.share.hint') }}</p>
            @if (link(); as url) {
              <div class="flex items-center gap-2">
                <input
                  class="fit-input grow !px-3 !text-start !text-xs !font-normal"
                  dir="ltr"
                  readonly
                  [value]="url"
                  [attr.aria-label]="t('fit.share.link')"
                  (focus)="$any($event.target).select()"
                />
                <sa-btn icon="copy" (clicked)="copy(url)">{{ t('common.copy') }}</sa-btn>
              </div>
              <div class="flex flex-wrap gap-2">
                @if (shareSheet) {
                  <sa-btn variant="primary" color="success" icon="share" (clicked)="share(url)">{{ t('fit.share.send') }}</sa-btn>
                }
                <sa-btn icon="whatsapp" (clicked)="whatsapp(url)">{{ t('fit.share.whatsapp') }}</sa-btn>
              </div>
            } @else if (failed()) {
              <p class="text-sm text-error-600 dark:text-error-400">{{ t('fit.share.failed') }}</p>
            } @else {
              <div class="h-11 animate-pulse rounded-xl bg-panel-secondary" aria-busy="true"></div>
            }
          </section>

          <section class="grid gap-2 border-t border-edge pt-4">
            <div class="flex items-center gap-3">
              <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-info-50 text-info-600 dark:bg-info-950 dark:text-info-300">
                <sa-icon icon="calendar" [size]="20"></sa-icon>
              </span>
              <div class="min-w-0 grow">
                <p class="text-sm font-semibold text-ink">{{ t('fit.share.calendarTitle') }}</p>
                <p class="text-xs text-ink-secondary">{{ t('fit.share.calendarHint') }}</p>
              </div>
            </div>
            <sa-btn class="justify-self-start" icon="cloud-download" (clicked)="downloadCalendar()">{{ t('fit.share.calendarButton') }}</sa-btn>
          </section>
        </div>

        <ng-container modalFooter>
          <sa-btn (clicked)="dialogRef.close()">{{ t('common.close') }}</sa-btn>
        </ng-container>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class PlanShareModal {
  protected readonly dialogRef = inject(DialogRef);
  protected readonly plan = inject(PlanStore);
  private readonly transloco = inject(TranslocoService);
  private readonly toaster = inject(Toaster);

  protected readonly shareSheet = canShare();
  protected readonly link = signal<string | null>(null);
  protected readonly failed = signal(false);

  /** The weekdays that have exercises, in the order Date counts them. */
  protected readonly days = computed(() => WEEKDAYS.filter((weekday) => this.plan.forDay(weekday).length));

  constructor() {
    encodePlan(this.plan.all()).then(
      (token) => this.link.set(shareLink(document.baseURI, token)),
      () => this.failed.set(true),
    );
  }

  protected async copy(url: string): Promise<void> {
    if (await copyText(url)) this.toaster.success('fit.share.copied');
    else this.toaster.warning('fit.share.copyFailed');
  }

  protected async share(url: string): Promise<void> {
    try {
      await navigator.share({ title: this.message(), text: this.message(), url });
    } catch {
      // Dismissed, or refused: the link is still on screen to copy.
    }
  }

  /** wa.me opens WhatsApp (the app on a phone, the web on a desktop) with the message typed in. */
  protected whatsapp(url: string): void {
    globalThis.open?.(`https://wa.me/?text=${encodeURIComponent(`${this.message()}\n${url}`)}`, '_blank', 'noopener');
  }

  protected downloadCalendar(): void {
    const calendar = planCalendar(
      this.days().map((weekday) => {
        const items = this.plan.forDay(weekday);
        return {
          weekday,
          title: this.transloco.translate('fit.share.eventTitle', { count: items.length }),
          lines: items.map((item) => `${titleCase(item.name)}: ${describeSets(item.sets)}`),
        };
      }),
    );
    downloadFile(`${this.transloco.translate('fit.share.calendarFile')}.ics`, calendar, 'text/calendar');
    this.toaster.success('fit.share.calendarSaved');
  }

  private message(): string {
    return this.transloco.translate('fit.share.message', { app: this.transloco.translate('app.title') });
  }
}
