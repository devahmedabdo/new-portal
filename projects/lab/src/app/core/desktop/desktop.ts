import { CanMatchFn } from '@angular/router';
import { Injectable, inject } from '@angular/core';

import type { BranchServerView, MainBranch } from '../copy/branch-server';

/**
 * The desktop app's bridge into this page — `window.spaceDesktop`, put there
 * by the shell's preload (`desktop/src/preload/lab-preload.js`, decision D21
 * in `desktop/docs/ARCHITECTURE.md`). It exists only in the desktop app's lab
 * window: in a browser there is none, and the *This PC* screens do not exist.
 *
 * The shell answers it only for this laboratory's own origin, in the window's
 * main frame. It never hands over a secret — not the connector's key, not a
 * temporary password, not a pairing code: those the shell shows in its own
 * dialog, and the call answers `shown: 'dialog'`. Whatever changes what this
 * PC opens or where results go, the shell asks about in its own dialog; what
 * needs administrator rights, Windows asks for. So a call can come back
 * `cancelled` because a person said no — that is an answer, not an error.
 *
 * The settings window has a bridge of its own, `window.desktop` (`SetupBridge`
 * below, D22): it is where the shell shows this app's bundled build for the
 * setup screen, and the only place installing the laboratory server is.
 */

/** What this PC is to the laboratory. `null`: a fresh install, not set up yet. */
export type DesktopProfile = 'online' | 'standalone' | 'host' | 'client';

/** A part of the configuration the shell refused, by path (`connector.serverUrl`) and code (`https-required`). */
export interface DesktopProblem {
  path: string;
  code: string;
}

/** The shell's settings as a page may see them: never the key, never the device token. */
export interface DesktopSettings {
  profile: DesktopProfile | null;
  cloudUrl: string;
  host: { url: string; paired: boolean; fingerprint?: string };
  /** The connector's server; '' = worked out from the laboratory's address. */
  serverUrl: string;
  hasKey: boolean;
  /** The saved key's last four characters. */
  keyHint: string;
  language: 'ar' | 'en';
  openAtLogin: boolean;
  startHidden: boolean;
  problems: DesktopProblem[];
  /** The settings file could not be read: restored from its backup, or started afresh. */
  recovery: 'backup' | 'reset' | null;
  /** The server the laboratory's address implies. */
  suggestedServer: string;
  /** The printer each kind of job goes to (D31); absent on a shell from before it. */
  printers?: DesktopPrinters;
}

export type ConnectorState = 'online' | 'offline' | 'unauthorized' | 'unpaid' | 'not-configured' | 'starting' | 'stopped';
export type LineState = 'unknown' | 'connected' | 'listening' | 'disconnected' | 'error';

/** One analyser on this PC's connector, live. */
export interface ConnectorLine {
  id: string;
  name: string;
  protocol: string;
  transport: 'serial' | 'tcp';
  /** `COM3 @ 9600` or `192.168.1.40:5000` — as the connector describes the line. */
  line: string;
  state: LineState;
  error: string;
  lastMessageAt: string | null;
}

/** The analyser connector in the shell's main process, as it is now. */
export interface ConnectorStatus {
  state: ConnectorState;
  error: string;
  connector: { name?: string } | null;
  serverUrl: string;
  lastSyncAt: string | null;
  /** Results kept on this PC until the server takes them. */
  queue: number;
  stats: { sent: number; dropped: number };
  instruments: ConnectorLine[];
  recent: { at: string; line: string; level: 'info' | 'warn' | 'error' }[];
}

/** The laboratory as this PC reaches it, worded by the shell in both languages. */
export interface LabConnection {
  state: string;
  label: { ar: string; en: string };
}

/** The laboratory server's own report on itself (its `status.json`), on the server PC. */
export interface ServerStatus {
  state: 'running' | 'degraded' | 'starting' | 'stopping' | 'damaged' | string;
  /** When the server wrote this: a status from before a reinstall is older than the installation. */
  at?: string;
  /** `damaged`: its program files no longer match their release, so it will not run them — which, and why. */
  damaged?: { reason: string; file: string | null; at: string } | null;
  api?: { restarts?: number };
  mongo?: { restarts?: number };
  /** The last backup; from server 1.1.11 the whole report (D34). */
  backup?: { last?: { at: string; ok: boolean; error?: string } | null } & Partial<BackupReport>;
  disk?: { freeBytes?: number; low?: boolean };
  /** The licence as the server reads it: `offline-host` is what lets other PCs pair. */
  license?: { state?: string; edition?: string; expiresAt?: string | null };
  /** `enabled: false` on a server for this PC only; on a LAN host, where the network reaches it and the PCs paired with it. */
  gateway?: { enabled?: boolean; addresses?: string[]; fingerprint?: string; devices?: { id: string; name: string; pairedAt: string }[] };
  /** Space Link (D38), from server 1.1.19 — absent on a server from before. */
  link?: SpaceLinkStatus;
}

