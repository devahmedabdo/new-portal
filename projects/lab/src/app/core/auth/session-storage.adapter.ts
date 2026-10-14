import { inject } from '@angular/core';
import { PermissionsStorageAdapter } from '@space/core-permissions';
import { SecureStorage } from '@space/core-storage';

const STORAGE_KEY = 'app_a_perms';

export function createSessionStorageAdapter(): PermissionsStorageAdapter {
  const storage = inject(SecureStorage);

  return {
    save: (p:Record<string, boolean>) => storage.setJSON(STORAGE_KEY, p),
    load: () => storage.getJSON<Record<string, boolean>>(STORAGE_KEY),
    clear: () => storage.remove(STORAGE_KEY),
  };
}
