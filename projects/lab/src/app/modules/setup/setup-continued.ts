import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, SaControl } from '@space/ui';

import { ActivationOutcome } from '../../core/desktop/desktop';
import { Continued, SetupState } from './setup.state';

/** Why online activation did not finish, as `lis.setup.install.activationReasons.*` words them. */
const ACTIVATION_REASONS = new Set(['unreachable', 'used', 'revoked', 'unknown', 'not-answering', 'sign-in']);
/** A licence the laboratory works under: anything else opens it read-only. */
const WORKING = new Set(['valid', 'grace']);

/**
 * A laboratory found on a drive and CONTINUED (D39): its data, users and
 * passwords as they were, and the recovery sheet printed at its first
 * installation still the one that opens its backups — so nothing is shown
 * once here, and nothing has to be printed.
 *
 * What may need doing is the LICENCE: it is bound to the PC (D36), and a
 * reinstalled Windows is another PC to it (`other-machine`) until the supplier
 * resets the activation key (portal → Licence alerts) and it is activated again
 * here — the key and the owner's own account, which signs in to THIS PC's server
 * only. Its state is the server's own, from a status written after the
 * installation began: the one in the folder is the previous Windows'.
 *
 * Rendered by the page only while `SetupState.continued` is set.
 */
@Component({
  selector: 'app-setup-continued',
  imports: [TranslocoDirective, ReactiveFormsModule, Alert, Btn, Card, SaControl],
  templateUrl: './setup-continued.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupContinued {
  private readonly state = inject(SetupState);
  private readonly transloco = inject(TranslocoService);

  protected readonly done = computed(() => this.state.continued() as Continued);
  protected readonly code = computed(() => this.done().laboratory.code);

  /** The licence as this Windows' server reads it — null until it has written its state since the installation. */
  protected readonly licence = computed<string | null>(() => {
    const status = this.state.server();
    if (!status?.at || Date.parse(status.at) < Date.parse(this.done().at)) return null;
    return status.license?.state ?? 'missing';
  });
  protected readonly working = computed(() => WORKING.has(this.licence() ?? ''));

  protected readonly form = new FormGroup({
    key: new FormControl('', { nonNullable: true }),
    username: new FormControl('owner', { nonNullable: true }),
    password: new FormControl('', { nonNullable: true }),
  });
  protected readonly activating = signal(false);
  protected readonly outcome = signal<ActivationOutcome | null>(null);
  protected readonly outcomeWords = computed(() => {
    const outcome = this.outcome();
    if (!outcome) return '';
    if (outcome.ok) return this.transloco.translate('lis.setup.continued.activated');
    const reason = outcome.step === 'sign-in' ? 'sign-in' : ACTIVATION_REASONS.has(outcome.reason) ? outcome.reason : 'other';
    return this.transloco.translate(`lis.setup.install.activationReasons.${reason}`, { why: outcome.message ?? outcome.reason });
  });

  /** The key the supplier reset, and the owner's account: the platform licenses THIS PC, and the server takes it. */
  protected async activate(): Promise<void> {
    const code = this.code();
    const { key, username, password } = this.form.getRawValue();
    if (!code || !key.trim()) return;
    this.activating.set(true);
    this.outcome.set(null);
    try {
      const outcome = await this.state.bridge.activate({ key: key.trim(), code, username: username.trim().toLowerCase(), password });
      this.form.controls.password.setValue('');
      this.outcome.set(outcome);
      // The server reads the licence it was given at its next check; the state shown follows it.
      await this.state.pollServer();
    } finally {
      this.activating.set(false);
    }
  }

  protected openLab(): void {
    void this.state.bridge.openLab();
  }
}
