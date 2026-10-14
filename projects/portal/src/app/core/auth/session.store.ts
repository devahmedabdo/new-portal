import { inject, Injectable } from '@angular/core';
import { PermissionsStorageAdapter } from '@space/core-permissions';
import { SecureStorage } from '@space/core-storage';

import { AdminSession } from './auth.models';

const SESSION_KEY = 'space-portal-session';
const PERMS_KEY = 'space-portal-perms';

/**
 * The signed-in operator's session, encrypted at rest.
 *
 * `SecureStorage` keeps it under a non-extractable AES-GCM key: the tokens
 * never sit in localStorage as plaintext, and a tampered payload fails to
 * decrypt (read as absence → a clean logout) instead of half-restoring.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly storage = inject(SecureStorage);

  /** Called by the app initializer before anything reads the session. */
  async init(): Promise<void> {
    await this.storage.init();
  }

  read(): Promise<AdminSession | null> {
    return this.storage.getJSON<AdminSession>(SESSION_KEY);
  }

  write(session: AdminSession): void {
    void this.storage.setJSON(SESSION_KEY, session);
  }

  clear(): void {
    void this.storage.remove(SESSION_KEY);
  }
}

/** Where `PermissionsStore` persists the granted codes between reloads. */
export function createPermissionsStorageAdapter(): PermissionsStorageAdapter {
  const storage = inject(SecureStorage);

  return {
    save: (perms: Record<string, boolean>) => storage.setJSON(PERMS_KEY, perms),
    load: () => storage.getJSON<Record<string, boolean>>(PERMS_KEY),
    clear: () => storage.remove(PERMS_KEY),
  };
}
