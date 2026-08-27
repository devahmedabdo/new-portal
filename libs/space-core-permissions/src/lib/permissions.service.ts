import { Injectable, inject } from '@angular/core';
import { PermissionsStore } from './permissions.store';

/**
 * UI-side permission checks against the frozen keys (`PERM` constants)
 * granted at login. Visibility only — the backend stays the authority.
 */
@Injectable({ providedIn: 'root' })
export class PermissionsService {
  private readonly store = inject(PermissionsStore);
  private readonly permissions = this.store.permissions;

  has(key: string): boolean {
    return !!this.permissions()[key];
  }

  hasAny(keys: readonly string[]): boolean {
    return keys.some((key) => this.has(key));
  }

  hasAll(keys: readonly string[]): boolean {
    return keys.every((key) => this.has(key));
  }
 async setFromLoginResponse(permissions: Record<string, boolean>)  : Promise<void>{
     await this.store.set(permissions);
  }
  clear(): void {
    this.store.clear();
  }
}