/**
 * Space Link as the server reports it (`status.json` → `link`, D38): switched on or not, whether the
 * licence includes it, the address phones open, and the tunnel's state — `off` with why
 * (`switched-off`, `not-included`, `damaged`, `moved`, `no-lab-build`), or `connecting`, `connected`,
 * `refused` (the relay's reason: `not-included`, `expired`, `licence`, `clock`, `no-licence` …) and
 * `unreachable` (the network's: `ENOTFOUND`, `ECONNREFUSED`, `timed out` …).
 */
export interface SpaceLinkStatus {
  enabled: boolean;
  allowed: boolean;
  /** The yearly subscription's last instant, while it runs (servers since 1.1.23); null: no end of its own. */
  until?: string | null;
  address: string | null;
  state: 'off' | 'connecting' | 'connected' | 'refused' | 'unreachable' | 'stopped';
  reason: string | null;
  since: string | null;
  connectedAt: string | null;
  devices: { id: string; name: string; pairedAt: string; lastSeenAt: string | null }[];
  maxDevices: number;
}

/** Moving online, or moved: where to, and its API. */
export interface MovedSummary {
  stage: string;
  movedTo?: string;
  api?: string;
}

/** What an action that may be refused, cancelled or fail answers. */
export interface DesktopOutcome {
  ok: boolean;
  /** `cancelled` when a person said no — to the shell's dialog or to Windows. */
  reason?: string;
  message?: string;
}

export interface ConnectorTest {
  ok: boolean;
  status: number;
  connector?: string;
  instruments?: number;
  message?: string;
}

export interface AccountsOutcome extends DesktopOutcome {
  administrators?: { username: string; owner?: boolean; lastLoginAt?: string | null }[];
  username?: string;
  sessionsEnded?: number;
  /** The temporary password was shown by the shell, not handed to this page. */
  shown?: 'dialog';
}

/** A release of the desktop app, as the shell verified it against its own release keys (D27). */
export interface DesktopRelease {
  version: string;
  publishedAt: string;
  file: string;
  /** Bytes to download. */
  size: number;
  notes: { ar: string; en: string };
}

export type UpdateState = 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'error';

/** The shell's own update, as one state — pushed on every change (`onUpdate`). */
export interface UpdateStatus {
  state: UpdateState;
  /** The version this PC runs. */
  current: string;
  /** The newer release found, while there is one. */
  release: DesktopRelease | null;
  checkedAt: string | null;
  progress: { received: number; total: number } | null;
  /** Why the last look or download failed: `unreachable`, `bad-signature`, `mismatch`… */
  error: { during: 'check' | 'download'; reason: string; detail?: string } | null;
}

/**
 * The laboratory server on a server PC against the one the shell carries (D29):
 * the app's installer brings a server with it, and once the app has updated
 * itself that server is the newer one. `available` until it is installed;
 * `updating` while it is (the window then shows the update, not this page).
 */
export interface ServerUpdateStatus {
  state: 'none' | 'available' | 'updating';
  /** The version this PC's laboratory server runs; null on a PC without one. */
  installed: string | null;
  /** The version the shell carries, when its signature checks out. */
  bundled: string | null;
  /** The last attempt's failure: `rolled-back` (the previous version came back) or `failed`. */
  error: { reason: string; message?: string } | null;
  /** The update done while this copy of the app runs. */
  done: { from: string | null; to: string } | null;
  /**
   * The app carries a LIGHT server (only what changed since an earlier
   * release) that cannot update this one: `updater-too-old` (this server's
   * updater predates light updates) or `needs-full` (it lacks files the light
   * one leaves out). The full installer updates it. Absent from a shell from before.
   */
  needsFull?: 'updater-too-old' | 'needs-full' | null;
}

/**
 * The permanent link to the desktop app's installer — for a shell from before
 * updates, which cannot fetch one itself (admin API `GET /desktop/download/latest`).
 */
export const DESKTOP_DOWNLOAD_URL = 'https://portal.spacea.dev/api/desktop/download/latest';

/**
 * Where the platform's laboratories work online — what a PC set up to work
 * online opens unless someone types another address (a laboratory on its own
 * domain). Before, the field started empty with an example in it, and a first
 * run could not finish without someone knowing the address by heart.
 */
export const LAB_CLOUD_URL = 'https://lab.spacea.dev';

