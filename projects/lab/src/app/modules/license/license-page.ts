import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Alert, Btn, Card, ToastService } from '@space/ui';

import { PERM } from '../../core/permissions/perm-keys';
import { FeaturesService } from '../../core/system/features.service';
import { LicenseApi, LicenseState, LicenseStatus, usable } from './data-access/license.api';

/**
 * `/license` — an offline laboratory server's licence: whether the laboratory
 * may write, until when, and the two steps of renewing it — download the
 * activation request, send it, install the licence file that comes back.
 *
 * An unusable licence never locks anyone out: the laboratory stays readable,
 * printable and exportable, and this page — like the server's own
 * `POST /license` — keeps working while read-only, or a lapsed laboratory could
 * never be renewed.
 */
@Component({
  selector: 'app-license-page',
  imports: [TranslocoDirective, HasPermDirective, Alert, Btn, Card, DatePipe],
  templateUrl: './license-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LicensePage {
  private readonly api = inject(LicenseApi);
  private readonly features = inject(FeaturesService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly PERM = PERM;
  protected readonly status = signal<LicenseStatus | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  /** Why the last installed file was refused, as a state, or null. */
  protected readonly refused = signal<LicenseState | null>(null);

  protected readonly usable = computed(() => {
    const status = this.status();
    return status ? usable(status.state) : false;
  });
  protected readonly tone = computed(() => {
    const state = this.status()?.state;
    return state === 'valid' ? 'success' : state === 'grace' ? 'warning' : 'error';
  });
  protected readonly featureCount = computed(() => {
    const features = this.status()?.license?.features;
    return features === 'all' ? null : (features?.length ?? 0);
  });

  constructor() {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.api
      .status()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (status) => {
          this.status.set(status);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  protected downloadRequest(): void {
    this.busy.set(true);
    this.api
      .activationRequest()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (request) => {
          this.busy.set(false);
          const code = (request['laboratory'] as { code?: string } | undefined)?.code ?? 'laboratory';
          this.save(`activation-request-${code}.json`, JSON.stringify(request, null, 2));
        },
        error: () => this.busy.set(false),
      });
  }

  /** The licence file picked: read as text, sent as it is. */
  protected async install(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 64 * 1024) {
      this.refused.set('malformed');
      return;
    }
    const text = await file.text();
    this.busy.set(true);
    this.refused.set(null);
    this.api
      .install(text)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (status) => {
          this.busy.set(false);
          this.status.set(status);
          this.toaster.show({ icon: 'circle-check', message: this.transloco.translate('lis.license.installed'), type: 'success' });
          // What may be written changed: the menu follows /init.
          this.features.reset();
          this.features.load();
        },
        // A refusal is a 422 with the reason by field (`errors.license`).
        error: (error: { errors?: Record<string, string[] | string> }) => {
          this.busy.set(false);
          const reason = error?.errors?.['license'];
          this.refused.set(((Array.isArray(reason) ? reason[0] : reason) as LicenseState) ?? 'malformed');
        },
      });
  }

  private save(name: string, text: string): void {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }
}
