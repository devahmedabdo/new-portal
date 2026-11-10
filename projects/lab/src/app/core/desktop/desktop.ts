import { CanMatchFn } from '@angular/router';
import { Injectable, inject } from '@angular/core';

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
  /** `damaged`: its program files no longer match their release, so it will not run them — which, and why. */
  damaged?: { reason: string; file: string | null; at: string } | null;
  api?: { restarts?: number };
  mongo?: { restarts?: number };
  backup?: { last?: { at: string; ok: boolean; error?: string } | null };
  disk?: { freeBytes?: number; low?: boolean };
  /** On a LAN host: where the network reaches it, and the PCs paired with it. */
  gateway?: { addresses?: string[]; fingerprint?: string; devices?: { id: string; name: string; pairedAt: string }[] };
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
 * The permanent link to the desktop app's installer — for a shell from before
 * updates, which cannot fetch one itself (admin API `GET /desktop/download/latest`).
 */
export const DESKTOP_DOWNLOAD_URL = 'https://portal.spacea.dev/api/desktop/download/latest';

/** The bridge itself, version 1. */
export interface SpaceDesktop {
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

/** What `serverInstallInfo` says: the server here or not, the media chosen, the MongoDB servers found. */
export interface InstallInfo {
  installed: boolean;
  /** `bundled`: the server the installer carries — nothing to choose. */
  media: { version: string; folder: string; winsw: boolean; mongodb: string | null; bundled?: boolean } | null;
  mongods: { binary: string; version: string }[];
}

/**
 * Which laboratory a key is for. An activation key (`SLK-…`) is answered by
 * the platform, online — with the licence's edition and end date; a setup key
 * names its laboratory itself (`offline`).
 */
export type Identified =
  | { ok: true; laboratory: { id: string; code: string; name: { ar?: string; en?: string } }; setupKey: string; edition?: 'offline-standalone' | 'offline-host'; expires?: string | null; offline?: true }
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
}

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
 * The SETTINGS window's bridge — `window.desktop`, from the shell's
 * `settings-preload.js` — which exists only in that window, where the shell
 * shows this app's own bundled build at `space-lab://app/setup` (D22). It is
 * the only place installing the laboratory server is offered: the first run,
 * and whatever has to work before there is a laboratory page to open.
 */
export interface SetupBridge {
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
    | { ok: true; version: string; settings: DesktopSettings; activation?: ActivationOutcome; recovery: RecoverySheet }
    | { ok: false; reason: string; keyReason?: string; message?: string; problems?: Record<string, string> }
  >;
  /** Online activation again, when it did not finish at installation. */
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