/** The bridge itself, version 1. */
export interface SpaceDesktop extends Partial<BranchBridge> {
  version: number;
  settings(): Promise<DesktopSettings>;
  saveConnector(input: { serverUrl: string; key: string }): Promise<DesktopSettings & { saveProblems: DesktopProblem[]; saved: 'saved' | 'refused' | 'cancelled' }>;
  savePreferences(input: { openAtLogin?: boolean; startHidden?: boolean }): Promise<DesktopSettings & { saveProblems: DesktopProblem[] }>;
  changeDeployment(input: { profile: 'online' | 'standalone' | 'host'; cloudUrl?: string }): Promise<DesktopOutcome & { problems?: DesktopProblem[]; settings?: DesktopSettings }>;
  status(): Promise<ConnectorStatus | null>;
  onStatus(listener: (status: ConnectorStatus) => void): () => void;
  test(serverUrl: string, key: string): Promise<ConnectorTest>;
  ports(): Promise<{ path: string; name: string }[]>;
  connection(): Promise<LabConnection | null>;
  onConnection(listener: (connection: LabConnection | null) => void): () => void;
  serverStatus(): Promise<ServerStatus | null>;
  serverMoved(): Promise<MovedSummary | null>;
  followMove(): Promise<DesktopOutcome & { settings?: DesktopSettings }>;
  removeServer(): Promise<DesktopOutcome & { dataKept?: string }>;
  serverAccounts(action: 'list' | 'reset' | 'add', username?: string): Promise<AccountsOutcome>;
  pair(url: string, code: string): Promise<DesktopOutcome & { settings?: DesktopSettings }>;
  hostAdmin(action: 'pair' | 'revoke', deviceId?: string): Promise<DesktopOutcome & { shown?: 'dialog' }>;
  /**
   * A server installed for one PC becomes the laboratory's network server (admin.js `lan`): the shell
   * asks, then Windows. `licence` under a one-PC licence; `update-server` on a server from before 1.1.3.
   * Added to version 1 — ask `canServeNetwork()` first.
   */
  serveNetwork?(): Promise<DesktopOutcome & { settings?: DesktopSettings; port?: number; addresses?: string[]; already?: boolean }>;
  openLogs(): Promise<unknown>;
  openSettings(): Promise<unknown>;
  // This app's own updates (D27) — added to version 1, so a shell from before
  // has none of them: ask `canUpdate()` first.
  updateStatus?(): Promise<UpdateStatus>;
  checkUpdate?(): Promise<UpdateStatus>;
  downloadUpdate?(): Promise<UpdateStatus>;
  /** Asks in the shell's own dialog, then closes the app for the installer; `cancelled` when the person said no. */
  installUpdate?(): Promise<DesktopOutcome>;
  onUpdate?(listener: (status: UpdateStatus) => void): () => void;
  // The laboratory server the shell carries (D29) — added the same way: ask `canUpdateServer()` first.
  serverUpdateStatus?(): Promise<ServerUpdateStatus>;
  /** Asks in the shell's own dialog, then Windows asks; the window shows the update and opens the laboratory after it. */
  updateServer?(): Promise<DesktopOutcome>;
  onServerUpdate?(listener: (status: ServerUpdateStatus) => void): () => void;
  // An analyser's network against this PC (D33) — absent on a shell from before.
  /** Read only: is the LIS IP one of this PC's addresses, and does the firewall let the analyser in. */
  analyserNetwork?(input: AnalyserNetworkInput): Promise<AnalyserNetworkCheck>;
  /** Adds what is missing: the shell lists it in its own dialog, then Windows asks. */
  setUpAnalyserNetwork?(input: AnalyserNetworkInput): Promise<AnalyserNetworkOutcome>;
  // Printing straight to a printer chosen on this PC (D31) — added the same way: ask `canPrint()` first.
  printers?(): Promise<DesktopPrinter[]>;
  /** `''` for a kind = the print dialog. Answers the settings as saved, like `savePreferences`. */
  savePrinters?(printers: DesktopPrinters): Promise<DesktopSettings & { saveProblems: DesktopProblem[] }>;
  /** Prints this window's job — laid out and showing for print — on its kind's printer, with no dialog. */
  print?(job: { kind: PrintKind; title?: string; page?: { size?: string; orientation?: string } }): Promise<DesktopPrintResult>;
  // The laboratory's backups on the server PC (D34) — added the same way: ask `canManageBackups()` first.
  backups?(): Promise<BackupsView>;
  /** Windows asks. Refused `folder-not-chosen` for a folder not picked with `chooseBackupFolder`. */
  saveBackups?(settings: BackupSettings): Promise<DesktopOutcome>;
  backUpNow?(): Promise<DesktopOutcome>;
  /** The shell's own folder dialog; `sameDisk` when it is on the data's own disk. */
  chooseBackupFolder?(): Promise<DesktopOutcome & { path?: string; sameDisk?: boolean }>;
  /** The person signs in to Google in their browser; `not-offered` while the platform has no Google client. */
  linkGoogleDrive?(): Promise<DesktopOutcome & { account?: string }>;
  unlinkGoogleDrive?(): Promise<DesktopOutcome>;
  restorableBackups?(): Promise<DesktopOutcome & { items?: RestorableBackup[]; driveListedAt?: string | null }>;
  chooseBackupFile?(): Promise<DesktopOutcome & { item?: RestorableBackup }>;
  /** The shell asks first, then Windows; afterwards the window opens the laboratory again. */
  restoreBackup?(input: { id: string; passphrase: string }): Promise<DesktopOutcome & { documents?: number | null }>;
  // Space Link on the server PC (D38) — added the same way: ask `canSpaceLink()` first. Its state is
  // `serverStatus().link`; `update-server` from a server before 1.1.19.
  /** On or off: the shell asks in its own dialog, then Windows. */
  switchSpaceLink?(on: boolean): Promise<DesktopOutcome & { enabled?: boolean }>;
  /** `pair`: a one-time code shown in the shell's own dialog (never returned); `revoke`: that device removed. Windows asks. */
  spaceLinkAdmin?(action: 'pair' | 'revoke', deviceId?: string): Promise<DesktopOutcome & { shown?: 'dialog'; address?: string | null }>;
  // The branch copy (D37) — added the same way: ask `canKeepCopy()` first.
  /** Whether this PC could hold, or holds, a copy; whether the window shows it; the copy's own `GET /copy`. */
  copyStatus?(): Promise<CopyStatusOnPc>;
  /** Installs the server as a copy of this laboratory: the shell asks in its own dialog, then Windows. */
  installCopy?(laboratory: { id: string; code: string; name: { ar: string; en: string } }): Promise<DesktopOutcome & { version?: string; fullDownload?: string }>;
  /** The installation's last lines. */
  copyInstallLog?(): Promise<string[]>;
  /** The copy's signed request, for `POST /branch-copies` — waited for while its server starts. */
  copyRequest?(): Promise<DesktopOutcome & { request?: unknown }>;
  /** A round with the cloud now. */
  syncCopy?(): Promise<unknown>;
  /** Back online: the copy sends what is left, then the window shows the cloud. `pending` / `unreachable` when not yet. */
  returnToCloud?(): Promise<DesktopOutcome & { pending?: number }>;
  /**
   * Step 3: this online PC paired with the PC of its branch holding the copy, with a code from that PC.
   * `laboratory` is this laboratory's code: a copy of another is refused (`other-laboratory`), as is a server that is no copy.
   */
  pairCopy?(url: string, code: string, laboratory: string): Promise<DesktopOutcome & { settings?: DesktopSettings }>;
  unpairCopy?(): Promise<DesktopOutcome>;
}

