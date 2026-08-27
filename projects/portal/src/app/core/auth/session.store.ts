import { Injectable, inject } from '@angular/core';
import { PermissionsStorageAdapter } from '@space-core-permissions';
import { SecureStorage } from '@space-core-storage';

import { HdSession } from '../models/hd.models';

const SESSION_KEY = 'retm-hd-session';
const PERMS_KEY = 'retm-hd-perms';

/**
 * The signed-in user's session, encrypted at rest.
 *
 * `SecureStorage` keeps it under a non-extractable AES-GCM key, so the token
 * never sits in localStorage as plaintext and a tampered payload fails to
 * decrypt (read as absence -> a clean logout) instead of half-restoring.
 *
 * The legacy app also "encrypted" this, but with `encryptKey = 'RetmPos6'`
 * hardcoded in the shipped bundle and the storage key merely reversed
 * (`auth` -> `retm.htua`) — obfuscation, not encryption. It additionally stored
 * the user's password. Neither is carried over.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly storage = inject(SecureStorage);

  /** Called by the app initializer before anything reads the session. */
  async init(): Promise<void> {
    await this.storage.init();
  }

  read(): Promise<HdSession | null> {
    return this.storage.getJSON<HdSession>(SESSION_KEY);
  }

  write(session: HdSession): void {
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
