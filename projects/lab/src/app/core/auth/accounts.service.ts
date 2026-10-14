import { Injectable, inject, signal } from '@angular/core';

import { AuthSession } from './auth.models';
import { SecureStorage } from '@space/core-storage';

/** One saved workspace (tenant) session. */
export interface StoredAccount {
  serviceCode: string;
  /** Access token — replaced on every refresh (the LIS rotates both). */
  token: string;
  /** Refresh token — single-use; a consumed one is rejected with 403. */
  refreshToken: string | null;
  session: AuthSession;
  savedAt: number;
}

const STORAGE_KEY = 'retm-accounts';

/**
 * Persistent map of signed-in workspaces (service code → token + session),
 * powering the sidebar workspace switcher.
 *
 * Persisted ENCRYPTED via SecureStorage (tokens never sit in plaintext;
 * tampering decrypts to nothing → clean logout). Hydrated once at app
 * init; afterwards reads are an in-memory signal — zero crypto cost per
 * access — and writes re-encrypt in the background.
 */
@Injectable({ providedIn: 'root' })
export class AccountsService {
  private readonly storage = inject(SecureStorage);
  private readonly accountsState = signal<
    Readonly<Record<string, StoredAccount>>
  >({});

  readonly accounts = this.accountsState.asReadonly();

  /** Called by the app initializer before anything reads accounts. */
  async init(): Promise<void> {
    await this.storage.init();

    const encrypted = await this.storage.get(STORAGE_KEY);
    if (encrypted) {
      this.accountsState.set(safeParse(encrypted));
      return;
    }

    // One-time migration of the legacy plaintext payload.
    const legacy = localStorage.getItem(STORAGE_KEY);
    if (legacy && !legacy.startsWith('enc1.')) {
      const parsed = safeParse(legacy);
      this.accountsState.set(parsed);
      await this.storage.set(STORAGE_KEY, JSON.stringify(parsed));
    }
  }

  list(): StoredAccount[] {
    return Object.values(this.accountsState()).sort(
      (a, b) => b.savedAt - a.savedAt,
    );
  }

  get(serviceCode: string): StoredAccount | null {
    return this.accountsState()[serviceCode] ?? null;
  }

  save(account: Omit<StoredAccount, 'savedAt'>): void {
    this.update({
      ...this.accountsState(),
      [account.serviceCode]: { ...account, savedAt: Date.now() },
    });
  }

  remove(serviceCode: string): void {
    const next = { ...this.accountsState() };
    delete next[serviceCode];
    this.update(next);
  }

  private update(accounts: Record<string, StoredAccount>): void {
    this.accountsState.set(accounts);
    void this.storage.set(STORAGE_KEY, JSON.stringify(accounts));
  }
}

function safeParse(raw: string): Record<string, StoredAccount> {
  try {
    return JSON.parse(raw) as Record<string, StoredAccount>;
  } catch {
    return {};
  }
}
