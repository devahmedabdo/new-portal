import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class StorageService {

  get<T>(key: string, defaultValue?: T): T | null {
    const value = localStorage.getItem(key);

    if (value === null) {
      return defaultValue ?? null;
    }

    try {
      return JSON.parse(value) as T;
    } catch {
      return (value as T) ?? defaultValue ?? null;
    }
  }

  set<T>(key: string, value: T): void {
    localStorage.setItem(key, JSON.stringify(value));
  }

  has(key: string): boolean {
    return localStorage.getItem(key) !== null;
  }

  remove(key: string): void {
    localStorage.removeItem(key);
  }

  clear(): void {
    localStorage.clear();
  }

}