import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Card } from '@space/ui';

import { DESKTOP_DOWNLOAD_URL, UpdateStatus, canUpdate, canUpdateServer } from '../../core/desktop/desktop';
import { ThisPcState } from './this-pc.state';

/** Why the platform's release was not believed — the shell refused it, which is the point. */
const REFUSED = new Set(['malformed', 'wrong-product', 'bad-version', 'bad-file', 'bad-size', 'bad-hash', 'unsigned', 'unknown-key', 'bad-signature']);

/** A failure, as one of `lis.thisPc.updates.errors.*`. */
export function updateErrorKey(error: UpdateStatus['error']): 'checkUnreachable' | 'refused' | 'downloadStopped' | 'mismatch' | 'failed' {
  if (!error) return 'failed';
  const unreachable = error.reason === 'unreachable' || error.reason === 'aborted' || error.reason.startsWith('http-');
  if (error.during === 'check') return unreachable ? 'checkUnreachable' : REFUSED.has(error.reason) ? 'refused' : 'failed';
  if (unreachable) return 'downloadStopped';
  return error.reason === 'mismatch' || error.reason === 'too-big' ? 'mismatch' : 'failed';
}

const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;

/**
 * This app's own updates (D27): the version this PC runs, a newer one when the
 * shell found one, and the download and install — each only when the person
 * says so. The shell checks the release against the keys built into it, and
 * the installer against the signed size and SHA-256, before anything runs;
 * installing asks once more, in the shell's own dialog.
 *
 * A shell from before updates (1.0.0) has none of this: the tab says so and
 * offers the installer, once, by hand — later versions arrive here.
 *
 * On a server PC, the laboratory server too (D29): the app carries one, and
 * once the app has updated itself that one is newer than the server here —
 * whose screens these are. Updating it asks in the shell's own dialog, then
 * Windows asks; the window shows the update and opens the laboratory after it,
 * and the shell says how it went.
 */
@Component({
  selector: 'app-this-pc-updates',
  imports: [TranslocoDirective, DatePipe, Alert, Btn, Card],
  templateUrl: './updates-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UpdatesTab {
  protected readonly state = inject(ThisPcState);
  private readonly transloco = inject(TranslocoService);

  protected readonly status = this.state.update;
  protected readonly installFailed = signal('');
  protected readonly installing = signal(false);

  protected readonly busy = computed(() => {
    const state = this.status()?.state;
    return state === 'checking' || state === 'downloading';
  });

  /** The release's notes in the page's language, or the other one when only it was written. */
  protected readonly notes = computed(() => {
    const notes = this.status()?.release?.notes;
    if (!notes) return '';
    return (this.transloco.getActiveLang() === 'en' ? notes.en || notes.ar : notes.ar || notes.en).trim();
  });

  protected readonly size = computed(() => megabytes(this.status()?.release?.size ?? 0));

  protected readonly progress = computed(() => {
    const progress = this.status()?.progress;
    if (!progress || !progress.total) return null;
    return {
      percent: Math.floor((progress.received * 100) / progress.total),
      received: megabytes(progress.received),
      total: megabytes(progress.total),
    };
  });

  protected readonly errorKey = computed(() => updateErrorKey(this.status()?.error ?? null));

  protected check(): void {
    const bridge = this.state.bridge;
    if (canUpdate(bridge)) void bridge.checkUpdate().then((status) => this.status.set(status));
  }

  protected download(): void {
    const bridge = this.state.bridge;
    if (canUpdate(bridge)) void bridge.downloadUpdate().then((status) => this.status.set(status));
  }

  protected async install(): Promise<void> {
    const bridge = this.state.bridge;
    if (!canUpdate(bridge)) return;
    this.installFailed.set('');
    this.installing.set(true);
    try {
      const result = await bridge.installUpdate();
      // Yes: the app is closing. No: nothing to say.
      if (!result.ok && result.reason !== 'cancelled') this.installFailed.set(result.message || result.reason || '');
    } finally {
      this.installing.set(false);
    }
  }

  protected readonly server = this.state.serverUpdate;
  protected readonly serverBusy = signal(false);

  protected async updateServer(): Promise<void> {
    const bridge = this.state.bridge;
    if (!canUpdateServer(bridge)) return;
    this.serverBusy.set(true);
    try {
      // The shell says how it went, in its own dialog; a "no" to it or to Windows changes nothing here.
      await bridge.updateServer();
      this.server.set(await bridge.serverUpdateStatus());
    } finally {
      this.serverBusy.set(false);
    }
  }

  /** A shell from before updates: the installer, in the system's browser (the shell sends any other address there). */
  protected downloadByHand(): void {
    window.open(DESKTOP_DOWNLOAD_URL, '_blank', 'noopener');
  }
}
