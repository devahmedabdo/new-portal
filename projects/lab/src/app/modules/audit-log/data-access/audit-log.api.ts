import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';
import { ApiService } from '../../../core/services/api.service';
import { EntityMeta, ObjectId } from '../../../core/models/lis.models';

/**
 * Audit log (API guide section 7.3). Read-only for the UI: entries record who
 * changed what, and for updates both the old and the new document.
 */

export const AUDIT_ACTIONS = [
  'create',
  'update',
  'soft_delete',
  'hard_delete',
  'restore',
  'activate',
  'deactivate',
  'bulk_create',
  'bulk_update',
  'bulk_soft_delete',
  'bulk_hard_delete',
  'bulk_restore',
  /** Duplicates folded into one (`/merge`): on the record kept, naming the others in `entityIds`. */
  'merge',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditLogRow extends EntityMeta {
  action: AuditAction | string;
  /** The module key the change belongs to (`patients`, `visits`, …). */
  module: string;
  userId?: ObjectId | { _id: ObjectId; username: string } | null;
  entityId?: ObjectId | null;
  /** Populated on updates — the document before and after. */
  oldData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
}

@Injectable({ providedIn: 'root' })
export class AuditLogApi {
  private readonly api = inject(ApiService);

  static readonly PATH = 'logs';

  list(query?: ListQuery): Observable<Paginated<AuditLogRow>> {
    return this.api.list<AuditLogRow>(AuditLogApi.PATH, query);
  }
}

/** The username behind an entry, whether populated or just an id. */
export function auditUsername(row: AuditLogRow): string {
  const value = row.userId;
  if (!value) return '—';
  return typeof value === 'string' ? value : value.username;
}

/** The fields an update actually touched, for the diff view. */
export function changedFields(row: AuditLogRow): string[] {
  const before = row.oldData ?? {};
  const after = row.newData ?? {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
}
