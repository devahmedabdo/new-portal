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
  state: 'running' | 'degraded' | 'starting' | 'stopping' | string;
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
}

declare global {
  interface Window {
    spaceDesktop?: SpaceDesktop;
  }
}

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
