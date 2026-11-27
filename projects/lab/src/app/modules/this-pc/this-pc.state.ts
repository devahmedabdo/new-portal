import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

import {
  ConnectorStatus,
  DesktopProblem,
  DesktopService,
  DesktopSettings,
  LabConnection,
  MovedSummary,
  ServerStatus,
  ServerUpdateStatus,
  SpaceDesktop,
  UpdateStatus,
  canUpdate,
  canUpdateServer,
} from '../../core/desktop/desktop';

const SERVER_POLL_MS = 10_000;

/** Configuration paths, as `lis.thisPc.fields.*` names them (a key cannot hold the dot). */
const FIELD_KEYS: Record<string, string> = {
  'deployment.profile': 'profile',
  'deployment.cloudUrl': 'cloudUrl',
  'deployment.host.url': 'hostUrl',
  'connector.serverUrl': 'serverUrl',
};

/**
 * What the *This PC* tabs share, for as long as the page is open: the shell's
 * settings, the connector as it is now (pushed by the shell), the laboratory
 * as this PC reaches it (pushed too), and — on a server PC — the server's own
 * report, read every ten seconds, as the settings window used to.
 *
 * Provided by the page, so it starts and stops with it.
 */
@Injectable()
export class ThisPcState {
  /** The route only matches with a bridge (`desktopGuard`). */
  readonly bridge: SpaceDesktop = inject(DesktopService).bridge as SpaceDesktop;
  private readonly transloco = inject(TranslocoService);

  readonly settings = signal<DesktopSettings | null>(null);
  readonly status = signal<ConnectorStatus | null>(null);
  readonly connection = signal<LabConnection | null>(null);
  readonly server = signal<ServerStatus | null>(null);
  readonly moved = signal<MovedSummary | null>(null);
  /** This app's own update (D27) — null on a shell from before, which cannot update itself. */
  readonly update = signal<UpdateStatus | null>(null);
  readonly selfUpdating = canUpdate(this.bridge);
  /** The laboratory server the shell carries against this PC's (D29) — null without a shell that can say. */
  readonly serverUpdate = signal<ServerUpdateStatus | null>(null);
  readonly serverUpdating = canUpdateServer(this.bridge);
  /** Something to do on the Updates tab: a release found, or downloaded and waiting — or a newer server to install. */
  readonly updateWaiting = computed(() => {
    const state = this.update()?.state;
    return state === 'available' || state === 'ready' || (this.isServer() && this.serverUpdate()?.state === 'available');
  });
  /** The shell refused to answer — this page is not where it should be. */
  readonly unreachable = signal(false);

  readonly profile = computed(() => this.settings()?.profile ?? null);
  /** This PC runs the laboratory server: on its own, or for the laboratory's network. */
  readonly isServer = computed(() => this.profile() === 'standalone' || this.profile() === 'host');
  readonly isHost = computed(() => this.profile() === 'host');

  constructor() {
    const stopStatus = this.bridge.onStatus((status) => this.status.set(status));
    const stopConnection = this.bridge.onConnection((connection) => this.connection.set(connection));
    const stopUpdate = canUpdate(this.bridge) ? this.bridge.onUpdate((status) => this.update.set(status)) : () => undefined;
    const stopServerUpdate = canUpdateServer(this.bridge) ? this.bridge.onServerUpdate((status) => this.serverUpdate.set(status)) : () => undefined;
    const timer = setInterval(() => void this.pollServer(), SERVER_POLL_MS);
    inject(DestroyRef).onDestroy(() => {
      stopStatus();
      stopConnection();
      stopUpdate();
      stopServerUpdate();
      clearInterval(timer);
    });
    void this.load();
  }

  async load(): Promise<void> {
    try {
      const [settings, status, connection] = await Promise.all([this.bridge.settings(), this.bridge.status(), this.bridge.connection()]);
      this.settings.set(settings);
      this.status.set(status);
      this.connection.set(connection);
      if (canUpdate(this.bridge)) this.update.set(await this.bridge.updateStatus());
      if (canUpdateServer(this.bridge) && this.isServer()) this.serverUpdate.set(await this.bridge.serverUpdateStatus());
      await this.pollServer();
    } catch {
      this.unreachable.set(true);
    }
  }

  /** The server's report and a move online — only where there is a server to ask. */
  async pollServer(): Promise<void> {
    const profile = this.profile();
    try {
      this.moved.set(profile && profile !== 'online' ? await this.bridge.serverMoved() : null);
      this.server.set(this.isServer() ? await this.bridge.serverStatus() : null);
    } catch {
      // The next poll tries again; nothing here is worth an error on screen.
    }
  }

  /** After an action the shell answered with fresh settings. */
  adopt(settings: DesktopSettings | undefined): void {
    if (settings) this.settings.set(settings);
  }

  /** A refused part of the configuration, in words: "Lab address: must start with https://". */
  describe(problem: DesktopProblem): string {
    const field = FIELD_KEYS[problem.path];
    const name = field ? this.transloco.translate(`lis.thisPc.fields.${field}`) : problem.path;
    return `${name}: ${this.transloco.translate(`lis.thisPc.problems.${problem.code}`)}`;
  }
}
