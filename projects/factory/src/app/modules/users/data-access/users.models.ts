import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * The people who sign into the factory ERP, and the roles that decide what they
 * can reach. Each user has exactly one role.
 *
 * Both live in the ERP's own database (`erp_users`, `erp_roles`), separate from
 * the lab's and the platform's: an ERP principal carries no tenantId, and its
 * permission codes come from the ERP catalogue. Sharing a collection would let
 * a lab role be granted factory permissions.
 *
 * Passwords are never returned by any endpoint — including the 201 from create
 * — and records with `isSystem: true` are locked server-side.
 */

export interface ErpRoleRef {
  _id: ObjectId;
  name: LocalizedText;
}

/**
 * The employee a login belongs to, populated on list and detail.
 *
 * A USER IS NOT AN EMPLOYEE. A login is an account with a role; an employee is
 * a person on the payroll. Most of a mill's headcount has an employee record
 * and no login at all — the operators on the machine draw payslips and never
 * sign in. The two are linked only when the same person needs both.
 *
 * `name` is a plain string here, not a bilingual object: an employee is a real
 * person with one name.
 */
export interface ErpEmployeeRef {
  _id: ObjectId;
  code: string;
  name: string;
  departmentId?: ObjectId | null;
}

/**
 * A user's photo, as it appears on the user object.
 *
 * **This is metadata, never the picture.** `fileKey` is an opaque storage
 * handle and is deliberately not a URL — do not try to build one from it, and
 * do not put it in an `img` tag. The bytes come from
 * `GET /users/:id/profile-image`, which is authenticated and serves everything
 * as an attachment, so the only way to display one is to fetch it as a blob and
 * render an object URL. `UsersApi.downloadProfileImage` does exactly that.
 *
 * Its PRESENCE is the useful part: it says whether there is anything to fetch,
 * so a screen showing many users asks for bytes only for the rows that have
 * some.
 *
 * What a photo may BE — the accepted types and the size ceiling — lives with
 * the field that picks one, in `shared/profile-photo`.
 */
export interface ErpUserProfileImage {
  /** Opaque. Never a URL, never an `img` src. */
  fileKey: string;
  /** What the file was called when it was uploaded. Display only. */
  fileName: string;
  fileMimeType: string;
  fileSize: number;
  uploadedAt?: string;
}

export interface ErpUserRow extends SoftDeletable {
  /**
   * Stored LOWERCASED. Send `"Store.Keeper"`, get back `"store.keeper"` — echo
   * the server's value rather than the one submitted.
   */
  username: string;
  name: LocalizedText;
  phone?: string | null;
  /** The list populates `role`; the id stays on `roleId`. */
  roleId: ObjectId | ErpRoleRef | null;
  role?: ErpRoleRef | null;
  /**
   * READ-ONLY here. The link is owned by the employee record
   * (`PATCH /employees/:id/link-user`); this is a mirror the server maintains,
   * and `PATCH /users/:id` ignores it exactly like it ignores `password`.
   *
   * One relationship with two independently writable pointers is two facts that
   * eventually disagree — and the disagreement would decide whose payslip
   * somebody sees.
   */
  employeeId?: ObjectId | null;
  employee?: ErpEmployeeRef | null;
  /**
   * READ-ONLY on this object, exactly like `password`.
   *
   * Bytes do not travel in a JSON body, so the photo has its own multipart
   * endpoints — `POST` / `DELETE /users/:id/profile-image` — and
   * `PATCH /users/:id` ignores anything sent here. `null` after a removal, and
   * absent on a login that never had one; treat both as "no photo".
   */
  profileImage?: ErpUserProfileImage | null;
  lastLoginAt?: string | null;
}

/**
 * A `/users/lookup` row. `employeeId` travels with it so the employee form can
 * grey out logins that are already taken instead of offering one and getting a
 * 422 back.
 */
export interface UserLookup {
  _id: ObjectId;
  label: string;
  username: string;
  name: LocalizedText;
  status?: string;
  employeeId?: ObjectId | null;
  /** Keeps the row assignable to the generic `LookupItem`, which has one too. */
  [key: string]: unknown;
}

export interface ErpUserPayload {
  /** Minimum 3 characters, unique, lowercased on save. */
  username: string;
  /** Minimum 8 characters. Create only — see `UsersApi.setPassword`. */
  password?: string;
  name: LocalizedText;
  roleId: ObjectId;
  phone?: string;
}

export interface ErpRoleRow extends SoftDeletable {
  name: LocalizedText;
  /** Validated against the ERP catalogue — an unknown code is a 422. */
  permissions: string[];
}

export interface ErpRolePayload {
  name: LocalizedText;
  /** REPLACED wholesale on update, never merged — send the complete list. */
  permissions: string[];
}

/** The role id, whether the row embeds the record or just the id. */
export function erpRoleId(user: ErpUserRow | null): ObjectId | null {
  const value = user?.roleId;
  if (!value) return null;
  return typeof value === 'string' ? value : value._id;
}

/** The embedded role, when the list populated it. */
export function erpRole(user: ErpUserRow | null): ErpRoleRef | null {
  if (user?.role) return user.role;
  const value = user?.roleId;
  return value && typeof value !== 'string' ? value : null;
}
