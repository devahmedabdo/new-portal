import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn } from '@space/ui';
import { interval } from 'rxjs';

import { PatientAccessSettingsApi } from '../data-access/patient-access.api';
import { RevealedCode, timeLeft } from '../data-access/patient-access.models';

/**
 * On the patient's page: the code the patient was sent to see their results
 * online, for the laboratory to read out when WhatsApp did not deliver it (the
 * owner, 2026-11-28).
 *
 * Hidden until asked for — the server records who revealed it — and shown with
 * the one rule that keeps it safe: CALL the patient's registered number and
 * read it there. Anyone can type a patient's number and ask for a code; only
 * the number's owner should hear it, so it is never read to whoever calls in.
 */
@Component({
  selector: 'app-patient-sign-in-code',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Alert, Btn],
  host: { class: 'block' },
  template: `
    <ng-container *transloco="let t">
      <div class="rounded-lg border border-edge p-3" data-patient-sign-in-code>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-xs text-ink-secondary">{{ t('lis.patients.detail.signInCode.title') }}</p>
            @if (shown(); as answer) {
              @if (answer.code && left()) {
                <p class="font-mono text-2xl tracking-[0.3em] text-ink" dir="ltr" data-sign-in-code>{{ answer.code }}</p>
                <p class="text-xs text-ink-secondary">
                  {{ t('lis.patients.detail.signInCode.expires', { time: left() }) }}
                  @if (answer.sentTo) { · <bdi>{{ answer.sentTo }}</bdi> }
                </p>
              } @else if (answer.code) {
                <p class="text-sm text-ink-secondary" data-sign-in-code-expired>{{ t('lis.patients.detail.signInCode.expired') }}</p>
              } @else {
                <p class="text-sm text-ink-secondary" data-sign-in-code-none>{{ t('lis.patients.detail.signInCode.none') }}</p>
              }
            } @else {
              <p class="text-sm text-ink-secondary">{{ t('lis.patients.detail.signInCode.hint') }}</p>
            }
          </div>
          <sa-btn icon="eye" [loading]="loading()" (clicked)="reveal()" data-sign-in-code-reveal>
            {{ shown() ? t('lis.patients.detail.signInCode.again') : t('lis.patients.detail.signInCode.show') }}
          </sa-btn>
        </div>
        @if (shown()?.code && left()) {
          <sa-alert color="warning" class="mt-3 block" data-sign-in-code-warning>{{ t('lis.patients.detail.signInCode.warning') }}</sa-alert>
        }
      </div>
    </ng-container>
  `,
})
export class PatientSignInCode {
  private readonly api = inject(PatientAccessSettingsApi);

  readonly patientId = input.required<string>();

  protected readonly shown = signal<RevealedCode | null>(null);
  protected readonly loading = signal(false);
  private readonly now = signal(Date.now());
  protected readonly left = computed(() => timeLeft(this.shown()?.expiresAt, this.now()));

  constructor() {
    interval(1000)
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.now.set(Date.now()));
  }

  protected reveal(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.api.revealCode(this.patientId()).subscribe({
      next: (answer) => {
        this.shown.set(answer);
        this.now.set(Date.now());
        this.loading.set(false);
      },
      // The error interceptor says why (results online switched off, …).
      error: () => this.loading.set(false),
    });
  }
}
