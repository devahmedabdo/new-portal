import { LocalizedText, SoftDeletable } from '../../../core/models/lis.models';

/**
 * Branches (API guide section 7.4) — the lab's physical locations.
 *
 * Assigning a user to branches narrows what they see: a branch-pinned user sees
 * their branch's records PLUS tenant-wide records, but never another branch's. A
 * user with no branches is tenant-wide and sees everything.
 *
 * Two independent switches, as with tenants on the admin API:
 *
 *  - `isActive` retires a branch from pickers while keeping its history
 *    addressable (`activate` / `deactivate`).
 *  - `status` is the soft-delete lifecycle. A branch still assigned to any user
 *    cannot be deleted — those users would be scoped to a branch that no longer
 *    exists.
 */
export interface BranchRow extends SoftDeletable {
  name: LocalizedText;
  /** Uppercased, unique per tenant. Unlike a tenant code this IS editable. */
  code: string;
  phone?: string;
  address?: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface BranchPayload {
  name: LocalizedText;
  /** Omit to let the backend generate `BR-00001`. */
  code?: string;
  phone?: string;
  address?: string;
  isDefault?: boolean;
}

/** Retirement state as the status badge reads it. */
export function branchActivation(
  branch: BranchRow | null | undefined,
): 'live' | 'suspended' | null {
  if (!branch) return null;
  return branch.isActive ? 'live' : 'suspended';
}
