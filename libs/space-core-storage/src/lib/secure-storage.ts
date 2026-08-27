import { Injectable } from '@angular/core';

const DB_NAME = 'sa-secure';
const STORE = 'keys';
const KEY_ID = 'master';
const PREFIX = 'enc1.';
const LOCK_NAME = `${DB_NAME}-key-init`;

/**
 * Encrypted-at-rest storage for sensitive values (tokens, sessions).
 *
 * AES-GCM with a NON-EXTRACTABLE CryptoKey persisted in IndexedDB: the key
 * material can never be read out (even from devtools), values in
 * localStorage are ciphertext, and GCM's auth tag makes tampering fail
 * decryption (treated as absence → clean logout) instead of corrupting
 * state. One decrypt at boot, in-memory afterwards — zero request overhead.
 *
 * Honest limit: this protects at-rest data and integrity; code running in
 * the page (the app itself, or injected XSS) can still call decrypt. True
 * XSS-proofing requires HttpOnly cookie sessions on the backend.
 */
@Injectable({ providedIn: 'root' })
export class SecureStorage {
  private key: CryptoKey | null = null;
  private initPromise: Promise<void> | null = null;
  private dbPromise: Promise<IDBDatabase> | null = null;

  /**
   * Idempotent and safe to call from multiple places concurrently — only
   * the first call does real work, everyone else awaits the same promise.
   * Also called lazily by set()/get()/destroy(), so calling it explicitly
   * at boot is an optimization (warms the key before first use), not a
   * requirement.
   */
  init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.doInit();
    }
    return this.initPromise;
  }

  async set(name: string, value: string): Promise<void> {
    await this.init();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      this.key!,
      new TextEncoder().encode(value),
    );
    localStorage.setItem(
      name,
      PREFIX + toBase64(iv) + '.' + toBase64(new Uint8Array(cipher)),
    );
  }

  /** Returns null when absent, not encrypted, or tampered with. */
  async get(name: string): Promise<string | null> {
    await this.init();
    const raw = localStorage.getItem(name);
    if (!raw?.startsWith(PREFIX)) return null;
    try {
      const [iv, data] = raw.slice(PREFIX.length).split('.');
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromBase64(iv) },
        this.key!,
        fromBase64(data),
      );
      return new TextDecoder().decode(plain);
    } catch {
      localStorage.removeItem(name);
      return null;
    }
  }

  /** JSON convenience wrappers — same guarantees, less boilerplate. */
  async setJSON<T>(name: string, value: T): Promise<void> {
    await this.set(name, JSON.stringify(value));
  }

  async getJSON<T>(name: string): Promise<T | null> {
    const raw = await this.get(name);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      localStorage.removeItem(name);
      return null;
    }
  }

  /** Sync existence check — no decrypt, no init required. */
  has(name: string): boolean {
    return !!localStorage.getItem(name)?.startsWith(PREFIX);
  }

  remove(name: string): void {
    localStorage.removeItem(name);
  }

  /**
   * Full reset: wipes every encrypted entry this instance owns, deletes the
   * master key, and forces re-init on next use. Use on logout / account
   * switch / "forget this device".
   */
  async destroy(): Promise<void> {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && localStorage.getItem(k)?.startsWith(PREFIX)) {
        localStorage.removeItem(k);
      }
    }
    const db = await this.getDb();
    await idbDelete(db, KEY_ID);
    db.close();
    this.dbPromise = null;
    this.key = null;
    this.initPromise = null;
  }

  private async doInit(): Promise<void> {
    if (!isSupported()) {
      throw new Error(
        'SecureStorage: IndexedDB / Web Crypto not available in this environment.',
      );
    }
    this.key = await this.loadOrCreateKeyGuarded();
  }

  /**
   * Guards key creation with the Web Locks API when available, so two tabs
   * racing on first run can't each generate and overwrite the master key.
   * Falls back to unguarded (same-process-only) behavior on older browsers.
   */
  private async loadOrCreateKeyGuarded(): Promise<CryptoKey> {
    if (typeof navigator !== 'undefined' && 'locks' in navigator) {
      return navigator.locks.request(LOCK_NAME, () => this.loadOrCreateKey());
    }
    return this.loadOrCreateKey();
  }

  private async loadOrCreateKey(): Promise<CryptoKey> {
    const db = await this.getDb();
    const existing = await idbGet<CryptoKey>(db, KEY_ID);
    if (existing) return existing;

    const key = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    await idbPut(db, KEY_ID, key);
    return key;
  }

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) this.dbPromise = openDb();
    return this.dbPromise;
  }
}

function isSupported(): boolean {
  return (
    typeof indexedDB !== 'undefined' &&
    typeof crypto !== 'undefined' &&
    !!crypto.subtle
  );
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error as Error);
    request.onblocked = () =>
      reject(new Error('SecureStorage: IndexedDB open blocked.'));
  });
}

function idbGet<T>(db: IDBDatabase, id: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(STORE, 'readonly')
      .objectStore(STORE)
      .get(id);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error as Error);
  });
}

function idbPut(db: IDBDatabase, id: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(STORE, 'readwrite')
      .objectStore(STORE)
      .put(value, id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error as Error);
  });
}

function idbDelete(db: IDBDatabase, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(STORE, 'readwrite')
      .objectStore(STORE)
      .delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error as Error);
  });
}

/** Chunked to avoid call-stack overflow on large payloads (fromCharCode spread limit ~65k args). */
function toBase64(bytes: Uint8Array<ArrayBuffer>): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
