# Space Lab desktop editions — release readiness

Review of 2026-10-15, for whoever decides whether the desktop editions ship, and for the people
who will clear what is left. **Updated the same day** after the owner's decisions on the review's
findings (B1 deferred; B3, B4, B6 and M1–M3 to be built — all now built and tested). The design is
in [ARCHITECTURE.md](ARCHITECTURE.md), the procedures in [OPERATIONS.md](OPERATIONS.md), and the
tests still to run on clean machines in [ACCEPTANCE-TEST-PLAN.md](ACCEPTANCE-TEST-PLAN.md).

## Verdict: NO-GO — for now

What the code could settle is settled: every decision the owner took is built, each in its own
commit with its tests, and two more defects found while re-verifying them are fixed (D-3, D-4).
MongoDB Community 7.0 and 8.0 have now run in signed bundles through a real upgrade. What is left
is not code:

- **Release keys (B2): in service, custody not finished** — the licence key `2026-1` signs on the
  platform host (admin API redeployed 2026-10-27: credential mounted, its public half the trusted
  one, `/activation/identify` live). The first installer carrying a bundle signed with update key
  `2026-1` is built (2026-10-29, below). Left: the update keys moved onto encrypted media and off
  this PC, and an offline backup of the licence key.
- **Nothing has run on a clean machine (B5)** — the Windows service, UAC, the firewall rule, and
  now MongoDB Community 8.0 inside the bundle and the administrator-recovery panel.
- **Installers are unsigned (B1, deferred by the owner)** — SmartScreen warns on every PC, and
  the desktop app cannot update itself. Shipping unsigned is the owner's call to make
  explicitly; a pilot with a few laboratories installed by support staff can live with it.

Once B2 is done and the acceptance plan passes on its builds, the remaining risks (M4–M7) do not
block a first release.

## The repositories, as reviewed

| | Frontend `D:\Front-End\Front Apps` | Backend `D:\Back-End\space-sass` |
|---|---|---|
| Branch | `desktop-editions` | `desktop-editions` |
| Base | `main` `3df7203` — untouched; `desktop-editions` = main + the commits `git log main..desktop-editions` lists | `catalogue-template-and-imports` `5b864db` (there is no `main`) — + the commits `git log catalogue-template-and-imports..desktop-editions` lists |
| Head | the commit that last changed this file | `91e3562` |
| Working tree | clean apart from two files untracked before this work (`deleted-inventory.json`, `deleted-migrated.json`) | clean |
| Pushed | **no** — neither branch has an upstream | **no** |

**Release artifacts:** none fit to ship. No installer, bundle or media has been built with a real
key or a certificate; none can be until B1 and B2 are done.

## Decisions taken, and what was built

