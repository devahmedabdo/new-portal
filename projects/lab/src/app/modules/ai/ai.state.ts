import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { forkJoin } from 'rxjs';

import { PERM } from '../../core/permissions/perm-keys';
import { AI_REASONS, AiApi, AiConnection, AiProviderInfo, AiSettings } from './data-access/ai.api';

/**
 * What the AI page's tabs share while it is open: the providers, the
 * laboratory's connections, its preferences, and what the person may do.
 * Provided by the page, so it starts and stops with it.
 */
@Injectable()
export class AiState {
  readonly api = inject(AiApi);
  private readonly transloco = inject(TranslocoService);
  private readonly permissions = inject(PermissionsService);

  readonly canUpdate = this.permissions.has(PERM.aiUpdate);
  readonly canTest = this.permissions.has(PERM.aiTest);
  readonly canAsk = this.permissions.has(PERM.aiCreate);

  readonly providers = signal<AiProviderInfo[]>([]);
  readonly connections = signal<AiConnection[]>([]);
  readonly settings = signal<AiSettings | null>(null);
  readonly loading = signal(true);
  readonly failed = signal(false);

  readonly usable = computed(() => this.connections().filter((c) => c.enabled && !!c.model));
  readonly defaultConnection = computed(() => this.connections().find((c) => c.isDefault) ?? null);

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    forkJoin({ providers: this.api.providers(), connections: this.api.connections(), settings: this.api.settings() }).subscribe({
      next: ({ providers, connections, settings }) => {
        this.providers.set(providers);
        this.connections.set(connections);
        this.settings.set(settings);
        this.loading.set(false);
      },
      error: () => {
        this.failed.set(true);
        this.loading.set(false);
      },
    });
  }

  reloadConnections(): void {
    this.api.connections().subscribe((connections) => this.connections.set(connections));
  }

  providerName(id: string): string {
    return this.providers().find((p) => p.id === id)?.name ?? id;
  }

  /** A gateway or provider reason in words, with the provider's own words after it when there are any. */
  reason(reason: string | null | undefined, detail?: string | null): string {
    const known = (AI_REASONS as readonly string[]).includes(reason ?? '') ? reason : 'bad-response';
    const words = this.transloco.translate(`lis.ai.reasons.${known}`);
    return detail ? `${words} — ${detail}` : words;
  }

  /** A word of the page, in its language. */
  word(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(key, params);
  }

  /** Latin digits in either language, as every figure in the app is printed. */
  whole(value: number): string {
    return new Intl.NumberFormat(`${this.transloco.getActiveLang()}-u-nu-latn`).format(value);
  }
}
