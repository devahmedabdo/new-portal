import { Injectable, computed, signal } from '@angular/core';

/**
 * Whether this page and the server it talks to are the same version.
 *
 * An installed laboratory server ships its screens and its API in one bundle:
 * the screens carry `space-lab-version.json` beside `index.html`, and the API
 * stamps the same version on every answer (`x-space-version`). They can only
 * differ when a page was left open while the server was updated — then the
 * page is told, and a reload brings the matching screens.
 *
 * In the cloud neither side carries a version, and nothing is ever reported.
 */
@Injectable({ providedIn: 'root' })
export class BuildVersionService {
  /** This page's build, or null when it carries none. */
  readonly page = signal<string | null>(null);
  /** The server's, from the last answer that named one. */
  readonly server = signal<string | null>(null);
  readonly mismatch = computed(() => {
    const page = this.page();
    const server = this.server();
    return page !== null && server !== null && page !== server;
  });

  private loaded: Promise<void> | null = null;

  /** Reads the page's own version; never fails the start of the app. */
  load(fetcher: typeof fetch = fetch): Promise<void> {
    this.loaded = this.read(fetcher);
    return this.loaded;
  }

  /** Once the page's version is known (read now if nobody has asked yet) — what the translations wait for. */
  ready(): Promise<void> {
    return this.loaded ?? this.load();
  }

  private async read(fetcher: typeof fetch): Promise<void> {
    try {
      const response = await fetcher('space-lab-version.json', { cache: 'no-store' });
      if (!response.ok) return;
      const body = (await response.json()) as { version?: unknown };
      if (typeof body.version === 'string' && body.version) this.page.set(body.version);
    } catch {
      // No file (the cloud, a developer's build): nothing to compare.
    }
  }

  fromHeaders(headers: { get(name: string): string | null }): void {
    const version = headers.get('x-space-version');
    if (version) this.server.set(version);
  }

  reload(): void {
    location.reload();
  }
}
