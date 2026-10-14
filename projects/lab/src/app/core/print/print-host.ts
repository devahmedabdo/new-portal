import { DOCUMENT } from '@angular/common';
import { EnvironmentProviders, Injectable, inject, provideAppInitializer } from '@angular/core';

/** The class flag (on <body>) that the @media print CSS keys off of. */
export const PRINTING_CLASS = 'printing';

/** The id of the single container the print layout renders into. */
export const PRINT_ROOT_ID = 'print-root';

/**
 * Owns the one off-screen `#print-root` container that every print job
 * renders into. Bootstrapped once (lazily on first use, or eagerly via
 * `providePrintHost()`); it appends a single `<div id="print-root">` to
 * `<body>` and toggles `body.printing` around `window.print()`.
 *
 * The container lives in the SAME document as the app, so the print layout
 * inherits the app's fonts, design tokens and `<html dir>` — no iframe, no
 * DI/font pitfalls. It is visually hidden in screen media and only revealed
 * (with the rest of the app chrome hidden) by the `@media print` rules in
 * the global stylesheet.
 */
@Injectable({ providedIn: 'root' })
export class PrintHost {
  private readonly document = inject(DOCUMENT);

  /** The mount point — created on demand, reused for every job. */
  private rootEl: HTMLElement | null = null;

  /** Resolve (creating once) the `#print-root` container. */
  root(): HTMLElement {
    if (this.rootEl?.isConnected) return this.rootEl;

    const existing = this.document.getElementById(PRINT_ROOT_ID);
    if (existing) {
      this.rootEl = existing as HTMLElement;
      return this.rootEl;
    }

    const el = this.document.createElement('div');
    el.id = PRINT_ROOT_ID;
    // The dir is mirrored so the print layout reads in the active direction
    // even though it lives outside the app's routed tree.
    el.setAttribute('dir', this.document.documentElement.dir || 'ltr');
    this.document.body.appendChild(el);
    this.rootEl = el;
    return el;
  }

  /** Empty the container — called before each job and on cleanup. */
  clear(): void {
    const el = this.rootEl;
    if (!el) return;
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  /** Toggle the body flag that flips the app into print-only rendering. */
  setPrinting(on: boolean): void {
    this.document.body.classList.toggle(PRINTING_CLASS, on);
    // Keep the direction in sync in case the language changed since mount.
    if (on && this.rootEl) {
      this.rootEl.setAttribute('dir', this.document.documentElement.dir || 'ltr');
    }
  }
}

/**
 * Optional: mount the print host eagerly at app start (otherwise it mounts
 * lazily on the first print call). Add to `app.config.ts` providers only if
 * you want the `#print-root` node present from boot:
 *
 *   providers: [ providePrintHost() ]
 */
export function providePrintHost(): EnvironmentProviders {
  return provideAppInitializer(() => {
    inject(PrintHost).root();
  });
}