/** `copyStatus()`: the branch copy on this PC (D37). */
export interface CopyStatusOnPc {
  profile: 'online' | 'standalone' | 'host' | 'client' | null;
  /** An online laboratory's PC with no laboratory server of its own. */
  canInstall: boolean;
  installed: boolean;
  /** This PC runs a laboratory server of its own: it cannot also hold a copy. */
  otherServer: boolean;
  laboratory: { id: string; code: string; name: string } | null;
  /** An online PC paired with its branch's copy PC (step 3): that PC's address. */
  paired?: { url: string; fingerprint: string } | null;
  /** The window shows the copy now. */
  onCopy: boolean;
  copy: import('../copy/branch-copy').CopyView | null;
}

/** A shell that keeps a branch copy (D37). */
export type CopyDesktop = SpaceDesktop & Required<Pick<SpaceDesktop, 'copyStatus' | 'installCopy' | 'copyInstallLog' | 'copyRequest' | 'syncCopy' | 'returnToCloud'>>;

/** Whether this shell can pair this PC with its branch's copy PC (D37 step 3). */
export function canPairCopy(bridge: SpaceDesktop | null | undefined): bridge is CopyDesktop & Required<Pick<SpaceDesktop, 'pairCopy' | 'unpairCopy'>> {
  return canKeepCopy(bridge) && typeof bridge.pairCopy === 'function' && typeof bridge.unpairCopy === 'function';
}

/** Whether this shell can keep a branch copy; one from before has no *Working without internet* on This PC. */
export function canKeepCopy(bridge: SpaceDesktop | null | undefined): bridge is CopyDesktop {
  return !!bridge && typeof bridge.copyStatus === 'function' && typeof bridge.installCopy === 'function' && typeof bridge.returnToCloud === 'function';
}

/** A shell that switches Space Link and links devices (D38). */
export type SpaceLinkDesktop = SpaceDesktop & Required<Pick<SpaceDesktop, 'switchSpaceLink' | 'spaceLinkAdmin'>>;

/** Whether this shell can manage Space Link; one from before has no Space Link tab. */
export function canSpaceLink(bridge: SpaceDesktop | null | undefined): bridge is SpaceLinkDesktop {
  return !!bridge && typeof bridge.switchSpaceLink === 'function' && typeof bridge.spaceLinkAdmin === 'function';
}

/** How often the laboratory server backs itself up (D34): `server/backup-schedule.js` knows the same list. */
export const BACKUP_EVERY = ['6h', '12h', 'daily', 'weekly'] as const;
export type BackupEvery = (typeof BACKUP_EVERY)[number];

/** One other place the backups go: a folder (a stick, a disk) or the laboratory's Google Drive. */
export type BackupDestination = { id: string; kind: 'folder'; path: string; keep: number } | { id: 'gdrive'; kind: 'gdrive'; keep: number; account?: string };

