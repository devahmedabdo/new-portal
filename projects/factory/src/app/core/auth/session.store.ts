import { inject, Injectable } from '@angular/core';
import { PermissionsStorageAdapter } from '@space/core-permissions';
import { SecureStorage } from '@space/core-storage';

import { ErpSession } from './auth.models';

const SESSION_KEY = 'space-factory-session';
const PERMS_KEY = 'space-factory-perms';

/**
 * The signed-in user's session, encrypted at rest.
 *
 * `SecureStorage` keeps it under a non-extractable AES-GCM key: the tokens
 * never sit in localStorage as plaintext, and a tampered payload fails to
 * decrypt (read as absence → a clean logout) instead of half-restoring.
 *
 * The keys are namespaced `space-factory-*` so an ERP session and a portal or
 * dashboard session opened on the same machine cannot overwrite each other —
 * their tokens are not interchangeable, and a crossed session would look like a
 * mysterious 401 loop.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly storage = inject(SecureStorage);

  /** Called by the app initializer before anything reads the session. */
  async init(): Promise<void> {
    await this.storage.init();
  }

  read(): Promise<ErpSession | null> {
    return this.storage.getJSON<ErpSession>(SESSION_KEY);
  }

  write(session: ErpSession): void {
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
