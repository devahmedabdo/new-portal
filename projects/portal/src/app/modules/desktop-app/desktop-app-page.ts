import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { Alert, Badge, Btn, Icon, ToastService } from '@space/ui';
import { firstValueFrom, tap } from 'rxjs';

import { PERM } from '../../core/permissions/perm-keys';
import { DesktopReleasesApi, DesktopReleasesOverview } from './data-access/desktop-releases.api';

/** The command that publishes a release, as the page shows it while nothing is (desktop/README.md). */
export const PUBLISH_COMMAND =
  'npm run release:publish -- --installer="release\\Space Lab Setup x.y.z.exe" --key=E:\\space-lab-update-2026-1.pem --kid=2026-1 --notes-ar="…" --notes-en="…" --upload';

/** The permanent download link — what to give a new laboratory. */
export const PERMANENT_LINK_PATH = '/desktop/download/latest';

/**
 * `/desktop-app` — the laboratory's desktop app as published for download
 * (admin `GET /desktop-releases`, needs `desktop-releases:view`).
 *
 * A release is put on the platform, signed, by the release tool on the
 * machine that holds the release key; this page only shows it. Installed apps
 * find it on their own within six hours. *Notify all customers*
 * (`desktop-releases:create`) is the operator's word on top: a notification in
 * the bell of every active user of every laboratory working online — which
 * cannot be taken back, so it asks first, and a second one for the same
 * version asks again.
 */
@Component({
  selector: 'app-desktop-app-page',
  templateUrl: './desktop-app-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, DecimalPipe, HasPermDirective, Alert, Badge, Btn, Icon],
})
export class DesktopAppPage {
  private readonly api = inject(DesktopReleasesApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  protected readonly PERM = PERM;
  protected readonly PUBLISH_COMMAND = PUBLISH_COMMAND;

  protected readonly overview = signal<DesktopReleasesOverview | null>(null);
  protected readonly loading = signal(true);
  protected readonly failure = signal<string | null>(null);

  protected readonly release = computed(() => this.overview()?.release ?? null);
  /** Complete on the server: what an installed app would accept, and what a notice may point at. */
  protected readonly complete = computed(() => {
    const release = this.release();
    return !!release && release.signed && release.installerFound;
  });
  /** The notice already sent for the version published now, if any. */
  protected readonly announced = computed(() => {
    const version = this.release()?.version;
    return version ? (this.overview()?.notices.find((notice) => notice.version === version) ?? null) : null;
  });
  protected readonly permanentLink = computed(() => {
    const url = this.release()?.downloadUrl;
    return url ? url.replace(/\/desktop\/download\/[^/]+$/, PERMANENT_LINK_PATH) : '';
  });
  protected readonly sizeMb = computed(() => Math.round((this.release()?.size ?? 0) / 1024 ** 2));

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.api.overview().subscribe({
      next: (overview) => {
        this.overview.set(overview);
        this.failure.set(null);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.failure.set(error instanceof Error ? error.message : String(error));
        this.loading.set(false);
      },
    });
  }

  /** The release's notes in the page's language, or the other when only it was written. */
  protected notes(): string {
    const notes = this.release()?.notes;
    if (!notes) return '';
    return (this.transloco.getActiveLang() === 'en' ? notes.en || notes.ar : notes.ar || notes.en).trim();
  }

  protected notify(): void {
    const release = this.release();
    if (!release || !this.complete()) return;
    const again = !!this.announced();
    void this.confirm
      .ask({
        titleKey: again ? 'portal.desktopApp.notifyAgainTitle' : 'portal.desktopApp.notifyTitle',
        messageKey: again ? 'portal.desktopApp.notifyAgainMessage' : 'portal.desktopApp.notifyMessage',
        confirmKey: 'portal.desktopApp.notifyConfirm',
        color: again ? 'warning' : 'primary',
        icon: 'bell',
        action: () =>
          firstValueFrom(
            this.api.notify(release.version, again).pipe(
              tap((sent) =>
                this.toaster.show({
                  icon: 'bell',
                  type: 'success',
                  message: this.transloco.translate('portal.desktopApp.notified', { users: sent.users, customers: sent.customers, version: sent.version }),
                }),
              ),
            ),
          ),
      })
      .then((ok) => {
        if (ok) this.load();
      });
  }
}