/** How a destination's last round went (the server's status.json). */
export interface BackupDestinationRound {
  checkedAt: string;
  ok: boolean;
  /** `not-connected` (the stick is out), `not-linked`, `relink`, `full`, `unreachable`, `failed`. */
  reason?: string;
  error?: string;
  /** The newest backup it holds, and when it got it. */
  file: string | null;
  copiedAt: string | null;
  where?: string;
  count?: number;
}

/** The server's own report on its backups (`status.json` → `backup`, D34). */
export interface BackupReport {
  enabled: boolean;
  every: BackupEvery;
  /** HH:MM, the PC's time. */
  time: string;
  /** 0 = Sunday … 6 = Saturday; `weekly` only. */
  weekday: number;
  keep: number;
  last: { at: string; ok: boolean; error?: string } | null;
  next: string | null;
  running: boolean;
  /** "Back up now" asked for and not taken yet (within a minute). */
  requested: boolean;
  destinations: (BackupDestination & { path?: string; account?: string; last: BackupDestinationRound | null })[];
  /** What the laboratory's Drive holds, as the server last listed it. */
  drive: { account: string; listedAt: string; backups: { id: string; name: string; size: number; at: string }[] } | null;
}

/** This PC's backups as the shell sees them: `update-server` (older than 1.1.11), `not-server`, `no-server`. */
export interface BackupsView extends DesktopOutcome {
  version: string | null;
  backup: BackupReport | null;
}

/** What the page saves; the server checks it again. */
export interface BackupSettings {
  enabled: boolean;
  every: BackupEvery;
  time: string;
  weekday: number;
  keep: number;
  destinations: BackupDestination[];
  /** Also take one now. */
  now?: boolean;
}

/** A backup the shell offers to bring back, named by an id it gave out. */
export interface RestorableBackup {
  id: string;
  /** On this PC, in a folder destination, on the Drive, or a file chosen by hand. */
  source: 'local' | 'folder' | 'gdrive' | 'file';
  /** The folder, the Google account, or '' for this PC's nightly ones (`before-update`… otherwise). */
  where: string;
  name: string;
  size: number;
  at: string;
}

/** A shell that manages the server's backups (D34): one with all its calls. */
export type BackupDesktop = SpaceDesktop &
  Required<Pick<SpaceDesktop, 'backups' | 'saveBackups' | 'backUpNow' | 'chooseBackupFolder' | 'linkGoogleDrive' | 'unlinkGoogleDrive' | 'restorableBackups' | 'chooseBackupFile' | 'restoreBackup'>>;

/** Whether this shell manages backups (D34); one from before has no Backups tab. */
export function canManageBackups(bridge: SpaceDesktop | null | undefined): bridge is BackupDesktop {
  return (
    !!bridge &&
    (['backups', 'saveBackups', 'backUpNow', 'chooseBackupFolder', 'linkGoogleDrive', 'unlinkGoogleDrive', 'restorableBackups', 'chooseBackupFile', 'restoreBackup'] as const).every(
      (name) => typeof bridge[name] === 'function',
    )
  );
}

/**
 * The kinds of job a printer is chosen for on a PC. The shell knows the same list (`printing.js`);
 * a shell from before a kind answers `unknown-kind` for it, and that job opens the dialog.
 */
export const PRINT_KINDS = ['report', 'labels', 'invoice'] as const;
export type PrintKind = (typeof PRINT_KINDS)[number];

/** The printer each kind of job goes to on this PC; `''` = the print dialog. */
export type DesktopPrinters = Record<PrintKind, string>;

/** A printer installed on this PC: `name` is what the spooler knows (and what is saved), `displayName` what people know. */
export interface DesktopPrinter {
  name: string;
  displayName: string;
  description: string;
}

/**
 * What became of a job sent with no dialog. Not printed, the page opens the
 * dialog instead: `ask` (no printer chosen for the kind), `missing` (the one
 * chosen is not installed any more), `failed` (the printer refused it).
 */
export interface DesktopPrintResult {
  printed: boolean;
  printer?: string;
  reason?: 'ask' | 'missing' | 'failed' | 'unknown-kind' | 'not-lab';
  error?: string;
}

/** An analyser's network as the page sends it to be checked against this PC (D33). */
export interface AnalyserNetworkInput {
  role: 'server' | 'client';
  port: number;
  deviceIp: string;
  mask?: string;
  gateway?: string;
  lisIp: string;
  /** The adapter the person picked for the LIS IP. */
  adapter?: string;
  /** The analyser's name, for the shell's own dialog. */
  name?: string;
}

/** One network adapter of this PC, as the shell read it. */
export interface PcAdapter {
  alias: string;
  description: string;
  /** `Up`, `Disconnected`, … — as Windows says it. */
  status: string;
  dhcp: boolean;
  /** `Public`, `Private`, `DomainAuthenticated`, or '' with no network. */
  category: string;
  /** `192.168.8.60/24`. */
  addresses: string[];
  /** Where the shell would put the LIS IP: the adapter already on the analyser's network, or the only wired one that is up. */
  suggested: boolean;
}

