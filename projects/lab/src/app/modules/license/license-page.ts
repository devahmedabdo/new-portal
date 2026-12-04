import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { FormsModule } from '@angular/forms';
import { Alert, Btn, Card, SaControl, ToastService } from '@space/ui';

import { PERM } from '../../core/permissions/perm-keys';
import { FeaturesService } from '../../core/system/features.service';
import { LicenseApi, LicenseState, LicenseStatus, RefreshResult, ReleaseResult, usable } from './data-access/license.api';

/** `failed` reasons that are about reaching the platform, not about the licence it sent. */
const PLATFORM_REASONS = ['unreachable', 'not-configured', 'unknown', 'moved', 'refused', 'malformed'];

/**
 * What a look at the platform found, as the alert says it: its colour, and the
 * translation keys of its sentence (two when the platform's licence was
 * refused here: what happened, then why).
 */
export function refreshView(result: RefreshResult): { color: 'success' | 'neutral' | 'warning' | 'error'; keys: string[] } {
  switch (result.outcome) {
    case 'updated':
      return { color: 'success', keys: ['lis.license.update.results.updated'] };
    case 'current':
      return { color: 'neutral', keys: ['lis.license.update.results.current'] };
    case 'none':
      return { color: 'warning', keys: ['lis.license.update.results.none'] };
    default: {
      const reason = result.reason ?? 'refused';
      return PLATFORM_REASONS.includes(reason)
        ? { color: reason === 'unreachable' ? 'warning' : 'error', keys: [`lis.license.update.failed.${reason}`] }
        : { color: 'error', keys: ['lis.license.update.failed.licence', `lis.license.refused.${reason}`] };
    }
  }
}

/**
 * `/license` — an offline laboratory server's licence: whether the laboratory
 * may write, until when, and two ways of getting a new one — from the platform
 * (*Check for an update*: what the supplier changed — a feature added such as
 * WhatsApp, a later end date — arrives with one click, or by itself twice a
 * day), or by file: download the activation request, send it, install the
 * licence file that comes back.
 *
 * An unusable licence never locks anyone out: the laboratory stays readable,
 * printable and exportable, and this page — like the server's own
 * `POST /license` — keeps working while read-only, or a lapsed laboratory could
 * never be renewed.
 */
@Component({
  selector: 'app-license-page',
  imports: [TranslocoDirective, HasPermDirective, Alert, Btn, Card, DatePipe, FormsModule, SaControl],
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
  protected readonly checking = signal(false);
  /** Cancelling: the code typed to confirm, the request in flight, and why it failed. */
  protected releaseCode = '';
  protected readonly releasing = signal(false);
  protected readonly releaseFailed = signal<string | null>(null);
  /** What the last look at the platform found, as the alert says it; null before one. */
  protected readonly checked = signal<ReturnType<typeof refreshView> | null>(null);

  protected readonly usable = computed(() => {
    const status = this.status();
    return status ? usable(status.state) : false;
  });
  protected readonly tone = computed(() => {
    const state = this.status()?.state;
    return state === 'valid' ? 'success' : state === 'grace' ? 'warning' : 'error';
  });
  /** Space Link, a yearly subscription of its own: until when, included with no end of its own, or not included. */
  protected readonly link = computed(() => {
    const l = this.status()?.license;
    if (!l) return null;
    const end = l.featureEnds?.['integrations.link'];
    if (end && Date.parse(end) > Date.now()) return { kind: 'until' as const, until: end };
    const has = !end && (l.features === 'all' || l.features.includes('integrations.link'));
    return { kind: has ? ('included' as const) : ('none' as const), until: null };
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

  /**
   * Asks the platform for this server's newest licence. A newer one is
   * installed by the server, and the menu follows `/init` — a feature just
   * added (WhatsApp) appears without signing in again.
   */
  protected checkForUpdate(): void {
    this.checking.set(true);
    this.checked.set(null);
    this.api
      .refresh()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.checking.set(false);
          this.status.set(result.status);
          this.checked.set(refreshView(result));
          if (result.outcome === 'updated') {
            this.features.reset();
            this.features.load();
          }
        },
        // A server error is toasted by the interceptor; nothing more to say here.
        error: () => this.checking.set(false),
      });
  }

  /**
   * Cancels the licence on this PC — before moving the laboratory to another.
   * Only once the laboratory's code is typed, and only online: the platform is
   * told first, then this server is read-only for good (nothing is deleted).
   */
  protected release(): void {
    const code = this.status()?.license?.laboratory.code ?? '';
    if (!code || this.releaseCode.trim().toLowerCase() !== code.toLowerCase() || this.releasing()) return;
    this.releasing.set(true);
    this.releaseFailed.set(null);
    this.api
      .release(this.releaseCode.trim())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result: ReleaseResult) => {
          this.releasing.set(false);
          this.status.set(result.status);
          if (result.outcome === 'released') {
            this.releaseCode = '';
            this.toaster.show({ icon: 'circle-check', message: this.transloco.translate('lis.license.release.done'), type: 'success' });
            this.features.reset();
            this.features.load();
          } else {
            const reason = result.reason ?? 'refused';
            this.releaseFailed.set(['unreachable', 'not-configured', 'other-machine', 'missing'].includes(reason) ? reason : 'refused');
          }
        },
        error: () => this.releasing.set(false),
      });
  }

  /** The code typed matches the laboratory's: the button may be pressed. */
  protected releaseReady(): boolean {
    const code = this.status()?.license?.laboratory.code ?? '';
    return !!code && this.releaseCode.trim().toLowerCase() === code.toLowerCase();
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
