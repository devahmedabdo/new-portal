import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { NotificationsService } from '../layout/components/notifications/notifications.service';
import { CriticalAlertsApi } from '../../modules/results/data-access/results.api';
import { CriticalAlertRow } from '../../modules/results/data-access/results.models';
import { PermissionsService } from '@space/core-permissions';
import { PERM } from '../permissions/perm-keys';
import { FeaturesService } from './features.service';

/**
 * Session bootstrap — what the chrome needs on every screen, once per session.
 *
 * The tenant, the user and the permission map come with the login response.
 * Beside them:
 *
 *   - the plan's FEATURES, from `GET /init` (API guide section 15.1), through
 *     `FeaturesService` — what the sidebar and the gated buttons draw from
 *   - the notification bell badge (`GET /notifications/unread-count`)
 *   - the pending critical alerts badge (`GET /critical-alerts/pending`)
 *
 * `/init` also carries counters for both badges, but they stay on their own
 * endpoints: they are refreshed after the actions that change them, and
 * `/init` is the heavier call to repeat for that.
 *
 * It follows the session by itself: loaded when a user is signed in — at start
 * up from a stored session, and after a login without a reload (a second
 * workspace added mid-session included) — and reset when they sign out, so the
 * next user never inherits the previous lab's plan or badges. `app.config.ts`
 * still calls `load()` at start up; the second call is a no-op.
 */
@Injectable({ providedIn: 'root' })
export class SystemInitService {
  private readonly auth = inject(AuthService);
  private readonly notifications = inject(NotificationsService);
  private readonly alertsApi = inject(CriticalAlertsApi);
  private readonly permissions = inject(PermissionsService);
  private readonly features = inject(FeaturesService);

  private loaded = false;

  /** Everything still awaiting notification — the alert badge and widget. */
  readonly pendingAlerts = signal<CriticalAlertRow[]>([]);
  readonly pendingAlertsCount = computed(() => this.pendingAlerts().length);
  /**
   * True while the pending alerts are being read. Until they arrive, "nothing
   * pending" is not known — the home page shows a placeholder rather than
   * the reassurance it would give for an empty list.
   */
  readonly alertsLoading = signal(false);

  /** The lab this session belongs to (name + logo for the chrome). */
  readonly tenant = computed(() => this.auth.tenantInfo());

  /**
   * WHICH lab is signed in, or null. A string, so a token refresh — a new
   * session object for the same lab — is not a change. Adding a second
   * workspace signs in without a reload, and keying on `isAuthenticated`
   * alone would keep the first lab's plan and badges through it.
   */
  private readonly sessionKey = computed(() =>
    this.auth.isAuthenticated() ? (this.auth.tenantInfo()?._id ?? '') : null,
  );

  /** The `sessionKey` the current load belongs to. */
  private loadedFor: string | null = null;

  constructor() {
    effect(() => {
      const key = this.sessionKey();
      untracked(() => {
        // Start-up already loaded for this lab (`app.config.ts`): nothing to redo.
        if (this.loaded && this.loadedFor === key) return;
        if (this.loaded) this.reset();
        if (key !== null) this.load();
      });
    });
  }

  load(): void {
    if (this.loaded || !this.auth.isAuthenticated()) return;
    this.loaded = true;
    this.loadedFor = this.sessionKey();

    this.features.load();
    this.notifications.refreshCount();
    this.refreshAlerts();
  }

  /** Re-read the pending alerts (after an acknowledgement, or on demand). */
  refreshAlerts(): void {
    if (!this.permissions.has(PERM.criticalAlertsView)) return;
    this.alertsLoading.set(true);
    this.alertsApi.pending().subscribe({
      next: (alerts) => {
        this.pendingAlerts.set(alerts ?? []);
        this.alertsLoading.set(false);
      },
      error: () => {
        this.pendingAlerts.set([]);
        this.alertsLoading.set(false);
      },
    });
  }

  /** Drop an alert from the badge without a refetch. */
  removeAlert(id: string): void {
    this.pendingAlerts.update((alerts) => alerts.filter((alert) => alert._id !== id));
  }

  reset(): void {
    this.loaded = false;
    this.loadedFor = null;
    this.pendingAlerts.set([]);
    this.features.reset();
  }
}