/** This PC against an analyser: its address there, and the firewall on that network's type. */
export interface AnalyserNetworkCheck {
  ok: boolean;
  reason?: string;
  problems?: Record<string, string>;
  message?: string;
  address?: { ok: boolean; adapter: string | null; otherOnNetwork: { adapter: string; ip: string } | null };
  firewall?: {
    ok: boolean;
    how: 'rule' | 'off' | 'not-needed' | 'unknown' | 'missing' | 'blocked';
    network: 'public' | 'private' | 'domain';
    /** The allow rule that lets the analyser in, whatever its name. */
    rule: string | null;
    /** This app's own block rules (Windows' prompt makes them) — the button switches them off. */
    blockedByApp: string[];
    /** Another program's — named, never touched. */
    blockedByOther: string[];
  };
  adapters?: PcAdapter[];
  ruleName?: string;
}

/** What setting this PC up did: each part `added` (or a count switched off), `failed`, or not asked. */
export interface AnalyserNetworkOutcome extends DesktopOutcome {
  unblock?: number | 'failed' | null;
  firewall?: 'added' | 'failed' | null;
  address?: 'added' | 'failed' | null;
  rules?: string[];
  problems?: Record<string, string>;
  check?: AnalyserNetworkCheck | null;
}

/** A shell that checks an analyser's network against this PC and sets it up (D33). */
export type NetworkDesktop = SpaceDesktop & Required<Pick<SpaceDesktop, 'analyserNetwork' | 'setUpAnalyserNetwork'>>;

/** Whether this shell can check and set up an analyser's network; one from before shows what to set, and no button. */
export function canSetUpNetwork(bridge: SpaceDesktop | null | undefined): bridge is NetworkDesktop {
  return !!bridge && typeof bridge.analyserNetwork === 'function' && typeof bridge.setUpAnalyserNetwork === 'function';
}

/** A shell that prints straight to a chosen printer: one with all three calls. */
export type PrintingDesktop = SpaceDesktop & Required<Pick<SpaceDesktop, 'printers' | 'savePrinters' | 'print'>>;

/** Whether this shell can print with no dialog (D31); one from before prints through the dialog, as a browser does. */
export function canPrint(bridge: SpaceDesktop | null | undefined): bridge is PrintingDesktop {
  return !!bridge && typeof bridge.printers === 'function' && typeof bridge.savePrinters === 'function' && typeof bridge.print === 'function';
}

/** Whether this shell can make its server the network's (1.0.5 on); one from before cannot, and is updated first. */
export function canServeNetwork(bridge: SpaceDesktop | null | undefined): bridge is SpaceDesktop & Required<Pick<SpaceDesktop, 'serveNetwork'>> {
  return !!bridge && typeof bridge.serveNetwork === 'function';
}

/** A shell that updates this PC's laboratory server from the one it carries: one with all three calls. */
export type ServerUpdatingDesktop = SpaceDesktop & Required<Pick<SpaceDesktop, 'serverUpdateStatus' | 'updateServer' | 'onServerUpdate'>>;

/** Whether this shell can update the laboratory server it carries (D29); one from before updates it by hand (`update.js apply`). */
export function canUpdateServer(bridge: SpaceDesktop | null | undefined): bridge is ServerUpdatingDesktop {
  return !!bridge && typeof bridge.serverUpdateStatus === 'function' && typeof bridge.updateServer === 'function' && typeof bridge.onServerUpdate === 'function';
}

/** A shell that updates itself: one with all five calls. */
export type UpdatingDesktop = SpaceDesktop & Required<Pick<SpaceDesktop, 'updateStatus' | 'checkUpdate' | 'downloadUpdate' | 'installUpdate' | 'onUpdate'>>;

/** Whether this shell can update itself (1.0.1 on); a shell from before is updated by hand, once. */
export function canUpdate(bridge: SpaceDesktop | null | undefined): bridge is UpdatingDesktop {
  return (
    !!bridge &&
    typeof bridge.updateStatus === 'function' &&
    typeof bridge.checkUpdate === 'function' &&
    typeof bridge.downloadUpdate === 'function' &&
    typeof bridge.installUpdate === 'function' &&
    typeof bridge.onUpdate === 'function'
  );
}

/**
 * A laboratory whose data folder is already on a drive of this PC (D39) — as its server last saw
 * it: Windows reinstalled over a PC whose data sat on D:, or the server removed and installed again.
 */
export interface FoundLaboratory {
  folder: string;
  id: string | null;
  code: string | null;
  /** When its server last checked itself: the last day it ran. */
  lastSeen: string | null;
}

/** A drive the laboratory's data may go on (D39), and the folder it would be on it. */
export interface DataPlace {
  /** `D:` */
  letter: string;
  label: string;
  freeBytes: number | null;
  sizeBytes: number | null;
  /** Windows' own drive: its data would go with a Windows reinstalled over a format. */
  system: boolean;
  folder: string;
  found: FoundLaboratory | null;
}

