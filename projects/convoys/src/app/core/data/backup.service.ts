/**
 * Backup, restore and import.
 *
 * Everything this app knows lives in one browser's `localStorage`. That is the
 * right trade for a lab that works in tents with no signal, but it makes the
 * backup file the only copy that survives a cleared cache or a new phone — so
 * it is a first-class screen, not a hidden developer affordance.
 *
 * Two import paths are supported: this app's own backup (everything, replaced
 * wholesale) and the previous app's two exports (`priceList` and `patients`,
 * merged into what is already here).
 */
import { Injectable, inject } from '@angular/core';

import { ConvoysStore, todayIso } from './convoys.store';
import { DB_PREFIX } from './local-db';
import { Convoy, LabSettings, LabTest, Visit } from './models';
import { SettingsStore } from './settings.store';
import { TestsStore } from './tests.store';
import { VisitsStore } from './visits.store';
import { saveFile } from '../utils/save-file';

export interface BackupFile {
  app: 'convoys';
  version: 1;
  exportedAt: string;
  convoys: Convoy[];
  visits: Visit[];
  tests: LabTest[];
  settings: LabSettings;
}

export interface RestoreResult {
  convoys: number;
  visits: number;
  tests: number;
}

@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly convoys = inject(ConvoysStore);
  private readonly visits = inject(VisitsStore);
  private readonly tests = inject(TestsStore);
  private readonly settings = inject(SettingsStore);

  snapshot(): BackupFile {
    return {
      app: 'convoys',
      version: 1,
      exportedAt: new Date().toISOString(),
      convoys: [...this.convoys.all()],
      visits: [...this.visits.all()],
      tests: [...this.tests.all()],
      settings: this.settings.settings(),
    };
  }

  download(): void {
    const blob = new Blob([JSON.stringify(this.snapshot(), null, 2)], {
      type: 'application/json',
    });
    saveFile(blob, `convoys-backup-${todayIso()}.json`);
  }

  /**
   * Read a backup file, or throw.
   *
   * Separate from `restore` so a screen can reject a wrong file BEFORE asking
   * the user to confirm replacing everything they have — being asked "are you
   * sure?" about a file that was never going to load is the worst order to do
   * this in.
   */
  parse(text: string): BackupFile {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') throw new Error('invalid backup');
    const file = parsed as Partial<BackupFile>;
    if (file.app !== 'convoys' || !Array.isArray(file.visits) || !Array.isArray(file.tests)) {
      throw new Error('invalid backup');
    }
    return {
      app: 'convoys',
      version: 1,
      exportedAt: String(file.exportedAt ?? ''),
      convoys: (file.convoys ?? []) as Convoy[],
      visits: file.visits as Visit[],
      tests: file.tests as LabTest[],
      settings: (file.settings ?? this.settings.settings()) as LabSettings,
    };
  }

  /**
   * Replace everything with the file's contents.
   *
   * Each store normalizes what it is handed, so an older backup — or one that
   * has been edited by hand — still lands as valid rows rather than as a
   * half-populated database nobody can tell the shape of.
   */
  restore(file: BackupFile): RestoreResult {
    this.convoys.replaceAll(file.convoys);
    this.visits.replaceAll(file.visits);
    this.tests.replaceAll(file.tests);
    this.settings.save(file.settings);

    return {
      convoys: file.convoys.length,
      visits: file.visits.length,
      tests: file.tests.length,
    };
  }

  /** The old app's `priceList` file — a bare array of `{code,name,price}`. */
  importLegacyTests(text: string): number {
    return this.tests.importRows(JSON.parse(text));
  }

  /**
   * The old app's `patients` file. It has no notion of a convoy, so the rows
   * are filed into one named after the import — keeping them out of the books
   * of whichever convoy happens to be open today.
   *
   * The file is parsed before the convoy is created: a failed parse would
   * otherwise leave an empty convoy behind for the user to clean up.
   */
  importLegacyVisits(text: string, convoyName: string): number {
    const rows: unknown = JSON.parse(text);
    if (!Array.isArray(rows) || !rows.length) return 0;

    const convoy = this.convoys.create(
      { name: convoyName, place: '', date: todayIso(), notes: '' },
      false,
    );
    const imported = this.visits.importRows(rows, convoy.id);
    if (!imported) this.convoys.remove(convoy.id);
    return imported;
  }

  /** Roughly how much of the browser's storage this app is using. */
  usageBytes(): number {
    let total = 0;
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(DB_PREFIX)) continue;
      total += key.length + (localStorage.getItem(key)?.length ?? 0);
    }
    // UTF-16 code units on disk.
    return total * 2;
  }

  /** Wipe every key this app owns, leaving other apps on the origin alone. */
  reset(): void {
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith(DB_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
    this.convoys.replaceAll([]);
    this.visits.replaceAll([]);
    this.tests.replaceAll([]);
  }
}
