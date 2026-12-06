import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, SaControl, Selection } from '@space/ui';

import { ActivationOutcome } from '../../core/desktop/desktop';
import { PrintService } from '../../core/print/print.service';
import { Finished, SetupState } from './setup.state';

/** Why online activation did not finish, as `lis.setup.install.activationReasons.*` words them. */
const ACTIVATION_REASONS = new Set(['unreachable', 'used', 'revoked', 'unknown', 'not-answering', 'sign-in']);

/**
 * The server is in: whether the laboratory is licensed — with one more try,
 * here, when the platform could not be reached at installation — and the
 * RECOVERY SHEET (D24): the backup administrator and the recovery passphrase
 * the installer made, shown this once. The laboratory opens only once the
 * sheet has been printed (or saved as a PDF from the same dialog), or the
 * person says they kept it: without the passphrase no backup can be restored.
 *
 * Rendered by the page only while `SetupState.finished` is set.
 */
@Component({
  selector: 'app-setup-done',
  imports: [TranslocoDirective, ReactiveFormsModule, Alert, Btn, Card, SaControl, Selection],
  templateUrl: './setup-done.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SetupDone {
  private readonly state = inject(SetupState);
  private readonly transloco = inject(TranslocoService);
  private readonly print = inject(PrintService);
  private readonly sheetBlock = viewChild.required<ElementRef<HTMLElement>>('sheetBlock');

  protected readonly done = computed(() => this.state.finished() as Finished);
  protected readonly sheet = computed(() => this.done().recovery);
  protected readonly labName = computed(() => {
    const { name, code } = this.sheet().laboratory;
    return (this.transloco.getActiveLang() === 'en' ? name.en : name.ar) || code;
  });
  protected readonly activationWhy = computed(() => this.reasonWords(this.done().activation));
  protected readonly today = new Date().toLocaleDateString('en-CA');

  protected readonly password = new FormControl('', { nonNullable: true });
  /**
   * Bound with `[formGroup]`, which is what fires `(ngSubmit)` and stops the browser's own
   * submit. A bare `<form>` reloaded the window instead — and with it went this sheet,
   * which is shown only once.
   */
  protected readonly retryForm = new FormGroup({ password: this.password });
  protected readonly activatingNow = signal(false);
  protected readonly kept = new FormControl(false, { nonNullable: true });
  protected readonly keptNow = toSignal(this.kept.valueChanges, { initialValue: false });

  /** Online activation again: the owner's password, typed again, signs in to this PC's server only. */
  protected async activate(): Promise<void> {
    const { key, recovery } = this.done();
    if (!key) return;
    this.activatingNow.set(true);
    try {
      const outcome = await this.state.bridge.activate({ key, code: recovery.laboratory.code, username: recovery.username, password: this.password.value });
      this.password.setValue('');
      this.state.finished.update((finished) => finished && { ...finished, activation: outcome });
    } finally {
      this.activatingNow.set(false);
    }
  }

  /** The system's print dialog, which also saves as PDF; printing counts as keeping it. */
  protected printSheet(): void {
    this.print.printElement(this.sheetBlock().nativeElement, { title: `${this.transloco.translate('lis.setup.done.sheet.title')} — ${this.sheet().laboratory.code}` });
    this.kept.setValue(true);
  }

  protected openLab(): void {
    if (!this.kept.value) return;
    void this.state.bridge.openLab();
  }

  private reasonWords(outcome: ActivationOutcome | null): string {
    if (!outcome || outcome.ok) return '';
    const reason = outcome.step === 'sign-in' ? 'sign-in' : ACTIVATION_REASONS.has(outcome.reason) ? outcome.reason : 'other';
    return this.transloco.translate(`lis.setup.install.activationReasons.${reason}`, { why: outcome.message ?? outcome.reason });
  }
}
