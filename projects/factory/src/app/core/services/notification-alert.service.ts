import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { StorageService } from '@space/core-storage';
import { ToastService, ToastType } from '@space/ui';

import { NotificationRow } from '../models/erp.models';

/** Remembered per machine, because muting is a property of the PC, not the login. */
const MUTE_KEY = 'factory-notification-mute';

/**
 * How long a toast stays. An urgent one waits longer because it is the one
 * somebody may be walking back to the desk to read.
 */
const TOAST_MS = 6_000;
const URGENT_TOAST_MS = 12_000;

/**
 * The arrival announcement: a toast, and a chime.
 *
 * ## Why this is separate from the notification centre
 *
 * `NotificationCenterService` owns state and a socket, and is asserted against
 * in tests that must not open an `AudioContext` or an overlay. Announcing is a
 * different job with different collaborators, so it is a different service —
 * and a screen that wants to announce something without going through the
 * socket can call it directly.
 *
 * ## The chime is synthesised, not a file
 *
 * The ERP is installed on a factory server with no internet — section 30 — so
 * an asset is one more thing to copy through `angular.json`, cache, and get
 * wrong on a machine that loaded the page from a cold cache. Two oscillator
 * notes need no asset, no request, and no service-worker entry, and they are
 * about 40 lines.
 *
 * ## It can be silenced, and that is not optional
 *
 * A sound per event is how people mute the whole application and then miss the
 * one that mattered — the same reasoning that keeps the bell from raising
 * browser notifications. The toggle lives on the bell, the preference is per
 * machine, and URGENT is deliberately NOT exempt: a shift that has muted the
 * PC has decided, and overriding them would only teach them to turn the
 * speakers off instead, which no setting can undo.
 */
@Injectable({ providedIn: 'root' })
export class NotificationAlertService {
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly storage = inject(StorageService);
  private readonly document = inject(DOCUMENT);

  /** Whether the chime is silenced on this machine. The toast is always shown. */
  readonly muted = signal(this.storage.get<boolean>(MUTE_KEY, false) ?? false);

  private context: AudioContext | null = null;
  private unlocking = false;

  toggleMute(): void {
    const next = !this.muted();
    this.muted.set(next);
    this.storage.set(MUTE_KEY, next);

    // Toggling is itself a user gesture, so it is the one reliable moment to
    // get an AudioContext out of `suspended` — see `unlock()`.
    if (!next) this.prime();
  }

  /**
   * Announce one arrival.
   *
   * Both halves are driven by the row's own `style`, exactly as the bell's list
   * is, so a notification kind the backend invents later announces itself
   * correctly with no change here.
   */
  announce(row: NotificationRow): void {
    if (!row) return;

    const urgent = row.priority === 'urgent';

    this.toaster.show({
      type: this.toastType(row),
      icon: row.style?.icon || 'bell',
      header: row.titleKey ? this.translate(row.titleKey, row.params) : undefined,
      message: this.translate(row.key, row.params),
      duration: urgent ? URGENT_TOAST_MS : TOAST_MS,
    });

    if (!this.muted()) this.chime(urgent);
  }

  /**
   * A translation key with its parameters, resolved now.
   *
   * The row stores KEYS rather than sentences, so this is where they become the
   * reader's language. `translate` rather than `selectTranslate` because a
   * toast is a snapshot: it is written once and disappears, so there is nothing
   * for a language change to re-render.
   */
  private translate(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(key, params ?? {});
  }

  /**
   * The row's colour as a toast kind.
   *
   * `secondary` and `neutral` have no toast of their own and become `info`,
   * which is what they are: something worth knowing that is not a state change.
   */
  private toastType(row: NotificationRow): ToastType {
    switch (row.style?.color) {
      case 'success':
        return 'success';
      case 'error':
        return 'error';
      case 'warning':
        return 'warning';
      case 'primary':
        return 'primary';
      default:
        return 'info';
    }
  }

  // ── the chime ────────────────────────────────────────────────────────────

  /**
   * Two notes, or three insistent ones when it is urgent.
   *
   * Rising rather than falling: a rising pair reads as "something arrived" and
   * a falling one as "something went wrong", and most of what arrives here is
   * neither an error nor a success — it is work.
   */
  private chime(urgent: boolean): void {
    const ctx = this.audio();
    if (!ctx || ctx.state !== 'running') return;

    const notes = urgent ? [880, 880, 1174.66] : [659.25, 987.77];
    const gap = urgent ? 0.14 : 0.16;

    notes.forEach((frequency, index) => {
      this.note(ctx, frequency, ctx.currentTime + index * gap, urgent ? 0.09 : 0.06);
    });
  }

  /**
   * One note, with an envelope.
   *
   * The ramps are the whole difference between a chime and a click: an
   * oscillator started and stopped at full gain produces an audible edge at
   * both ends, which on a shop floor sounds like a fault rather than a bell.
   */
  private note(ctx: AudioContext, frequency: number, at: number, peak: number): void {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, at);

    gain.gain.setValueAtTime(0.000_1, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.000_1, at + 0.18);

    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.2);
  }

  /**
   * The audio context, created on first use.
   *
   * A browser refuses to start one before the page has been interacted with, so
   * a context created at startup sits `suspended` and every note is silently
   * dropped. `unlock()` arranges for the first click or keypress to resume it —
   * which on this app is the login button, long before any notification lands.
   */
  private audio(): AudioContext | null {
    if (this.context) return this.context;

    const Ctor =
      (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
    if (!Ctor) return null;

    try {
      this.context = new Ctor() as AudioContext;
    } catch {
      // No audio device, or a browser that refuses outright. The toast is still
      // shown and the bell is still right — sound is the enhancement here.
      return null;
    }

    if (this.context.state === 'suspended') this.unlock();
    return this.context;
  }

  /** Resume on the next user gesture, once. */
  private unlock(): void {
    if (this.unlocking) return;
    this.unlocking = true;

    const resume = () => {
      void this.context?.resume().catch(() => undefined);
      this.document.removeEventListener('pointerdown', resume);
      this.document.removeEventListener('keydown', resume);
      this.unlocking = false;
    };

    this.document.addEventListener('pointerdown', resume, { once: true });
    this.document.addEventListener('keydown', resume, { once: true });
  }

  /** Build and resume the context while a real user gesture is in progress. */
  private prime(): void {
    const ctx = this.audio();
    if (ctx?.state === 'suspended') void ctx.resume().catch(() => undefined);
  }
}
