import { inject, Injectable, signal } from '@angular/core';
import { CustomSidebarSection } from '../interfaces/sidebar.interface';
import { StorageService } from '@space-core-storage';

const STORAGE_KEY = 'sidebar-config';

@Injectable({ providedIn: 'root' })
export class SidebarConfigService {
  storage_s = inject(StorageService);
  private readFromStorage(): CustomSidebarSection[] | null {
    return this.storage_s.get<CustomSidebarSection[]>(STORAGE_KEY);
  }
  readonly config = signal<CustomSidebarSection[] | null>(
    this.readFromStorage(),
  );
  readonly isLoaded = signal(true);
  loadConfig() {
    this.config.set(this.readFromStorage());
    this.isLoaded.set(true);
  }

  save(config: CustomSidebarSection[]) {
    this.config.set(config);
    this.storage_s.set(STORAGE_KEY, config);
  }

  reset() {
    this.config.set(null);
    localStorage.removeItem(STORAGE_KEY);
  }
}