/** What `serverInstallInfo` says: the server here or not, the media chosen, the MongoDB servers found. */
export interface InstallInfo {
  installed: boolean;
  /** Where the data would go (D39): this PC's usable drives and the one picked — null once installed; absent from a shell before. */
  data?: { places: DataPlace[]; suggested: string | null } | null;
  /**
   * `bundled`: the server the installer carries — nothing to choose. `light`: it is an UPDATE
   * installer's (only the files that changed): it cannot install a laboratory — `fullDownload` can.
   */
  media: { version: string; folder: string; winsw: boolean; mongodb: string | null; bundled?: boolean; light?: boolean; fullDownload?: string } | null;
  mongods: { binary: string; version: string }[];
}

/**
 * Which laboratory a key is for. An activation key (`SLK-…`) is answered by
 * the platform, online — with the licence's edition and end date; a setup key
 * names its laboratory itself (`offline`).
 */
export type Identified =
  | {
      ok: true;
      laboratory: { id: string; code: string; name: { ar?: string; en?: string } };
      setupKey: string;
      /** `offline-branch`: a BRANCH SERVER of an offline laboratory (D40) — no owner of its own. */
      edition?: 'offline-standalone' | 'offline-host' | 'offline-branch';
      expires?: string | null;
      offline?: true;
    }
  | { ok: false; reason: 'unknown' | 'revoked' | 'used' | 'moved' | 'unreachable' | 'invalid' | string; message?: string };

/** How online activation went, after the server was installed with an activation key. */
export type ActivationOutcome = { ok: true } | { ok: false; step: 'server' | 'sign-in' | 'request' | 'activate' | 'install'; reason: string; message?: string };

/** Choosing the installation media: its server's version, signed or not — or why it was refused. */
export type MediaChoice =
  | { ok: true; version: string; signed: boolean; winsw: boolean; mongodb: string | null }
  | { ok: false; reason: string; detail?: string };

/**
 * What installing the server is given: the key and the owner's account. The
 * password reaches the elevated installer in a file only this user can read.
 * `lan` is the fallback when the key does not say its edition (a setup key).
 */
export interface InstallInput {
  setupKey: string;
  username: string;
  ownerPassword: string;
  ownerPasswordAgain: string;
  mongod: string;
  lan: boolean;
  /** The drive the data goes on (D39), `D:` — the folder on it is the shell's to decide. */
  drive?: string;
}

/** What continuing with a laboratory found on a drive answers (D39): no recovery sheet — the first one still holds. */
export type ContinueResult =
  | { ok: true; version: string; settings: DesktopSettings; laboratory: FoundLaboratory; at: string }
  | { ok: false; reason: string; message?: string; problems?: Record<string, string> };

/**
 * What the installation made itself (D24) and shows ONCE, to print or save
 * away from this PC: the backup administrator — another way in when the
 * owner's password is lost — and the recovery passphrase that opens the
 * backups. The shell keeps neither.
 */
export interface RecoverySheet {
  laboratory: { id: string; code: string; name: { ar: string; en: string } };
  /** The owner's username — the account the laboratory is signed in with. */
  username: string;
  backupUsername: string;
  backupPassword: string;
  passphrase: string;
}

/**
 * What a BRANCH SERVER's installation made itself (D40) and shows ONCE: the
 * recovery passphrase that opens its own backups. No owner and no backup
 * administrator — its users are the main server's.
 */
export interface BranchRecovery {
  laboratory: { id: string; code: string; name: { ar: string; en: string } };
  passphrase: string;
}

/** A branch server licensed from its own PC (D40): its state after — or which step failed, and why. */
export type BranchActivation =
  | { ok: true; branch: BranchServerView }
  | { ok: false; step: 'server' | 'request' | 'activate' | 'install'; reason: string; message?: string };

/** What a branch server's calls answer through the shell: its own answer, or its refusal BY NAME (`errors.branch`). */
export type BranchAnswer<T> = { ok: true; status: number; body: T } | { ok: false; status: number; reason: string; message?: string };

/** `branchStatus()`: the branch server on this PC (D40) — none, or which laboratory and how it syncs. */
export interface BranchOnPc {
  installed: boolean;
  laboratory: { id: string; code: string; name: string } | null;
  /** Its `GET /branch`; null while it does not answer. */
  view: BranchServerView | null;
}

/**
 * The shell's calls for a BRANCH SERVER on this PC (D40), in the settings
 * window and the lab window alike: how it syncs, its licence from the branch's
 * activation key, linked with the main's Space Link (a code from the main's
 * This PC), registered there with an account of the MAIN — used once, never
 * kept — and a round now.
 */
export interface BranchBridge {
  branchStatus(): Promise<BranchOnPc>;
  activateBranch(key: string): Promise<BranchActivation>;
  linkBranch(code: string): Promise<BranchAnswer<BranchServerView>>;
  mainBranches(account: { username: string; password: string }): Promise<BranchAnswer<MainBranch[]>>;
  registerBranch(input: { username: string; password: string; branch: string }): Promise<BranchAnswer<unknown>>;
  syncBranch(): Promise<BranchAnswer<BranchServerView>>;
}