| # | Decision (2026-10-15) | Built — commits | Evidence (actual results) |
|---|---|---|---|
| B1 | **Deferred.** Code signing waits. | — | Installers stay unsigned; `dist:release` still refuses to build without a certificate. |
| B3 | **MongoDB inside the server bundle, updated with it.** | `0abfdbd` | The builder carries `mongod.exe` + licence files, its version in the signed manifest; the installer uses it with no question; an update may move it one release ahead of the data's FCV, never raises the FCV, refuses a jump of two releases or a return past a raise; `mongodb.js raise-fcv` is the deliberate step. A signed bundle refuses an Enterprise build (refused in 0.19 s, nothing written). Unit: `mongodb.test.js` 3/3 (the rule as a table, the refusals, a manual rollback allowed while MongoDB is down) and the refusals through `applyUpdate`/`rollback` in `update.test.js`. **Live** — real bundle, real API, the bundle's own mongod: installed naming no MongoDB; FCV 5.0; a bundle two releases ahead refused while the laboratory kept signing in; a same-release update kept, FCV unchanged — 1/1 (12.5 min), on the local Enterprise 5.0.9 in an unsigned bundle. Then on **Community 7.0.45 → 8.0.34 in signed bundles**: the real upgrade, rollback, raise and refused rollback — 1/1 (Evidence, below). The runtime defect D-4 was found on the way and fixed. |
| B4 | **Stop deleting audit entries automatically until a retention period is approved.** | backend `ec3e26e`, `ea23fb4` (D-3) | `AUDIT_LOG_RETENTION_DAYS` unset or 0 = kept for ever; the old 90-day TTL is dropped at start. Spec 6/6. On real MongoDB: 90-day TTL → plain index → 2555-day TTL. `offline-license.e2e.js`: no TTL after boot on a fresh database, 18/18. |
| B6 | **Secure account recovery, and a backup administrator.** | `3068ee0`, `2b4925c`; backend `861ebea`, `d841af9` | The wizard requires a backup administrator (another account, its own password). On the server PC, elevated: `accounts.js` lists administrators, gives one a temporary password (made in the elevated process, shown once) or adds one; refresh tokens revoked, audit entries, refused on a database with more than one laboratory. `offline-accounts.e2e.js` 16/16. **Live server test** — setup with the backup administrator; it signs in; a reset through the real authenticated MongoDB; old password refused, temporary one accepted — part of 9/9. Self-test 32/32. |
| M1 | **Tie the screens to the server's version.** | `1f18374`; backend `727438e` | The API sends `x-space-version`; the bundle's lab build carries `space-lab-version.json`; the lab app shows a banner with *Reload* when they differ; the server PC's window serves the server's own `current\lab`, not the desktop app's copy. Spec 4/4; licence e2e checks the header. |
| M2 | **Remove the service safely, keeping the laboratory's data.** | `a994b2b` | A last backup (or nothing is removed), stop, unregister, firewall rule removed, program folder deleted, data folder kept whole; settings button behind a main-process confirmation. `uninstall.test.js` 4/4, including a real deletion through `cmd` with spaces and a junction. |
| M3 | **No environment variable changes the production trust keys.** | `af5bb1d` | Bundle trust comes from `update-keys.js` alone; `--allow-unsigned` is ignored inside a bundle; the supervisor never passes `LICENSE_EXTRA_KEYS` to an installed API, which runs `production`. Unit tests for both. |

### Defects found by this review — fixed, regression-tested

