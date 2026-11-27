import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { Btn } from '@space/ui';

import { PatientLab, labName } from '../data-access/patient-access.models';

/**
 * The page every patient screen sits in: the LABORATORY's name and logo at the
 * top — never ours; it is the lab's patient reading the lab's results — the
 * language, and "sign out" once signed in. Narrow, for a phone first.
 */
@Component({
  selector: 'app-patient-frame',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Btn],
  host: { class: 'block min-h-dvh bg-panel' },
  template: `
    <ng-container *transloco="let t">
      <header class="border-b border-panel-active bg-panel-alt">
        <div class="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          @if (lab()?.logo; as logo) {
            <img [src]="logo" alt="" class="size-10 shrink-0 rounded object-contain" data-patient-lab-logo />
          }
          <div class="min-w-0 grow">
            <p class="truncate font-semibold text-ink" data-patient-lab-name>{{ name() || t('patientAccess.title') }}</p>
            <p class="truncate text-xs text-ink-secondary">{{ t('patientAccess.subtitle') }}</p>
          </div>
          <sa-btn variant="" icon="lang" (clicked)="toggleLang()" data-patient-lang></sa-btn>
          @if (signedIn()) {
            <sa-btn variant="edge" icon="logout" (clicked)="signOut.emit()" data-patient-sign-out>
              {{ t('patientAccess.signOut') }}
            </sa-btn>
          }
        </div>
      </header>
      <main class="mx-auto max-w-2xl px-4 py-5">
        <ng-content />
      </main>
    </ng-container>
  `,
})
export class PatientFrame {
  private readonly lang = inject(LangService);

  readonly lab = input<PatientLab | null>(null);
  readonly signedIn = input(false);
  readonly signOut = output<void>();

  protected readonly name = computed(() => labName(this.lab(), this.lang.lang()));

  /** The app's own switch reloads, as it does everywhere else: the server's messages follow `x-lang`. */
  protected toggleLang(): void {
    this.lang.toggle();
    location.reload();
  }
}