/** Whether this shell carries the branch server's calls; one from before has no branch steps. */
export function canBranch(bridge: Partial<BranchBridge> | null | undefined): bridge is BranchBridge {
  return (
    !!bridge &&
    typeof bridge.branchStatus === 'function' &&
    typeof bridge.activateBranch === 'function' &&
    typeof bridge.linkBranch === 'function' &&
    typeof bridge.mainBranches === 'function' &&
    typeof bridge.registerBranch === 'function' &&
    typeof bridge.syncBranch === 'function'
  );
}

/**
 * The SETTINGS window's bridge — `window.desktop`, from the shell's
 * `settings-preload.js` — which exists only in that window, where the shell
 * shows this app's own bundled build at `space-lab://app/setup` (D22). It is
 * the only place installing the laboratory server is offered: the first run,
 * and whatever has to work before there is a laboratory page to open.
 */
export interface SetupBridge extends Partial<BranchBridge> {
  getSettings(): Promise<DesktopSettings>;
  /** What this PC is and the language; what it is not sent, it keeps. */
  saveSettings(input: { profile?: DesktopProfile | null; cloudUrl?: string; language?: 'ar' | 'en' }): Promise<
    DesktopSettings & { saveProblems: DesktopProblem[]; deployment: 'unchanged' | 'changed' | 'cancelled' }
  >;
  status(): Promise<ConnectorStatus | null>;
  onStatus(listener: (status: ConnectorStatus) => void): () => void;
  serverStatus(): Promise<ServerStatus | null>;
  serverInstallInfo(): Promise<InstallInfo>;
  chooseMedia(): Promise<MediaChoice>;
  /** With an activation key in `setupKey`, the laboratory is learnt online first and licensed online after (`activation`). */
  installServer(input: InstallInput): Promise<
    | { ok: true; version: string; settings: DesktopSettings; activation?: ActivationOutcome; recovery: RecoverySheet; branch?: undefined }
    /** A branch server's key (D40): no owner — the passphrase alone, and its licence taken from this PC. */
    | { ok: true; version: string; settings: DesktopSettings; branch: true; activation: BranchActivation; recovery: BranchRecovery }
    | { ok: false; reason: string; keyReason?: string; message?: string; problems?: Record<string, string> }
  >;
  /** The laboratory whose data is on that drive already (D39): the program installed over it. Absent from a shell before. */
  continueServer?(input: { drive: string; mongod?: string }): Promise<ContinueResult>;
  /** Online activation again, when it did not finish at installation — or on a reinstalled Windows (D39). */
  activate(input: { key: string; code: string; username: string; password: string }): Promise<ActivationOutcome>;
  identify(key: string): Promise<Identified>;
  /** The installer's last lines, while it runs. */
  installLog(): Promise<string[]>;
  connection(): Promise<LabConnection | null>;
  onConnection(listener: (connection: LabConnection | null) => void): () => void;
  pair(url: string, code: string): Promise<DesktopOutcome & { settings?: DesktopSettings }>;
  openLogs(): Promise<unknown>;
  openLab(): Promise<unknown>;
}

declare global {
  interface Window {
    spaceDesktop?: SpaceDesktop;
    desktop?: SetupBridge;
  }
}

/** The settings window's bridge, when this page is that window. */
export function setupBridge(target: { desktop?: SetupBridge } | undefined = typeof window === 'undefined' ? undefined : window): SetupBridge | null {
  const bridge = target?.desktop;
  return bridge && typeof bridge.installServer === 'function' && typeof bridge.getSettings === 'function' ? bridge : null;
}

/** Whether this page is the shell's settings window, and its bridge. */
@Injectable({ providedIn: 'root' })
export class SetupService {
  /** Null everywhere but the settings window. */
  readonly bridge: SetupBridge | null = setupBridge();
  readonly present = this.bridge !== null;
}

/** The setup screen exists in the settings window only. */
export const setupGuard: CanMatchFn = () => inject(SetupService).present;

/** The bridge this page was given, when it speaks the version this app knows. */
export function desktopBridge(target: { spaceDesktop?: SpaceDesktop } | undefined = typeof window === 'undefined' ? undefined : window): SpaceDesktop | null {
  const bridge = target?.spaceDesktop;
  return bridge && bridge.version === 1 ? bridge : null;
}

/** Whether this page is the desktop app's lab window, and its bridge to this PC. */
@Injectable({ providedIn: 'root' })
export class DesktopService {
  /** Null in a browser. */
  readonly bridge: SpaceDesktop | null = desktopBridge();
  readonly present = this.bridge !== null;
}

/** The *This PC* screens exist in the desktop app only: in a browser the route does not match. */
export const desktopGuard: CanMatchFn = () => inject(DesktopService).present;
