import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, Loading, SaControl, ToastService } from '@space-ui/ui';

import { Id } from '../../../core/models/hd.models';
import { CustomerSuccessApi } from '../data-access/customer-success.api';
import { CsClientAccount } from '../data-access/customer-success.models';

/**
 * Client info tab — the contact details, with an inline edit.
 *
 * `username` is shown but never editable: it is the client's login, set at
 * signup, and the update endpoint does not accept it.
 */
@Component({
  selector: 'app-client-info-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, Card, Btn, Alert, Loading, SaControl],
  template: `
    <ng-container *transloco="let t">
      @if (loading()) {
        <sa-loading></sa-loading>
      } @else if (loadFailed()) {
        <sa-alert color="error" icon="circle-error">{{ t('errors.generic') }}</sa-alert>
      } @else if (account(); as account) {
        <sa-card [title]="t('hd.cs.clientInfo.title')" title_icon="user-card">
          @if (editing()) {
            <form [formGroup]="form" (ngSubmit)="save()" class="grid gap-4">
              <div class="grid gap-4 sm:grid-cols-2">
                <sa-control formControlName="name" [required]="true"
                  [label]="t('hd.cs.clientInfo.name')"></sa-control>

                <!--
                  Static, not a disabled input: the login cannot change and the
                  update endpoint ignores it, so a greyed-out field would only
                  invite people to try.
                -->
                <div>
                  <span class="mb-1 block text-sm font-medium">
                    {{ t('hd.cs.clientInfo.username') }}
                  </span>
                  <p class="rounded-[10px] bg-panel-hover px-3 py-2.5 text-ink-secondary">
                    {{ account.username }}
                  </p>
                  <span class="mt-1 block text-xs text-ink-muted">
                    {{ t('hd.cs.clientInfo.usernameLocked') }}
                  </span>
                </div>

                <sa-control formControlName="email" type="email" [required]="true"
                  [label]="t('hd.cs.clientInfo.email')"></sa-control>
                <sa-control formControlName="phone" [required]="true"
                  [label]="t('hd.cs.clientInfo.phone')"></sa-control>
              </div>

              <div class="flex items-center justify-end gap-2">
                <sa-btn type="button" variant="" (clicked)="cancel()">
                  {{ t('common.cancel') }}
                </sa-btn>
                <sa-btn type="submit" icon="save" [loading]="saving()" color="success" variant="primary">
                  {{ t('common.save') }}
                </sa-btn>
              </div>
            </form>
          } @else {
            <dl class="grid gap-3 sm:grid-cols-2">
              <div>
                <dt class="text-ink-secondary">{{ t('hd.cs.clientInfo.name') }}</dt>
                <dd class="text-base">{{ account.name || '—' }}</dd>
              </div>
              <div>
                <dt class="text-ink-secondary">{{ t('hd.cs.clientInfo.username') }}</dt>
                <dd class="text-base">{{ account.username || '—' }}</dd>
              </div>
              <div>
                <dt class="text-ink-secondary">{{ t('hd.cs.clientInfo.email') }}</dt>
                <dd class="text-base">{{ account.email || '—' }}</dd>
              </div>
              <div>
                <dt class="text-ink-secondary">{{ t('hd.cs.clientInfo.phone') }}</dt>
                <dd class="text-base">{{ account.phone || '—' }}</dd>
              </div>
            </dl>

            <sa-btn class="mt-4 block w-fit" icon="edit" variant="" (clicked)="edit()">
              {{ t('common.edit') }}
            </sa-btn>
          }
        </sa-card>
      }
    </ng-container>
  `,
})
export class ClientInfoTab {
  readonly registerId = input.required<Id>();

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(CustomerSuccessApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly account = signal<CsClientAccount | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly editing = signal(false);
  protected readonly saving = signal(false);

  protected readonly form = this.fb.group({
    name: this.fb.control('', Validators.required),
    email: this.fb.control('', [Validators.required, Validators.email]),
    phone: this.fb.control('', Validators.required),
  });

  constructor() {
    queueMicrotask(() => this.load());
  }

  protected edit(): void {
    const account = this.account();
    if (!account) return;
    this.form.reset({ name: account.name, email: account.email, phone: account.phone });
    this.editing.set(true);
  }

  /** Restores from the loaded record rather than keeping a second snapshot. */
  protected cancel(): void {
    this.editing.set(false);
  }

  protected save(): void {
    const account = this.account();
    if (!account || this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    // Written by the CLIENT uuid from the read, not by `register_id`.
    this.api
      .updateAccount(account.uuid, this.form.getRawValue())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.editing.set(false);
          this.account.set({ ...account, ...updated });
          this.toaster.show({
            message: this.transloco.translate('hd.cs.clientInfo.saved'),
            icon: 'circle-check',
            type: 'success',
          });
        },
        // 422s land on the fields; anything else the interceptor toasted.
        error: () => this.saving.set(false),
      });
  }

  private load(): void {
    this.api
      .account(this.registerId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (account) => {
          this.account.set(account);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }
}
