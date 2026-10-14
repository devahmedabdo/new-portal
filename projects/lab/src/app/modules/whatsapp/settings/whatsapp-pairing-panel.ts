import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { Alert, Btn, CopyDirective, Icon, SaControl } from '@space/ui';
import { applyServerErrors } from '@space/ui-form';

import { WhatsappApi } from '../data-access/whatsapp.api';
import { PairingCodeAnswer } from '../data-access/whatsapp.models';
import { countdownLabel, displayPhone, normalizePhone, serverFormError } from './whatsapp-settings.helpers';

/**
 * "Link with phone number instead" (FRONTEND.md §2) — inline in the settings
 * page's connection card, in place of the QR.
 *
 * Takes the lab's number, asks `POST /whatsapp/pairing-code` for a code, and
 * shows it large with a countdown from `expiresInSeconds` and the steps to type
 * it on the phone. It does NOT watch the link itself: `issued` tells the page,
 * whose `/status` poll is what notices the number opening — the same poll that
 * watches a QR, since the server keeps the number in `qr` while a code is out.
 *
 * The request is slow on purpose — the server opens the number first (up to
 * ~8 s) and then waits for WhatsApp to be ready to pair — so the button spins
 * rather than looking stuck.
 */
@Component({
  selector: 'app-whatsapp-pairing-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, SaControl, Btn, Alert, Icon, CopyDirective],
  host: { class: 'block', 'data-pairing-panel': '' },
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4">
        <div class="flex items-start gap-3">
          <sa-icon icon="call" [size]="20" class="mt-0.5 shrink-0 text-ink-secondary"></sa-icon>
          <div class="min-w-0">
            <h3 class="text-sm font-semibold text-ink">{{ t('lis.whatsapp.pairing.title') }}</h3>
            <p class="mt-0.5 text-xs text-ink-secondary">{{ t('lis.whatsapp.pairing.hint') }}</p>
          </div>
        </div>

        @if (answer(); as issued) {
          <!-- The code, big enough to read off a screen across a counter. -->
          <div class="grid gap-3 rounded-xl border border-edge bg-panel-secondary p-4 text-center" data-pairing-code>
            <span class="text-xs text-ink-secondary">
              {{ t('lis.whatsapp.pairing.codeFor') }}
              <bdi class="font-medium text-ink">{{ issuedPhone() }}</bdi>
            </span>
            <bdi
              class="select-all font-mono text-3xl font-semibold tracking-[0.3em] sm:text-4xl"
              [class.text-ink]="!expired()"
              [class.text-ink-disabled]="expired()"
              [class.line-through]="expired()"
            >{{ issued.code }}</bdi>

            @if (expired()) {
              <p class="text-xs font-medium text-error-600 dark:text-error-400" data-pairing-expired>
                {{ t('lis.whatsapp.pairing.expired') }}
              </p>
            } @else {
              <p class="text-xs text-ink-secondary" data-pairing-countdown>
                {{ t('lis.whatsapp.pairing.expiresIn') }}
                <bdi class="font-mono font-medium text-ink">{{ remainingLabel() }}</bdi>
              </p>
            }

            <div class="flex flex-wrap items-center justify-center gap-2">
              @if (!expired()) {
                <sa-btn
                  icon="copy"
                  variant="edge"
                  [saCopy]="issued.code"
                  [saCopyFocusable]="false"
                  [saCopyMessage]="t('lis.whatsapp.pairing.copied')"
                >
                  {{ t('lis.whatsapp.pairing.copy') }}
                </sa-btn>
              }
              <sa-btn icon="reload" variant="edge" [loading]="requesting()" (clicked)="request()">
                {{ t('lis.whatsapp.pairing.newCode') }}
              </sa-btn>
            </div>
          </div>

          <ol class="grid list-decimal gap-1.5 ps-5 text-sm text-ink marker:text-ink-muted">
            <li>{{ t('lis.whatsapp.pairing.steps.open') }}</li>
            <li>{{ t('lis.whatsapp.pairing.steps.linkedDevices') }}</li>
            <li>{{ t('lis.whatsapp.pairing.steps.withPhone') }}</li>
            <li>{{ t('lis.whatsapp.pairing.steps.type') }}</li>
          </ol>

          @if (!expired()) {
            <p class="flex items-center gap-2 text-xs text-ink-secondary">
              <span class="inline-block size-2 animate-pulse rounded-full bg-primary-500"></span>
              {{ t('lis.whatsapp.pairing.waiting') }}
            </p>
          }
        } @else {
          <form [formGroup]="form" class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start" (ngSubmit)="request()">
            <sa-control
              formControlName="phone"
              type="tel"
              autocomplete="tel"
              [required]="true"
              [label]="t('lis.whatsapp.pairing.phone')"
              [hint]="t('lis.whatsapp.pairing.phoneHint')"
            ></sa-control>
            <sa-btn
              type="submit"
              variant="primary"
              icon="link"
              classes="sm:mt-7"
              [loading]="requesting()"
              [disabled]="form.invalid"
            >
              {{ t('lis.whatsapp.pairing.getCode') }}
            </sa-btn>
          </form>
        }

        @if (error(); as message) {
          <sa-alert color="error">{{ message }}</sa-alert>
        }

        <div>
          <sa-btn variant="link" icon="qr-code" (clicked)="useQr.emit()">
            {{ t('lis.whatsapp.pairing.useQr') }}
          </sa-btn>
        </div>
      </div>
    </ng-container>
  `,
})
export class WhatsappPairingPanel {
  private readonly api = inject(WhatsappApi);
  private readonly destroyRef = inject(DestroyRef);

  /** A code was issued — the page starts watching `/status` for the link to open. */
  readonly issued = output<PairingCodeAnswer>();
  /** Back to the QR. */
  readonly useQr = output<void>();

  protected readonly form = inject(NonNullableFormBuilder).group({
    phone: ['', Validators.required],
  });

  protected readonly requesting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly answer = signal<PairingCodeAnswer | null>(null);
  /** Seconds left on the current code. */
  protected readonly remaining = signal(0);

  protected readonly expired = computed(() => this.answer() !== null && this.remaining() <= 0);
  protected readonly remainingLabel = computed(() => countdownLabel(this.remaining()));
  protected readonly issuedPhone = computed(() => displayPhone(this.answer()?.phone));

  private ticker: ReturnType<typeof setInterval> | null = null;
  private expiresAt = 0;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopTicker());
  }

  protected request(): void {
    if (this.requesting()) return;
    const phone = normalizePhone(this.form.controls.phone.value);
    if (!phone) {
      this.form.markAllAsTouched();
      return;
    }
    this.requesting.set(true);
    this.error.set(null);
    this.api
      .pairingCode(phone)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (answer) => {
          this.requesting.set(false);
          this.show(answer);
          this.issued.emit(answer);
        },
        error: (error: unknown) => {
          this.requesting.set(false);
          // A 422 names the field: it goes under the number, where it can be fixed.
          if (error instanceof ApiValidationError) {
            applyServerErrors(this.form, error);
            // A key no field here carries lands on the form, which is not drawn.
            this.error.set(serverFormError(this.form.errors));
            return;
          }
          // The interceptor toasts it too; here it stays beside the button that caused it.
          this.error.set(error instanceof ApiError ? error.message : String(error ?? ''));
        },
      });
  }

  private show(answer: PairingCodeAnswer): void {
    this.answer.set(answer);
    const seconds = Math.max(0, Number(answer.expiresInSeconds) || 0);
    // Counted against the clock, not by decrementing: a background tab throttles
    // intervals, and a countdown that drifted would promise a code that is dead.
    this.expiresAt = Date.now() + seconds * 1000;
    this.remaining.set(seconds);
    this.stopTicker();
    this.ticker = setInterval(() => this.tick(), 1000);
  }

  private tick(): void {
    const left = Math.max(0, Math.ceil((this.expiresAt - Date.now()) / 1000));
    this.remaining.set(left);
    if (left <= 0) this.stopTicker();
  }

  private stopTicker(): void {
    if (this.ticker !== null) clearInterval(this.ticker);
    this.ticker = null;
  }
}
