import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, Tab, TabContent, Tabs } from '@space/ui';

import { canBranch, canKeepCopy, canManageBackups, canSpaceLink } from '../../core/desktop/desktop';
import { BranchServerPanel } from '../../shared/branch-server/branch-server-panel';
import { CopyThisPc } from '../working-offline/copy-this-pc';
import { BackupsTab } from './backups-tab';
import { ConnectorTab } from './connector-tab';
import { NetworkTab } from './network-tab';
import { PrintingTab } from './printing-tab';
import { ServerTab } from './server-tab';
import { SettingsTab } from './settings-tab';
import { SpaceLinkTab } from './space-link-tab';
import { UpdatesTab } from './updates-tab';
import { ThisPcState } from './this-pc.state';

/**
 * `/this-pc` — this PC in the desktop app: its analyser connector, the
 * laboratory server on it, the PCs paired with it, what it is to the
 * laboratory, and the printer each kind of job goes to (D31). The screens the
 * shell's settings window used to have, drawn by the lab app and reached
 * through the desktop app's bridge (D21).
 *
 * Exists only there: the route needs the bridge, and so does the menu entry.
 * Opened signed in from the menu, or signed out from the login screen
 * (`/auth/this-pc`) — like the settings window it replaces, it is for whoever
 * is at this PC: what could hurt asks in the shell's own dialog or Windows'.
 */
@Component({
  selector: 'app-this-pc-page',
  imports: [TranslocoDirective, Alert, Btn, Tabs, Tab, TabContent, ConnectorTab, ServerTab, BackupsTab, SpaceLinkTab, NetworkTab, SettingsTab, PrintingTab, UpdatesTab, CopyThisPc, BranchServerPanel],
  templateUrl: './this-pc-page.html',
  providers: [ThisPcState],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ThisPcPage {
  protected readonly state = inject(ThisPcState);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);

  /** Opened from the login screen: no layout around it, so it says what it is and leads back. */
  protected readonly signedOut = inject(ActivatedRoute).snapshot.data['signedOut'] === true;
  protected readonly following = signal(false);
  protected readonly followFailed = signal('');

  /** The laboratory, as this PC reaches it, in the page's language. */
  protected readonly connectionLabel = computed(() => {
    const connection = this.state.connection();
    if (!connection) return '';
    return this.transloco.getActiveLang() === 'en' ? connection.label.en : connection.label.ar;
  });
  protected readonly connectionTrouble = computed(() => {
    const state = this.state.connection()?.state;
    return !!state && state !== 'connected' && state !== 'not-set-up';
  });

  /** The configuration in use: a file that had to be recovered, and the parts refused. */
  protected readonly notices = computed(() => {
    const settings = this.state.settings();
    if (!settings) return [];
    const lines = settings.recovery ? [this.transloco.translate(`lis.thisPc.recovery.${settings.recovery}`)] : [];
    return [...lines, ...settings.problems.map((problem) => this.state.describe(problem))];
  });

  /** The Backups tab (D34): only with a shell that manages them. */
  protected readonly backupsSupported = canManageBackups(this.state.bridge);
  /**
   * A backup that failed, or a place that did not get its copy — the tab says so before it is
   * opened. A stick that is simply out is no trouble for a week: some laboratories plug it in on Fridays.
   */
  protected readonly backupTrouble = computed(() => {
    const backup = this.state.server()?.backup;
    if (!backup) return false;
    if (backup.last && !backup.last.ok) return true;
    const week = 7 * 24 * 60 * 60_000;
    return !!backup.destinations?.some((d) => {
      if (!d.last || d.last.ok) return false;
      if (d.last.reason !== 'not-connected') return true;
      return !d.last.copiedAt || Date.now() - Date.parse(d.last.copiedAt) > week;
    });
  });

  /** Working without internet (D37): an online laboratory's PC whose shell keeps a branch copy. */
  protected readonly copySupported = canKeepCopy(this.state.bridge);

  /** The Space Link tab (D38): only with a shell that switches it. */
  protected readonly linkSupported = canSpaceLink(this.state.bridge);
  /** Switched on, but refused or not reaching the platform: the tab says so before it is opened. */
  protected readonly linkTrouble = computed(() => {
    const link = this.state.server()?.link;
    return !!link?.enabled && (link.state === 'refused' || link.state === 'unreachable');
  });

  /** A BRANCH SERVER on this PC (D40), with a shell that carries its calls: the Branch tab. */
  protected readonly branchBridge = canBranch(this.state.bridge) ? this.state.bridge : null;
  protected readonly branchInstalled = signal(false);

  constructor() {
    void this.branchBridge?.branchStatus().then(
      (pc) => this.branchInstalled.set(pc.installed),
      () => undefined,
    );
  }

  protected readonly movedCompleted = computed(() => {
    const moved = this.state.moved();
    return moved?.stage === 'completed' && !!moved.movedTo;
  });

  /** After the laboratory moved online: this PC opens it there. The shell asks first. */
  protected async followMove(): Promise<void> {
    this.following.set(true);
    this.followFailed.set('');
    try {
      const result = await this.state.bridge.followMove();
      if (result.ok) this.state.adopt(result.settings);
      else if (result.reason !== 'cancelled') this.followFailed.set(result.reason ?? '');
    } finally {
      this.following.set(false);
    }
  }

  protected backToSignIn(): void {
    void this.router.navigate(['/auth/login']);
  }
}
