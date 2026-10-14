import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card, Loading, Selection, ToastService } from '@space/ui';

import {
  NotificationPreferences,
  NotificationsApi,
} from '../../core/services/notifications.api';

/**
 * What I want to hear about (`/notifications/preferences`).
 *
 * ## There is no switch for the inbox itself
 *
 * A notification that is not in the inbox is a notification that does not
 * exist, and offering to disable it would be offering to delete work items —
 * which is not a preference, it is a way to miss a failed quality result and
 * have a record saying you chose to.
 *
 * What can be turned off is the INTERRUPTION. `realtime` stops the push, so the
 * bell updates on the next page load instead of instantly, and somebody doing
 * focused work loses nothing.
 *
 * ## Muting cannot silence an emergency, and the screen says so
 *
 * An `urgent` notification ignores every setting here — a preference made in
 * March must not hide a machine going down in September. That is stated on the
 * page rather than left as a surprise, because a setting whose exceptions are
 * undocumented is a setting people mistrust.
 *
 * ## It is per CATEGORY, not per event
 *
 * A preference per event type would be forty switches nobody would ever set,
 * and it would go stale the day a module adds an event. A category is the unit
 * people actually think in — "I work in the laboratory, I do not need
 * production" — and the areas of a factory do not change.
 *
 * ## No permission guards this route
 *
 * They are your own settings, and the endpoint takes the user from the token.
 */
@Component({
  selector: 'app-notification-preferences-page',
  templateUrl: './notification-preferences-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    FormsModule,
    RouterLink,
    Card,
    Btn,
    Alert,
    Loading,
    Selection,
  ],
})
export class NotificationPreferencesPage implements OnInit {
  protected readonly prefs = signal<NotificationPreferences | null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);

  private readonly api = inject(NotificationsApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api
      .preferences()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (prefs) => {
          this.prefs.set(prefs);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  /**
   * Toggle one flag on one category.
   *
   * The whole object is rewritten into the signal rather than mutated, because
   * the template reads it through `OnPush` and a mutated array does not
   * re-render.
   */
  protected toggle(
    category: string,
    field: 'enabled' | 'realtime',
    value: boolean,
  ): void {
    const current = this.prefs();
    if (!current) return;

    this.prefs.set({
      ...current,
      categories: current.categories.map((row) =>
        row.category === category ? { ...row, [field]: value } : row,
      ),
    });
  }

  protected setRealtime(value: boolean): void {
    const current = this.prefs();
    if (!current) return;
    this.prefs.set({ ...current, realtimeEnabled: value });
  }

  /**
   * Save everything at once.
   *
   * Per-switch saving would be a request per click on a screen with twenty-five
   * of them, and a half-applied set of preferences if one failed. One button,
   * one write.
   */
  protected save(): void {
    const current = this.prefs();
    if (!current || this.saving()) return;

    this.saving.set(true);
    this.api
      .updatePreferences({
        realtimeEnabled: current.realtimeEnabled,
        categories: current.categories,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (saved) => {
          // The SERVER's answer, not the local guess — it fills in any category
          // the client did not send, so the screen matches what is stored.
          this.prefs.set(saved);
          this.saving.set(false);
          this.toaster.show({
            icon: 'check-mark',
            type: 'success',
            message: this.transloco.translate('factory.common.saved'),
          });
        },
        error: () => this.saving.set(false),
      });
  }
}
