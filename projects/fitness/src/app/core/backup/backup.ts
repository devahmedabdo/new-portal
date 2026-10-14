/**
 * The backup file: everything the user logged, as one JSON document they can
 * keep, move to another phone and bring back. Pure, so it is tested without
 * storage — `BackupService` connects it to the collections.
 *
 * What it holds is the stored rows exactly as they are, plus the profile. The
 * AI key is deliberately left out: a backup is a file that gets mailed and
 * synced to clouds, and the key is the user's credential with Google.
 *
 * Reading one is defensive — the file may be hand-edited, cut short, or from
 * another app. A row that does not have what its screen needs (a date, sets)
 * is skipped and counted rather than stored to break that screen later.
 */
import { UserProfile } from '../models';

export const BACKUP_FORMAT = 'fitness-backup';
export const BACKUP_VERSION = 1;

/** The collections a backup carries — every one the app keeps. */
export const BACKUP_COLLECTIONS = ['meals', 'exerciseLogs', 'measurements', 'dayLogs', 'plan', 'foods'] as const;
export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number];

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  profile: UserProfile | null;
  collections: Record<BackupCollection, readonly unknown[]>;
}

/** A backup read back and checked: only rows fit to store, and how many were not. */
export interface ReadBackup {
  exportedAt: string;
  profile: UserProfile | null;
  rows: Record<BackupCollection, Row[]>;
  skipped: number;
}

export type BackupProblem = 'notJson' | 'notBackup' | 'newer';

type Row = { id: string } & Record<string, unknown>;

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isDateKey = (value: unknown): boolean => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isText = (value: unknown): boolean => typeof value === 'string' && value.length > 0;

/** What each collection's rows must have, beyond an id. */
const VALID: Record<BackupCollection, (row: Record<string, unknown>) => boolean> = {
  meals: (row) => isDateKey(row['date']) && Array.isArray(row['items']),
  exerciseLogs: (row) => isDateKey(row['date']) && isText(row['exerciseId']) && Array.isArray(row['sets']),
  measurements: (row) => isDateKey(row['date']),
  dayLogs: (row) => isDateKey(row['date']),
  plan: (row) => Number.isInteger(row['weekday']) && (row['weekday'] as number) >= 0 && (row['weekday'] as number) <= 6 && isText(row['exerciseId']) && Array.isArray(row['sets']),
  foods: (row) => isObject(row['name']) && isObject(row['values']),
};

/**
 * Collections that hold at most ONE row a day. Restoring one replaces the
 * day's row whatever its id — a weighing made on this phone and another in the
 * backup are the same day's figure, and two would break "one per day".
 */
export const ONE_PER_DAY: readonly BackupCollection[] = ['measurements', 'dayLogs'];

export function createBackup(
  collections: Record<BackupCollection, readonly unknown[]>,
  profile: UserProfile | null,
  now: Date = new Date(),
): BackupFile {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), profile, collections };
}

/** `fitness-backup-2026-10-07.json` — dated, so a folder of them sorts and says which is newest. */
export const backupFileName = (dateKey: string): string => `${BACKUP_FORMAT}-${dateKey}.json`;

export function readBackup(text: string): ReadBackup | BackupProblem {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return 'notJson';
  }
  if (!isObject(data) || data['format'] !== BACKUP_FORMAT || !isObject(data['collections'])) return 'notBackup';
  if (typeof data['version'] !== 'number' || data['version'] > BACKUP_VERSION) return 'newer';

  const collections = data['collections'];
  let skipped = 0;
  const rows = {} as Record<BackupCollection, Row[]>;
  for (const name of BACKUP_COLLECTIONS) {
    const raw = Array.isArray(collections[name]) ? (collections[name] as unknown[]) : [];
    rows[name] = raw.filter((row): row is Row => isObject(row) && isText(row['id']) && VALID[name](row));
    skipped += raw.length - rows[name].length;
  }

  return {
    exportedAt: typeof data['exportedAt'] === 'string' ? data['exportedAt'] : '',
    profile: isObject(data['profile']) ? (data['profile'] as unknown as UserProfile) : null,
    rows,
    skipped,
  };
}

/** How many rows a backup holds, all collections together. */
export const backupSize = (backup: Pick<ReadBackup, 'rows'>): number =>
  BACKUP_COLLECTIONS.reduce((sum, name) => sum + backup.rows[name].length, 0);
