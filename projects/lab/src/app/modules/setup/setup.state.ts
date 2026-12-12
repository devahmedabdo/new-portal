import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

import {
  ActivationOutcome,
  BranchActivation,
  BranchOnPc,
  BranchRecovery,
  ConnectorStatus,
  DesktopProblem,
  DesktopSettings,
  FoundLaboratory,
  InstallInfo,
  LabConnection,
  RecoverySheet,
  ServerStatus,
  SetupBridge,
  SetupService,
  canBranch,
} from '../../core/desktop/desktop';

/** The server installed in this window's lifetime: what it showed once, and how activation went. */
export interface Finished {
  version: string;
  recovery: RecoverySheet;
  /** The activation key it was installed with — null for a setup key (licensed by hand). */
  key: string | null;
  activation: ActivationOutcome | null;
}

/** A BRANCH SERVER installed in this window's lifetime (D40): its passphrase, shown once, and how its licence went. */
export interface BranchFinished {
  version: string;
  recovery: BranchRecovery;
  /** The branch's activation key — offered again when its licence did not come at installation. */
  key: string;
  activation: BranchActivation;
}

/** The laboratory CONTINUED from the data found on a drive (D39), in this window's lifetime. */
export interface Continued {
  version: string;
  laboratory: FoundLaboratory;
  /** When its installation began: a server status older than this is the previous Windows'. */
  at: string;
}

const SERVER_POLL_MS = 10_000;

/** Configuration paths, as `lis.setup.fields.*` names them (a key cannot hold the dot). */
const FIELD_KEYS: Record<string, string> = {
  'deployment.profile': 'profile',
  'deployment.cloudUrl': 'cloudUrl',
  'deployment.host.url': 'hostUrl',
  'connector.serverUrl': 'serverUrl',
};

/**
 * What the setup screen's parts share while it is open: the shell's settings,
 * whether this PC has the laboratory server (and the media chosen), the
 * connector and the laboratory as they are now — both pushed by the shell —
 * and, on a server PC, the server's own state, read every ten seconds.
 *
 * Provided by the page, so it starts and stops with it.
 */
@Injectable()
export class SetupState {
  /** The route only matches with the settings window's bridge (`setupGuard`). */
  readonly bridge: SetupBridge = inject(SetupService).bridge as SetupBridge;
  private readonly transloco = inject(TranslocoService);

  readonly settings = signal<DesktopSettings | null>(null);
  readonly installInfo = signal<InstallInfo | null>(null);
  readonly status = signal<ConnectorStatus | null>(null);
  readonly connection = signal<LabConnection | null>(null);
  readonly server = signal<ServerStatus | null>(null);
  readonly unreachable = signal(false);
  /** Set by the install panel when the server is in: the page then shows the result and the recovery sheet alone. */
  readonly finished = signal<Finished | null>(null);
  /** Set by the install panel when a laboratory found on a drive was continued: the page then shows it and its licence alone. */
  readonly continued = signal<Continued | null>(null);
  /** Set by the install panel when a BRANCH SERVER is in (D40): the page then shows its sheet and its steps alone. */
  readonly branchFinished = signal<BranchFinished | null>(null);
  /** The branch server on this PC (D40) — with a shell that carries its calls, on a server PC; null otherwise. */
  readonly branch = signal<BranchOnPc | null>(null);

  readonly profile = computed(() => this.settings()?.profile ?? null);
  /** A fresh install: nothing chosen yet, so the screen asks first. */
  readonly firstRun = computed(() => this.settings() !== null && this.profile() === null);
  readonly isServer = computed(() => this.profile() === 'standalone' || this.profile() === 'host');

  constructor() {
    const stopStatus = this.bridge.onStatus((status) => this.status.set(status));
    const stopConnection = this.bridge.onConnection((connection) => this.connection.set(connection));
    const timer = setInterval(() => void this.pollServer(), SERVER_POLL_MS);
    inject(DestroyRef).onDestroy(() => {
      stopStatus();
      stopConnection();
      clearInterval(timer);
    });
    void this.load();
  }

  async load(): Promise<void> {
    try {
      const [settings, status, connection, installInfo] = await Promise.all([
        this.bridge.getSettings(),
        this.bridge.status(),
        this.bridge.connection(),
        this.bridge.serverInstallInfo(),
      ]);
      this.settings.set(settings);
      this.status.set(status);
      this.connection.set(connection);
      this.installInfo.set(installInfo);
      await this.pollServer();
    } catch {
      this.unreachable.set(true);
    }
  }

  async refreshInstallInfo(): Promise<void> {
    this.installInfo.set(await this.bridge.serverInstallInfo());
  }

  /** The server's state — only on a server PC. */
  async pollServer(): Promise<void> {
    try {
      this.server.set(this.isServer() ? await this.bridge.serverStatus() : null);
      this.branch.set(this.isServer() && canBranch(this.bridge) ? await this.bridge.branchStatus() : null);
    } catch {
      // The next poll tries again.
    }
  }

  adopt(settings: DesktopSettings | undefined): void {
    if (settings) this.settings.set(settings);
  }

  /** A refused part of the configuration, in words. */
  describe(problem: DesktopProblem): string {
    const field = FIELD_KEYS[problem.path];
    const name = field ? this.transloco.translate(`lis.setup.fields.${field}`) : problem.path;
    return `${name}: ${this.transloco.translate(`lis.setup.problems.${problem.code}`)}`;
  }
}
