import { Injectable, signal } from '@angular/core';

const NAME_KEY = 'watch-party:name';
const MEMBER_KEY = 'watch-party:member';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode, or storage blocked: the name lasts the visit, which is enough.
  }
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Who this person is — with no account. A display name they type once, and a
 * member id made up on first visit; both kept on this device.
 *
 * The id is what lets the room count one person in two tabs as one, and keep
 * them the same person across a reload. It identifies a browser, not a human,
 * and proves nothing — a room is open to whoever has its code.
 */
@Injectable({ providedIn: 'root' })
export class Identity {
  readonly name = signal((read(NAME_KEY) ?? '').trim());
  readonly memberId: string = read(MEMBER_KEY) ?? this.remember(MEMBER_KEY, newId());

  setName(name: string): void {
    const trimmed = name.trim().slice(0, 40);
    this.name.set(trimmed);
    write(NAME_KEY, trimmed);
  }

  private remember(key: string, value: string): string {
    write(key, value);
    return value;
  }
}
