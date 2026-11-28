import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ThemeService } from '@space/core-bootstrap';
import { LangService } from '@space/core-translate';
import { Icon } from '@space/ui';

import { PatientLab, labName } from '../data-access/patient-access.models';

/**
 * The page every patient screen sits in: the LABORATORY's name and logo — never
 * ours; it is the lab's patient reading the lab's results — on a band of the
 * laboratory's colour, and the screen itself on a sheet that rises over it, as
 * a phone app's would. Narrow, for a phone first; the same on a desktop, centred.
 *
 * A page may put its own heading on the band (`[patientHero]`), white on the
 * colour; whatever else it projects is on the sheet. A page reached from
 * another (the booking, from the results) passes `back`, and a round button
 * at the band's start goes there. Dark mode is a button here, as it is in the
 * staff app's menu: a patient has no menu.
 */
@Component({
  selector: 'app-patient-frame',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, Icon],
  host: { class: 'block min-h-dvh bg-panel-secondary' },
  template: `
    <ng-container *transloco="let t">
      <div class="relative isolate overflow-hidden bg-linear-to-br from-primary-500 via-primary-700 to-primary-900 text-on-brand">
        <!-- Light, not decoration for its own sake: two soft glows and a faint dot grid give the band depth. -->
        <div aria-hidden="true" class="pointer-events-none absolute -end-20 -top-24 size-72 rounded-full bg-on-brand/15 blur-3xl"></div>
        <div aria-hidden="true" class="pointer-events-none absolute -bottom-32 -start-16 size-80 rounded-full bg-success-400/25 blur-3xl"></div>
        <div aria-hidden="true"
          class="pointer-events-none absolute inset-0 opacity-15 [background-image:radial-gradient(white_1px,transparent_1px)] [background-size:18px_18px]"></div>

        <header class="relative mx-auto flex max-w-2xl items-center gap-3 px-4 pt-4 sm:pt-6">
          @if (back(); as to) {
            <!-- Drawn for left-to-right and mirrored in Arabic by the sprite: it points the way back in both. -->
            <a [routerLink]="to.link" [queryParams]="to.query ?? {}" [attr.aria-label]="t('patientAccess.back')"
              class="flex size-10 shrink-0 items-center justify-center rounded-full bg-on-brand/15 backdrop-blur transition hover:bg-on-brand/25 focus-visible:outline-2 focus-visible:outline-on-brand"
              data-patient-back>
              <sa-icon icon="arrow-left" [size]="20"></sa-icon>
            </a>
          }
          <div class="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-on-brand shadow-lg ring-4 ring-on-brand/20">
            @if (lab()?.logo; as logo) {
              <img [src]="logo" alt="" class="size-full object-contain p-1" data-patient-lab-logo />
            } @else {
              <sa-icon icon="flask" [size]="24" class="text-primary-600"></sa-icon>
            }
          </div>
          <div class="min-w-0 grow">
            <p class="truncate text-lg font-bold leading-tight" data-patient-lab-name>{{ name() || t('patientAccess.title') }}</p>
            <p class="truncate text-xs text-on-brand/75">{{ t('patientAccess.subtitle') }}</p>
          </div>
          <button type="button" (click)="toggleTheme()" [attr.aria-label]="t('app.darkMode')" [attr.aria-pressed]="isDark()"
            class="flex size-10 shrink-0 items-center justify-center rounded-full bg-on-brand/15 backdrop-blur transition hover:bg-on-brand/25 focus-visible:outline-2 focus-visible:outline-on-brand"
            data-patient-theme>
            <sa-icon [icon]="isDark() ? 'sun' : 'moon'" [size]="20"></sa-icon>
          </button>
          <button type="button" (click)="toggleLang()" [attr.aria-label]="t('app.language')"
            class="flex size-10 shrink-0 items-center justify-center rounded-full bg-on-brand/15 backdrop-blur transition hover:bg-on-brand/25 focus-visible:outline-2 focus-visible:outline-on-brand"
            data-patient-lang>
            <sa-icon icon="lang" [size]="20"></sa-icon>
          </button>
          @if (signedIn()) {
            <button type="button" (click)="signOut.emit()"
              class="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-on-brand/15 px-3 text-sm backdrop-blur transition hover:bg-on-brand/25 focus-visible:outline-2 focus-visible:outline-on-brand"
              data-patient-sign-out>
              <sa-icon icon="logout" [size]="18"></sa-icon>
              <span class="hidden sm:inline">{{ t('patientAccess.signOut') }}</span>
            </button>
          }
        </header>

        <div class="relative mx-auto max-w-2xl px-4 pb-16 pt-6 sm:pb-20">
          <ng-content select="[patientHero]" />
        </div>
      </div>

      <main class="relative mx-auto -mt-12 max-w-2xl px-3 pb-12 sm:px-4">
        <div class="rounded-3xl bg-panel p-5 shadow-xl shadow-primary-950/10 ring-1 ring-black/5 sm:p-8 dark:ring-on-brand/10">
          <ng-content />
        </div>
      </main>
    </ng-container>
  `,
})
export class PatientFrame {
  private readonly lang = inject(LangService);
  private readonly theme = inject(ThemeService);

  readonly lab = input<PatientLab | null>(null);
  readonly signedIn = input(false);
  /** Where the round button at the band's start goes; none, no button. */
  readonly back = input<{ link: string[]; query?: Record<string, string> } | null>(null);
  readonly signOut = output<void>();

  /** "Dark" covers `system` resolving to dark — the button agrees with the screen, as the staff menu's switch does. */
  protected readonly isDark = computed(
    () =>
      this.theme.mode() === 'dark' ||
      (this.theme.mode() === 'system' && globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches === true),
  );

  protected readonly name = computed(() => labName(this.lab(), this.lang.lang()));

  protected toggleTheme(): void {
    this.theme.set(this.isDark() ? 'light' : 'dark');
  }

  /** The app's own switch reloads, as it does everywhere else: the server's messages follow `x-lang`. */
  protected toggleLang(): void {
    this.lang.toggle();
    location.reload();
  }
}
