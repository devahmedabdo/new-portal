import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { Alert, Btn, Icon, SaControl, ToastService } from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { WhatsappApi } from '../data-access/whatsapp.api';
import { PairingCode, WhatsappStatus } from '../data-access/whatsapp.models';

/** While a QR is shown it rotates about every 20 s; the gateway's own advice is to ask every 3. */
const POLL_MS = 3000;

const hasDigits =
  (min: number): ValidatorFn =>
  (control: AbstractControl) =>
    String(control.value ?? '').replace(/\D/g, '').length >= min ? null : { phone: true };

/**
 * *WhatsApp settings* (`/whatsapp/settings`) — the platform's own number:
 * whether this server has one, linking it (a QR, or a code typed on the phone),
 * a test message, and unlinking it. See
 * `apps/admin/src/modules/whatsapp/FRONTEND.md` §2.
 */
@Component({
  selector: 'app-whatsapp-settings-page',
  templateUrl: './whatsapp-settings-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ReactiveFormsModule, RouterLink, HasPermDirective, Alert, Btn, Icon, SaControl],
  providers: [...provideModal()],
})
export class WhatsappSettingsPage implements OnInit {
  protected readonly PERM = PERM;
  private readonly api = inject(WhatsappApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected readonly status = signal<WhatsappStatus | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly mode = signal<'qr' | 'code'>('qr');
  protected readonly pairing = signal<PairingCode | null>(null);

  protected readonly pairingPhone = new FormControl('', { nonNullable: true, validators: [Validators.required, hasDigits(8)] });
  protected readonly testPhone = new FormControl('', { nonNullable: true, validators: [Validators.required, hasDigits(8)] });

  /**
   * A group per `<form>`, bound with `[formGroup]`: that directive is what catches the
   * submit, stops the browser's own and fires `(ngSubmit)`. A bare `<form>` with only
   * ReactiveFormsModule has none, so Send made the BROWSER submit it and the page just
   * reloaded — no test message, no code (2026-12-06).
   */
  protected readonly testForm = new FormGroup({ phone: this.testPhone });
  protected readonly pairingForm = new FormGroup({ phone: this.pairingPhone });

  /** What to draw: not set up, a link to start, waiting, the QR, or connected. */
  protected readonly view = computed<'loading' | 'unconfigured' | 'unlinked' | 'connecting' | 'qr' | 'open'>(() => {
    const status = this.status();
    if (!status) return this.loading() ? 'loading' : 'unconfigured';
    if (!status.configured) return 'unconfigured';
    switch (status.connection?.connectionStatus) {
      case 'open':
        return 'open';
      case 'qr':
        return 'qr';
      case 'connecting':
        return 'connecting';
      default:
        return 'unlinked';
    }
  });

  protected readonly me = computed(() => this.status()?.connection?.me ?? null);

  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopPolling());
  }

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.api.status().subscribe({
      next: (status) => this.apply(status),
      error: () => {
        this.loading.set(false);
        this.status.set(null);
      },
    });
  }

  protected connect(): void {
    this.busy.set(true);
    this.pairing.set(null);
    this.mode.set('qr');
    this.api.connect().subscribe({
      next: (status) => {
        this.busy.set(false);
        this.apply(status);
      },
      error: () => this.busy.set(false),
    });
  }

  protected requestCode(): void {
    if (this.pairingPhone.invalid) {
      this.pairingPhone.markAsTouched();
      return;
    }
    this.busy.set(true);
    this.api.pairingCode(this.pairingPhone.value).subscribe({
      next: (code) => {
        this.busy.set(false);
        this.pairing.set(code);
        this.startPolling();
      },
      error: () => this.busy.set(false),
    });
  }

  protected sendTest(): void {
    if (this.testPhone.invalid) {
      this.testPhone.markAsTouched();
      return;
    }
    this.busy.set(true);
    this.api.test(this.testPhone.value).subscribe({
      next: () => {
        this.busy.set(false);
        this.toaster.show({ icon: 'whatsapp', message: this.transloco.translate('portal.whatsapp.settings.testSent'), type: 'success' });
      },
      error: () => this.busy.set(false),
    });
  }

  protected unlink(): void {
    void this.confirm
      .ask({
        titleKey: 'portal.whatsapp.settings.unlinkTitle',
        messageKey: 'portal.whatsapp.settings.unlinkMessage',
        color: 'error',
        action: () => this.api.logout(),
      })
      .then((ok) => {
        if (ok) this.load();
      });
  }

  private apply(status: WhatsappStatus): void {
    const was = this.status()?.connection?.connectionStatus;
    this.loading.set(false);
    this.status.set(status);
    const now = status.connection?.connectionStatus;
    if (now === 'open' && was && was !== 'open') {
      this.pairing.set(null);
      this.toaster.show({ icon: 'whatsapp', message: this.transloco.translate('portal.whatsapp.settings.linked'), type: 'success' });
    }
    if (now === 'qr' || now === 'connecting' || (this.pairing() && now !== 'open')) this.startPolling();
    else this.stopPolling();
  }

  private startPolling(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.api.status().subscribe({ next: (s) => this.apply(s), error: () => undefined }), POLL_MS);
  }

  private stopPolling(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
