import { InjectionToken, Injectable, inject, signal } from '@angular/core';

export interface PermissionsStorageAdapter {
  save(perms: Record<string, boolean>): Promise<void> | void;
  load():
    | Promise<Record<string, boolean> | null>
    | Record<string, boolean>
    | null;
  clear(): Promise<void> | void;
}
export const PERMISSIONS_STORAGE_ADAPTER =
  new InjectionToken<PermissionsStorageAdapter>('PERMISSIONS_STORAGE_ADAPTER');

@Injectable({ providedIn: 'root' })
export class PermissionsStore {
  private readonly adapter = inject(PERMISSIONS_STORAGE_ADAPTER, {
    optional: true,
  });
  private readonly _permissions = signal<Readonly<Record<string, boolean>>>({});
  readonly permissions = this._permissions.asReadonly();

  async set(perms: Record<string, boolean>): Promise<void> {
    const frozen = Object.freeze({ ...perms });
    this._permissions.set(frozen);
    await this.adapter?.save(frozen);
  }

  async hydrateFromStorage(): Promise<void> {
    const stored = await this.adapter?.load();
    if (stored) this._permissions.set(Object.freeze(stored));
  }

  async clear(): Promise<void> {
    this._permissions.set({});
    await this.adapter?.clear();
  }
}
