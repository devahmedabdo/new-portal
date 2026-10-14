import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { ToastService } from '@space/ui';

/**
 * Toasts by translation key.
 *
 * `ToastService` takes a finished string, so every call site would otherwise
 * repeat `inject(TranslocoService).translate(...)` and pick its own icon for
 * the same kind of event. Three verbs, fixed icons, keys in and nothing else.
 */
@Injectable({ providedIn: 'root' })
export class Toaster {
  private readonly toasts = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  success(key: string, params?: Record<string, unknown>): void {
    this.toasts.show({
      type: 'success',
      icon: 'circle-check',
      message: this.transloco.translate(key, params),
    });
  }

  warning(key: string, params?: Record<string, unknown>): void {
    this.toasts.show({
      type: 'warning',
      icon: 'triangle-info',
      message: this.transloco.translate(key, params),
    });
  }

  /** Also used for deletions, which are destructive rather than failures. */
  error(key: string, params?: Record<string, unknown>): void {
    this.toasts.show({
      type: 'error',
      icon: 'circle-error',
      message: this.transloco.translate(key, params),
    });
  }

  deleted(key: string, params?: Record<string, unknown>): void {
    this.toasts.show({
      type: 'error',
      icon: 'delete',
      header: this.transloco.translate('common.deleted'),
      message: this.transloco.translate(key, params),
    });
  }
}
