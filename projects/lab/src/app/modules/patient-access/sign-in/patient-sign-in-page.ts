import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { Alert, Btn, Icon, Loading, SaControl } from '@space/ui';
import { interval } from 'rxjs';

import { PatientAccessApi } from '../data-access/patient-access.api';
import { CodeSent, HomeVisitOffer, PatientLab, labFromHost } from '../data-access/patient-access.models';
import { PAGE_HOST } from '../data-access/page-host';
import { PatientSessionStore } from '../data-access/patient-session';
import { PatientFrame } from '../shared/patient-frame';
import { asciiDigits, codeDigits } from '../home-visit/home-visit.helpers';

type Step = 'lab' | 'phone' | 'code';

/**
 * `/patient?lab=<code>` — a patient signing in with their phone: the number,
 * then the code the laboratory's WhatsApp sends it.
 *
 * The laboratory comes from the link (its own page, a result message, a
 * poster); without one the page asks for its code. A patient already signed in
 * to that laboratory goes straight to their results.
 *
 * What the code request answers is the same for any number — "if it is
 * registered, a code is on its way" — so this page never says a number is
 * unknown: that would tell a stranger who is a patient here.
 *
 * It is also the laboratory's front door for patients: where it takes home
 * visits, the booking is the first thing on the page, and a laboratory that
 * shows no results online but takes home visits opens here for that alone.
 *
 * The code is six boxes over one real input — one field for the phone's
 * keyboard, its paste and its one-time-code autofill — and any digits typed
 * on an Arabic keyboard are read as the digits they are.
 */
@Component({
  selector: 'app-patient-sign-in-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ReactiveFormsModule, RouterLink, Alert, Btn, Icon, Loading, SaControl, PatientFrame],
  templateUrl: './patient-sign-in-page.html',
})
export class PatientSignInPage {
  private readonly api = inject(PatientAccessApi);
  private readonly sessions = inject(PatientSessionStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  /** The laboratory whose own host this is — null on the lab app's. */
  private readonly hostLab = labFromHost(inject(PAGE_HOST));

  protected readonly step = signal<Step>('lab');
  protected readonly lab = signal<PatientLab | null>(null);
  /** False: this laboratory cannot send a code — the link and the QR are the way in. */
  protected readonly signInOffered = signal(true);
  /** False: the laboratory shows no results online; the page is here for its home visits. */
  protected readonly results = signal(true);
  /** The laboratory takes home visits booked online. */
  protected readonly homeVisit = signal<HomeVisitOffer | null>(null);
  /** The code as typed, digits only — what the six boxes show. */
  protected readonly codeValue = signal('');
  protected readonly codeFocused = signal(false);
  protected readonly slots = [0, 1, 2, 3, 4, 5];
  protected readonly loadingLab = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly sent = signal<CodeSent | null>(null);
  /** Seconds until another code may be asked for. */
  protected readonly wait = signal(0);

  protected readonly labCode = new FormControl('', { nonNullable: true });
  protected readonly phone = new FormControl('', { nonNullable: true });
  protected readonly code = new FormControl('', { nonNullable: true });

  /**
   * One group per step, bound with `[formGroup]` — which is what makes Angular
   * own the `<form>`: it catches the submit, prevents the browser's, and fires
   * `(ngSubmit)`. A bare `<form>` with only ReactiveFormsModule has no directive
   * on it, so its submit button made the BROWSER submit it — the page reloaded,
   * the `?lab=` was lost, and no code was ever asked for (2026-11-28).
   */
  protected readonly labStep = new FormGroup({ labCode: this.labCode });
  protected readonly phoneStep = new FormGroup({ phone: this.phone });
  protected readonly codeStep = new FormGroup({ code: this.code });

  protected readonly canResend = computed(() => this.wait() <= 0 && !this.busy());

  /** `?lab=` for the booking link on the lab app's host; nothing on the laboratory's own. */
  protected readonly labQuery = computed(() => (this.hostLab || !this.lab() ? {} : { lab: this.lab()!.code }));

  constructor() {
    // Digits only, six at most, Arabic-keyboard digits read as theirs — and the sixth signs in.
    this.code.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      const digits = codeDigits(value);
      if (digits !== value) this.code.setValue(digits, { emitEvent: false });
      this.codeValue.set(digits);
      if (digits.length === 6 && this.step() === 'code') this.signIn();
    });

    interval(1000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.wait.update((left) => (left > 0 ? left - 1 : 0)));

    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((query) => {
      // The link's, else the host's: on `almehwar.spacea.dev` the laboratory is its name.
      const code = (query.get('lab') ?? this.hostLab ?? '').trim().toLowerCase();
      const session = this.sessions.session();
      if (session && (!code || code === session.lab.code)) {
        void this.router.navigate(['/patient/results'], { replaceUrl: true });
        return;
      }
      if (code) this.openLab(code);
      else this.step.set('lab');
    });
  }

  /** The laboratory typed by hand, for a patient who came without a link. */
  protected chooseLab(): void {
    const code = this.labCode.value.trim().toLowerCase();
    if (!code) return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { lab: code } });
  }

  protected sendCode(): void {
    const lab = this.lab();
    const phone = this.phone.value.trim();
    if (!lab || !phone || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api.requestCode(lab.code, asciiDigits(phone)).subscribe({
      next: (sent) => {
        this.sent.set(sent);
        this.wait.set(sent.resendInSeconds);
        this.code.reset('');
        this.step.set('code');
        this.busy.set(false);
        // The keyboard up on the code, without a second tap.
        setTimeout(() => this.document.querySelector<HTMLInputElement>('[data-patient-code]')?.focus(), 60);
      },
      error: (error: unknown) => this.fail(error),
    });
  }

  protected signIn(): void {
    const lab = this.lab();
    const code = this.code.value.replace(/\s+/g, '');
    if (!lab || !code || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api.signIn(lab.code, asciiDigits(this.phone.value.trim()), code).subscribe({
      next: (session) => {
        this.sessions.set(session);
        void this.router.navigate(['/patient/results'], { replaceUrl: true });
      },
      error: (error: unknown) => this.fail(error),
    });
  }

  protected changeNumber(): void {
    this.error.set('');
    this.step.set('phone');
  }

  private openLab(code: string): void {
    this.loadingLab.set(true);
    this.error.set('');
    this.api.lab(code).subscribe({
      next: (context) => {
        this.lab.set(context.lab);
        this.signInOffered.set(context.signIn);
        this.results.set(context.results !== false);
        this.homeVisit.set(context.homeVisit ?? null);
        this.step.set('phone');
        this.loadingLab.set(false);
      },
      error: (error: unknown) => {
        this.lab.set(null);
        this.labCode.setValue(code);
        this.step.set('lab');
        this.loadingLab.set(false);
        this.error.set(this.message(error));
      },
    });
  }

  private fail(error: unknown): void {
    this.busy.set(false);
    this.error.set(this.message(error));
  }

  /** The server's words — already in this page's language — else a plain "it did not work". */
  private message(error: unknown): string {
    if (error instanceof ApiError && error.message && error.status !== 0) return error.message;
    return this.transloco.translate(error instanceof ApiError && error.status === 0 ? 'errors.network' : 'common.error');
  }
}
