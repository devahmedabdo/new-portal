/**
 * The HelpDesk permission catalogue.
 *
 * The API sends granted permissions as
 * `{ id, name: 'vs-162', title: 'اطلاع', grouping: 'Sales' }`. The legacy app
 * flattened `name` to `permissions.vs162` and tested that raw string inline in
 * 31 places, with no catalogue anywhere — nothing recorded what `ma179` meant.
 *
 * Read the number as the identity: the letter prefixes COLLIDE — `ma176` /
 * `ma179` / `ma210` are Activities / Apps / Alerts, `mp166` / `mp169` are
 * Packages / Permissions, and `cs152` / `cs183` / `cs187` are Sales-create /
 * Sales-approve / Sections-create. Never infer meaning from the letters.
 *
 * The `grouping` on each line below is the API's own module name, which is the
 * authoritative decoder. Where the screen's name differs from the grouping it
 * is called out — those mismatches are real and worth not "fixing".
 *
 * This file is the only place the raw codes appear. The server re-checks every
 * call, so these gate the UI only.
 */
export const PERM = {
  // ----- Sales ----------------------------------------------------------------
  /** اطلاع — the sales list, and the nav entry for it. */
  salesView: 'vs162',
  /** انشاء — raise a new sales request (`sales/add-req`). */
  salesCreate: 'cs152',
  /** اعتماد — approve a request (`POST requests/certify/{uuid}`). */
  salesApprove: 'cs183',

  // ----- CustomerSuccess ------------------------------------------------------
  /** معاينة كل المهام — the whole customer-success branch. */
  customerSuccessView: 'vat184',

  // ----- Users ----------------------------------------------------------------
  usersManage: 'mu163',
  usersCreate: 'cu165',
  usersDelete: 'du164',

  // ----- Packages (the الباقات screen, served by `budget/` in the legacy tree) --
  packagesManage: 'mp166',
  packagesCreate: 'cp168',
  packagesDelete: 'dp167',

  // ----- Permissions (grouping) = the الصلاحيات screen, which edits ROLES ------
  rolesManage: 'mp169',
  rolesCreate: 'cp171',
  rolesDelete: 'dp170',

  // ----- BanedNames (the API's spelling, not a typo here) ---------------------
  bannedNamesManage: 'mbn172',
  bannedNamesCreate: 'cbn174',
  bannedNamesDelete: 'dbn173',

  // ----- Emails ---------------------------------------------------------------
  emailsManage: 'me175',
  /** تعديل — editing a template's body. */
  emailsUpdate: 'ue181',

  // ----- Activities -----------------------------------------------------------
  activitiesManage: 'ma176',
  activitiesCreate: 'ca178',
  activitiesDelete: 'da177',

  // ----- Apps (grouping) = the الاصدارات / versions screen --------------------
  versionsManage: 'ma179',
  /** تحديث — pushing a new version. */
  versionsUpdate: 'ua180',

  // ----- Sections -------------------------------------------------------------
  sectionsManage: 'ms185',
  sectionsCreate: 'cs187',
  sectionsDelete: 'ds186',

  // ----- Marketplace = the التطبيقات screen -----------------------------------
  marketplaceView: 'vma203',
  marketplaceManage: 'mma204',

  // ----- Alerts ---------------------------------------------------------------
  alertsManage: 'ma210',
  alertsCreate: 'ca211',
  alertsDelete: 'da212',
} as const;

export type PermKey = (typeof PERM)[keyof typeof PERM];

/**
 * Any one of these grants access to the settings area, which is a container
 * rather than a screen of its own — the legacy `setting.component.ts` checked
 * exactly this list before rendering the tabset.
 */
export const SETTINGS_SECTION_PERMS: readonly PermKey[] = [
  PERM.usersManage,
  PERM.packagesManage,
  PERM.rolesManage,
  PERM.bannedNamesManage,
  PERM.emailsManage,
  PERM.activitiesManage,
  PERM.versionsManage,
  PERM.sectionsManage,
  PERM.marketplaceView,
  PERM.alertsManage,
];

/**
 * `[{ name: 'vs-162' }]` → `{ vs162: true }`, the shape `PermissionsStore`
 * holds and `*appHasPerm` reads. Dashes are stripped because that is how the
 * codes were written in the legacy templates, and the API still hyphenates them.
 */
export function toPermissionMap(
  granted: readonly { name: string }[] | null | undefined,
): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const perm of granted ?? []) {
    if (!perm?.name) continue;
    map[perm.name.replace(/-/g, '')] = true;
  }
  return map;
}
