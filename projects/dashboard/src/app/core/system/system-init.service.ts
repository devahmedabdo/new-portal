import { computed, inject, Injectable, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { NotificationsService } from '../layout/components/notifications/notifications.service';
import { CriticalAlertsApi } from '../../modules/results/data-access/results.api';
import { CriticalAlertRow } from '../../modules/results/data-access/results.models';
import { PermissionsService } from '@space-core-permissions';
import { PERM } from '../permissions/perm-keys';

/**
 * Session bootstrap. The LIS has no single init endpoint — the login response
 * already carries the tenant, the user and the permission map — so this
 * service seeds the two counters the chrome shows on every screen:
 *
 *   - the notification bell badge (`GET /notifications/unread-count`)
 *   - the pending critical alerts badge (`GET /critical-alerts/pending`)
 *
 * Both are cheap and permission-gated, and both are refreshed after the
 * actions that change them rather than polled.
 */
@Injectable({ providedIn: 'root' })
export class SystemInitService {
  private readonly auth = inject(AuthService);
  private readonly notifications = inject(NotificationsService);
  private readonly alertsApi = inject(CriticalAlertsApi);
  private readonly permissions = inject(PermissionsService);

  private loaded = false;

  /** Everything still awaiting notification — the alert badge and widget. */
  readonly pendingAlerts = signal<CriticalAlertRow[]>([]);
  readonly pendingAlertsCount = computed(() => this.pendingAlerts().length);

  /** The lab this session belongs to (name + logo for the chrome). */
  readonly tenant = computed(() => this.auth.tenantInfo());

  load(): void {
    if (this.loaded || !this.auth.isAuthenticated()) return;
    this.loaded = true;

    this.notifications.refreshCount();
    this.refreshAlerts();
  }

  /** Re-read the pending alerts (after an acknowledgement, or on demand). */
  refreshAlerts(): void {
    if (!this.permissions.has(PERM.criticalAlertsView)) return;
    this.alertsApi.pending().subscribe({
      next: (alerts) => this.pendingAlerts.set(alerts ?? []),
      error: () => this.pendingAlerts.set([]),
    });
  }

  /** Drop an alert from the badge without a refetch. */
  removeAlert(id: string): void {
    this.pendingAlerts.update((alerts) => alerts.filter((alert) => alert._id !== id));
  }

  reset(): void {
    this.loaded = false;
    this.pendingAlerts.set([]);
  }
}