| # | Was | Fix | Verified |
|---|---|---|---|
| D-1 | **The Windows service could not have started**: `secrets\` granted nothing to LocalService. | `5b2b548` | `secrets-acl.test.js` fails without the fix. **Under the real service: case C5–C7.** |
| D-2 | **Unverified code ran elevated**: only the media's signature was checked before running its `install.js` as administrator. | `97a1f36` | Self-test refuses altered media. **With UAC on a clean PC: case A2.** |
| D-4 | **The bundled MongoDB could not have started on a clean PC.** `mongod.exe` imports `MSVCP140.dll`, `VCRUNTIME140.dll` and `VCRUNTIME140_1.dll` — the Visual C++ runtime, which Windows does not include; B3's bundle carried `mongod.exe` alone, and its "the copy runs" check passed only because the build PC has the runtime. Found by reading the import table of the Community 7.0.45 zip's `mongod.exe`, whose package ships `vc_redist.x64.exe` beside it. Every other native binary in the bundle (`node.exe`, bcrypt, sharp, msgpackr) is statically linked. | `c7ce93f` | The builder carries `vc_redist.x64.exe` and refuses a signed bundle whose `mongod` needs it without one (checked on a real folder: refused, nothing built); install and update run it, elevated and quiet, only when the bundle's `mongod` does not start — unit-tested with stand-ins (the runtime is present on this PC). **On a clean PC: case C3c.** |
| D-3 | **A new server got no `createdAt` index on its audit log** (B4's reconcile failed with *ns does not exist* on a database with no audit entry yet; with a retention period set, it would have had no TTL either until a later restart). Found by rerunning the licence e2e on the final build; it had passed earlier by timing. | backend `ea23fb4` | New spec case fails without the fix; `offline-license.e2e.js` 18/18 on a fresh database; migration 37/37. |

Residual, accepted with D-2's fix: the media could still be swapped between the full check and
Windows starting the elevated process. Closing it completely means copying the bundle to an
administrators-only folder first and running it from there.

## Blockers left

| # | Severity | Blocker | Needs |
|---|---|---|---|
| B1 | **Blocker for a general release** (deferred) | Installers unsigned: SmartScreen warns; no self-update (D18). | A certificate (OV/EV or Azure Trusted Signing) and its custodian — or an explicit decision to ship a pilot unsigned. |
| B2 | **Blocker — in progress** | Approved by the owner 2026-10-26: the licence key on the platform host (online activation signs there), the update keys on encrypted media. Generated: licence `2026-1` (`/etc/space-lab/keys`, root-only, LoadCredential drop-in for `space-admin`; public half in `license-keys.ts`, backend `6d8a000`); update `2026-1` and standby `2026-2` (public halves in `update-keys.js`). Admin API redeployed 2026-10-27 (credential mounted; the derived public half matches the trusted `2026-1`); the first installer carrying a bundle signed with update `2026-1` built 2026-10-29. Left: move the update keys to two encrypted media and delete them from the PC; an encrypted offline backup of the licence key; named custodians. | The steps on the left. |
| B5 | **Blocker** | Clean-machine acceptance never run. | [ACCEPTANCE-TEST-PLAN.md](ACCEPTANCE-TEST-PLAN.md), sections A–N, on clean VMs. |

## Risks — not blocking a first release

| # | Risk | Proposed |
|---|---|---|
| M4 | The firewall rule names `current\node\node.exe`; whether Windows still matches it after an update repoints the junction is unknown. | Case I5; if it fails, re-apply the rule with the version's own path on each switch. |
| M5 | `desktop/package.json` has no `author`: no publisher shown. | Set it with the certificate's subject when B1 is decided. |
| M6 | Install and update speed: the live update test took ~14 min, almost all copying and hashing ~20,000 module files; the embedded MongoDB adds one large file. | A time target in acceptance; if missed, pack `node_modules` into one archive in the bundle. |
| M7 | **The runtime installer has never run for real** (D-4): this PC has the Visual C++ runtime, so `vc_redist.x64.exe /install /quiet` was exercised with stand-ins only. MongoDB's zip `mongod.exe` carries no Authenticode signature (its integrity rests on the SHA-256 in MongoDB's index, then the bundle's signed manifest). | Case C3c on a snapshot without `vcruntime140.dll`. |
| M8 | **B4 changes the cloud too**: every app sharing `@app/audit-log` (lab, ERP, WhatsApp gateway) now keeps audit entries for ever, so `audit_logs` grows without bound. | Choose the period (the decision below) and set `AUDIT_LOG_RETENTION_DAYS` per deployment — the same value offline and in the cloud, since a move online compares the collection. |
| M10 | **Licences are issued from the portal (D20)**, so the licence key lives on the admin API host: whoever controls that host, or an operator holding `licences:create`, can mint licences for any offline laboratory, and none can be revoked once handed out. | Grant `licences:create` to few operators; review the `licences` audit entries; keep licence terms bounded (a year); keep the key a read-only mount. |
| M9 | **MongoDB's licence.** The build ships Community Server's binary unmodified with its licence files (SSPL) and refuses Enterprise. Whether SSPL suits a commercial installer, or MongoDB's OEM terms are wanted, is a question for counsel, not the code. | A legal opinion before the general release. |

## Release keys — the procedure to approve (B2)

Approved and run on 2026-10-26 as the B2 row says, with one change the owner chose: the licence key
was generated on the platform host, where it signs, rather than on a separate issuing machine.

| Step | Licence key (`license-tool.ts keygen`) | Update key (`update-keygen.js`) |
|---|---|---|
| Generate | On an offline machine reserved for signing, never networked again. The tools refuse to overwrite a key; `update-keygen.js` refuses to write inside the repository. | Same machine or a second one. **Generate two update keys** (primary + standby), and put both public halves in `update-keys.js` from the first release: a server only trusts keys inside its installed version, so losing the only update key would leave every installed server unable to take another update. |
| Store | **In use on the admin API host** (licences are issued from the portal, D20): mounted read-only for the admin API's process alone (`LICENSE_SIGNING_KEY_FILE`, `LICENSE_SIGNING_KID`) — never in an image, a repository or an environment variable. A backup on two encrypted media (e.g. BitLocker-To-Go or hardware token), with two named custodians; passphrases in a sealed record held separately. | The private PEM on two encrypted media, with two named custodians; the standby key in a different location from the primary. |
| Publish | The public half into `license-keys.ts` (reviewed commit), released in a server bundle. | Into `update-keys.js`, released in the installer **and** a bundle. |
| Log | Every licence issued from the portal is a record in `offline_licences` and an audit entry (module `licences`); one issued with the tool is appended to `issued-licences.jsonl` beside its key. | The bundle versions signed, by kid. |
| Rotate | Add the new kid beside the old, issue with the new, remove the old once every licence it signed has expired. | Add the new kid in a release signed by the old; sign later releases with the new; remove the old once no installed server lacks the new. |
| Recover / compromise | Lost: generate a new key, ship it in a bundle; existing licences run to their end dates. Stolen: remove its kid in the next bundle and reissue licences; **offline servers cannot be told before they update** — keep licence terms short (e.g. a year) to bound the exposure. | Lost primary: sign with the standby. Stolen: release a bundle signed by the standby that removes the stolen kid; servers not yet updated still trust it — the reason for the standby. |

## Evidence — verified on this PC

Each line is an actual result of 2026-10-15, on the commits named; nothing here is inferred.

| Area | Result |
|---|---|
| Backend jest (`91e3562`) | 75 suites, 789 tests passed |
| **Licences from the portal** (`offline-licence-portal.e2e.js`): a real admin API holding a throwaway key and a real offline server reserved through it — request, refusals (altered, another laboratory's, a past date, a cloud customer, an operator without `licences:create` → 403), issue, list, the file again, the audit entry, installed and valid on the server | **19/19** |
| `offline-license.e2e.js` (`ea23fb4`, fresh database) | 18/18 |
| `offline-migration.e2e.js` — a real move between two servers it starts (`ea23fb4`) | 37/37 |
| `offline-accounts.e2e.js` — backup administrator, reset, sessions, audit, the multi-laboratory refusal | 16/16 |
| **Tenant isolation** (`tenant-isolation.e2e.js`, against a fresh cloud — admin and lab API built from `ea23fb4` — two customers provisioned through the admin API) | **20/20** |
| Desktop `npm test` (with D-4's fix) | 138 passed, 5 skipped (the live tests below) |
| **Live MongoDB upgrade** — MongoDB Community 7.0.45 and 8.0.34 (official zips, SHA-256 verified) in two **signed** bundles, the real API: installed on 7.0; updated to 8.0, data kept at FCV 7.0; rolled back to 7.0.45, healthy; forward again; `raise-fcv` → 8.0; rollback then refused while the laboratory kept running; owner and backup administrator signed in at every step | 1/1, 7.3 min |
| Builder: a signed bundle from a Community folder without `vc_redist.x64.exe` | refused, nothing written |
| Live server tests: setup with a backup administrator, supervision and recovery, a password reset through the authenticated MongoDB, backup → restore into a new database → put into service; a LAN host, pairing, gateway, removal | 9/9 (`3068ee0`) |
| Live bundle test: install, an update kept, a broken update rolled back by itself | 1/1, ≈14 min (after B3) |
| Live bundle test: MongoDB from the bundle (B3, above) | 1/1, ≈12.5 min |
| Electron self-test, development copy | 32/32 (after B3; `2b4925c` changed only dialog wording since) |
| Builder: a signed bundle carrying MongoDB Enterprise | refused, nothing written |
| Forced-signing build without a certificate | refused (exit 1) — from the review |
| Lab app (vitest) · build, after M1 | 656 of 661 — the same 5 failures as before this work, with the same error (`NG0201: No provider for TRANSLOCO_TRANSPILER`, in specs older than it) · builds |
| Portal (vitest) · build, with the licence panel and modal (rendered, and the payload they send) | 67/67 · builds |
| **The first release installer** (2026-10-29, D24, Front Apps `3f4d19d`, backend `10dad2d`): server bundle 1.0.0 signed with update key `2026-1` (20,716 files, Node v24.2.0, MongoDB Community **8.0.34** from the official zip — SHA-256 `6b021a08…630db0`, as `downloads.mongodb.org/full.json` gives it); WinSW **2.12.0** `WinSW-x64.exe` from its GitHub release — 18,243,033 bytes, SHA-256 `ede443d7…` (the release publishes no digest: this one is ours, measured at download) → `Space Lab Setup 1.0.0.exe`, NSIS one click, 239 MB. The bundle inside the packaged app verifies, every file, with the trusted keys; the installer is NotSigned (B1). **WITHDRAWN 2026-11-03**: that WinSW was a RESUMED download, corrupt at the same size — see the next row | builds · bundle verified · self-test **inside the packaged app** 46/46 · **broken: its server never starts** |
| **A real install, on this PC (2026-11-03) — and what it found.** The installer of that day (server 1.0.0 rebuilt with the Restore page; Front Apps `2dd5008`, backend `37a223a`) installed the server and set the laboratory up (MongoDB on 27117, the firewall rule, owner, backup key) — and **registered no service**: Windows refused to start `SpaceLabServer.exe` ("side-by-side configuration is incorrect"; event log SideBySide: "Error in manifest… Invalid Xml syntax"). The WinSW above had been downloaded in two pieces (`curl -C -`) and was corrupt. A single download is SHA-256 `05b82d46ad331cc16bdc00de5c6332c1ef818df8ceefcd49c726553209b3a0da`, version info `2.12.0+eef5bade…` — the commit GitHub's `v2.12.0` tag names. `tools/bundle-server.js` now accepts only that digest (or `--allow-other-winsw`) and makes WinSW START before packing it: the corrupt copy is refused both ways. Nothing before a real install had run WinSW — the self-test and the e2e suites use `--no-service` | the cause found and the build guarded; **a real install with the service running is still to be proved (B5)** |
| D24 (`3f4d19d`): setup specs; lab suite; desktop `npm test`; self-test, development copy | 27/27 (two mutations each caught) · 703 passed, the same 5 failures as before · 152 passed, 5 skipped · 47/47 |

## Assumptions — not tested anywhere yet

- The Windows service (WinSW) registers, runs as LocalService, starts at boot, stops cleanly on
  `sc stop` within its 90 s; `update.js` and `uninstall.js` controlling it through `sc.exe`.
- The firewall rule: private profile only, and still matching after a junction switch (M4).
- UAC elevation from the desktop app — install, pairing, password reset, removal — including
  Arabic names and paths with spaces passed through PowerShell `Start-Process`.
- Windows Defender / SmartScreen behaviour on signed builds.
- The Visual C++ runtime installing itself on a PC without it (M7, case C3c).
- A move online of a laboratory of realistic size, over a real internet link; its time and memory.
- Two or more clients against a host under real load.

## Required decisions

| Decision | Owner (suggested) | Blocks |
|---|---|---|
| Code signing: certificate route and custody — or ship a pilot unsigned | Business owner + engineering lead | B1 |
| Approve the key ceremony; name two custodians per key; approve the two-update-key scheme | Engineering lead + security owner | B2 |
| The audit retention period, the same offline and in the cloud | Compliance / quality manager | M8 |
| MongoDB's licence for a commercial installer (SSPL or OEM terms) | Legal | M9 |

## Next actions

1. Take the decisions above.
2. Run the key ceremony with **staging** keys first, and build the acceptance bundles (with
   Community 8.0 and 7.0) and media as [ACCEPTANCE-TEST-PLAN.md](ACCEPTANCE-TEST-PLAN.md)
   section 0 says.
3. Execute the plan on clean VMs, sections A–N; file the evidence; fix what fails on
   `desktop-editions`, each fix in its own commit.
4. With the production keys (and the certificate, if B1 is decided): `dist:release`,
   `server:bundle` signed with `--mongodb`, `media`; repeat sections A–C, H–I and M on those
   artifacts themselves.
5. Push `desktop-editions` in both repositories and open the reviews; merge only after the go
   decision.
