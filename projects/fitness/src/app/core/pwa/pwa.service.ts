/**
 * The three things an installable offline app owes its user.
 *
 * 1. A way to install it. Chrome hands the app the install prompt and then
 *    stays quiet about it; if nothing captures the event, the only route is a
 *    browser menu most people never open.
 * 2. An honest signal about connectivity. Everything here works offline, so
 *    losing signal is worth a reassuring line rather than a failure.
 * 3. A prompt when a new build is waiting, because a service worker keeps
 *    serving the old one until every tab is closed — and an installed app is never
 *    closed.
 */
import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';

/** The non-standard event Chromium fires when the app is installable. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

@Injectable({ providedIn: 'root' })
export class PwaService {
  private readonly document = inject(DOCUMENT);
  private readonly updates = inject(SwUpdate);
  private readonly destroyRef = inject(DestroyRef);

  private deferredPrompt: InstallPromptEvent | null = null;

  /** An install prompt is being held and can be shown on demand. */
  readonly installable = signal(false);
  /** A newer build has finished downloading and is waiting to take over. */
  readonly updateReady = signal(false);
  readonly online = signal(this.window?.navigator.onLine ?? true);

  /**
   * Whether this page is being served BY the service worker.
   *
   * That is the only honest answer to "will this still work if I lose signal":
   * the worker claims its clients once it has finished caching, so a controlled
   * page is a page whose shell, icons, fonts and translations are all on disk.
   * Until then the app is an ordinary website that happens to have a manifest —
   * which is what a 504 on the first offline reload actually means.
   */
  readonly offlineReady = signal(false);

  /** False in development and wherever the browser has no worker support. */
  readonly offlineSupported = signal(false);

  private get window(): (Window & typeof globalThis) | null {
    return this.document.defaultView;
  }

  constructor() {
    const win = this.window;
    if (!win) return;

    win.addEventListener('beforeinstallprompt', (event) => {
      // Holding the event is what makes the in-app button possible: once
      // prevented, the browser will not offer its own bar again.
      event.preventDefault();
      this.deferredPrompt = event as InstallPromptEvent;
      this.installable.set(true);
    });

    win.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.installable.set(false);
    });

    win.addEventListener('online', () => this.online.set(true));
    win.addEventListener('offline', () => this.online.set(false));

    const container = win.navigator.serviceWorker;
    this.offlineSupported.set(this.updates.isEnabled && !!container);
    if (container) {
      this.offlineReady.set(!!container.controller);
      // Fires the moment a freshly installed worker takes this page over —
      // the transition from "downloading" to "safe to lose the network".
      container.addEventListener('controllerchange', () =>
        this.offlineReady.set(!!container.controller),
      );
    }

    if (this.updates.isEnabled) {
      this.updates.versionUpdates
        .pipe(
          filter((event) => event.type === 'VERSION_READY'),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe(() => this.updateReady.set(true));
    }
  }

  /** Show the held prompt. Resolves true if the user accepted. */
  async install(): Promise<boolean> {
    const prompt = this.deferredPrompt;
    if (!prompt) return false;

    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    // The event is single-use whichever way it went.
    this.deferredPrompt = null;
    this.installable.set(false);
    return outcome === 'accepted';
  }

  /**
   * Swap in the waiting build.
   *
   * The reload is deliberate and full: lazy chunks of the previous build stop
   * being served the moment the new worker activates, so a route the user has
   * not visited yet would fail to load in a session that kept running.
   */
  async applyUpdate(): Promise<void> {
    if (this.updates.isEnabled) await this.updates.activateUpdate();
    this.window?.location.reload();
  }

  /** True when running from the home screen rather than a browser tab. */
  isStandalone(): boolean {
    const win = this.window;
    if (!win) return false;
    return (
      win.matchMedia('(display-mode: standalone)').matches ||
      // iOS Safari's own flag — it implements none of the install APIs.
      (win.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  }
}
