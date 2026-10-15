# Space Lab desktop editions — release readiness

Review of 2026-10-15, for whoever decides whether the desktop editions ship, and for the people
who will clear the blockers. The design is in [ARCHITECTURE.md](ARCHITECTURE.md), the procedures in
[OPERATIONS.md](OPERATIONS.md), and the tests still to run on clean machines in
[ACCEPTANCE-TEST-PLAN.md](ACCEPTANCE-TEST-PLAN.md).

## Verdict: NO-GO

The code is complete and its automated tests pass, but **no installer or server bundle that could
ship exists yet**, and four of the things a release needs are decisions nobody has taken: the
code-signing certificate, the release keys, MongoDB's distribution and the audit retention. The
review also found **two release-blocking defects** in the server-install path; both are fixed and
tested here, but the path they sit on — a real Windows service, real elevation — has still never
run on a clean machine.

## The repositories, as reviewed

| | Frontend `D:\Front-End\Front Apps` | Backend `D:\Back-End\space-sass` |
|---|---|---|
| Branch | `desktop-editions` | `desktop-editions` |
| Base | `main` `3df7203` — untouched; `desktop-editions` = main + 13 commits (the last three from this review) | `catalogue-template-and-imports` `5b864db` (there is no `main`) — + 5 commits |
| Head | the review's documentation commit, after `97a1f36` | `d16638d` |
| Working tree | clean apart from two files untracked before this work (`deleted-inventory.json`, `deleted-migrated.json`) | clean |
| Pushed | **no** — neither branch has an upstream | **no** |

**Release artifacts:** none fit to ship. `desktop/release/win-unpacked` is a build of 2026-10-14
(phase 2) — the copy running on this PC with real settings, not a release. The installer built
during Phase 8 (`Space Lab Setup 1.0.0.exe`, 140 MB) was a test build into a temporary folder:
**unsigned**. No server bundle and no installation media were built with a real key; none can
be, until the keys exist.

## Blockers

| # | Severity | Blocker | Evidence | Needs |
|---|---|---|---|---|
| B1 | **Blocker** | **Windows code signing (Q7).** Installers are unsigned; SmartScreen will warn; the app cannot update itself safely (D18). | `Get-AuthenticodeSignature` on the Phase 8 installer and app: `NotSigned`. A forced-signing build with no certificate **fails** (`exit 1`, *App is not signed and "forceCodeSigning" is set to true*) — so `dist:release` cannot ship an unsigned installer by accident. | Decision: OV or EV certificate, or Azure Trusted Signing; who holds it. Then `CSC_LINK` / `CSC_KEY_PASSWORD` on the build machine. |
| B2 | **Blocker** | **Release keys not generated; no key procedure.** `LICENSE_PUBLIC_KEYS = {}` (backend) and `UPDATE_PUBLIC_KEYS = {}` (desktop): today every licence and every bundle is refused (fail closed, by design). | Both files read in this review. | Approval to run the key ceremony below, and named custodians. |
| B3 | **Blocker** (for media that includes MongoDB) | **MongoDB distribution (Q2).** Community Server is SSPL; shipping it on media needs legal approval or MongoDB's OEM terms. The built fallback (MongoDB installed first, D19) avoids redistribution. | — | Decision: ship with the fallback, or obtain approval. Production cloud runs `mongo:7` (`docker-compose.prod.yml`), supported to 31 Aug 2027. |
| B4 | **Blocker** (policy) | **Audit-log retention (Q5).** `audit_logs` expire after 90 days (TTL), offline and — after a move — in the cloud. A laboratory's record-keeping rules (e.g. ISO 15189 accreditation, national regulation) may require longer. | TTL index: `libs/audit-log/src/audit-log.schema.ts`. Unchanged by this review. | Decision on the retention period. Changing it is a one-line TTL change plus an index migration — not done without approval. |
| B5 | **Blocker** | **Clean-machine acceptance never run.** Service registration as LocalService, ACLs, the firewall rule, reboot, elevation from the desktop app, update rollback under the real service, migration over a real network. | Every live test ran on this development PC as the administrator who owns the files; that is exactly how D-1 below stayed hidden. | Run [ACCEPTANCE-TEST-PLAN.md](ACCEPTANCE-TEST-PLAN.md) on clean VMs; every case A–L must pass. |
| B6 | **High** — decision | **Offline administrator recovery.** If an offline laboratory's only administrator forgets the password, nobody can sign in to change anything; the platform cannot reset it (the users live on that server). | Code: no reset path offline. Runbook asks for a second administrator on day one. | Decision: accept with that mitigation, or build an elevated, audited `admin.js reset-password` run on the server PC (Windows administrator rights as the proof). |

### Defects found by this review — fixed, regression-tested

| # | Was | Evidence | Fix (isolated commit) | Verified |
|---|---|---|---|---|
| D-1 | **The Windows service could not have started.** `restrict()` cut inheritance on `secrets\` and granted SYSTEM, Administrators and the installing user — not LocalService, the service's account; `install.js`'s grant on the data folder never reached the secrets. The supervisor's first act is reading `secrets\secrets.json`. | Reproduced on real ACLs: LocalService `Modify` on the data folder and `logs\`; **no entry** on `secrets\`, `secrets.json`, `mongod.key`, `installation-key.pem`. | `5b2b548`: `restrict()` also grants `*S-1-5-19` Modify (`desktop/server/secrets.js`). | `secrets-acl.test.js`: fails without the fix, passes with it. Live server tests (setup, LAN host) pass. **Under the real service: not yet — case C5–C7.** |
| D-2 | **Unverified code ran elevated.** Choosing the media checked only the manifest's signature; *Install* then ran the media's `node.exe` and `install.js` with administrator rights. The file-by-file check ran inside `install.js` — the code it was meant to vouch for. The UI said "signed and verified". | A signed bundle with `install.js` altered after signing: the media check `{"ok":true,"signed":true}`; a full check `changed-file: server/install.js`; `main.js` then elevates that bundle. | `97a1f36`: every file verified immediately before elevating, refusal worded; the media message no longer claims verification it did not do. | The Electron self-test installs from altered media and is refused (30/30). **On a clean PC with UAC: case A2.** |

Residual, accepted with the fix: the media could still be swapped in the moments between the full
check and Windows starting the elevated process. Closing that completely means copying the bundle
to an administrators-only folder first and running it from there — a larger change, proposed below.

### Major — not blocking a first release, blocking the first update or later

| # | Risk | Evidence | Proposed |
|---|---|---|---|
| M1 | The server PC's own window serves the **desktop app's** bundled lab build, while LAN clients get the server's `current\lab`. After a server-only update the server PC shows older screens against a newer API. | `src/main/main.js:214` (`process.resourcesPath\lab`). | Serve `<install root>\current\lab` when the server is installed on this PC; until then the runbook must say "update the desktop app on the server PC with every server update". |
| M2 | No uninstaller for the server: service, files and firewall rule are removed by hand. | No such command in `desktop/server`. | `install.js uninstall` (stop, `SpaceLabServer.exe uninstall`, remove the rule; keep the data folder). |
| M3 | `SPACE_LAB_UPDATE_EXTRA_KEYS` is honoured in every environment (`server/bundle.js`), unlike `LICENSE_EXTRA_KEYS`, which the API ignores in production. A user-level process able to set environment variables could add a trusted bundle key. | `bundle.js` `trustedKeys()`. | Honour it in tests only (the tests already pass keys directly). |
| M4 | The firewall rule names `current\node\node.exe`; whether Windows still matches it after an update repoints the junction is unknown. | Not testable without a clean PC. | Case I5; if it fails, re-apply the rule with the version's own path on each switch. |
| M5 | `desktop/package.json` has no `author`: the installer and *Apps & features* show no publisher. | electron-builder warning *author is missed*. | Set it with the certificate's subject when B1 is decided. |
| M6 | Install and update speed: the live update test took ~13 min, almost all copying and hashing ~20,000 module files (antivirus scans each). | `update-live.test.js` timings. | Set a time target in acceptance; if missed, pack `node_modules` into one archive in the bundle. |

## Release keys — the procedure to approve (B2)

Nothing below has been done: no production key exists, and none will be made without approval.

| Step | Licence key (`license-tool.ts keygen`) | Update key (`update-keygen.js`) |
|---|---|---|
| Generate | On an offline machine reserved for signing, never networked again. The tools refuse to overwrite a key; `update-keygen.js` refuses to write inside the repository. | Same machine or a second one. **Generate two update keys** (primary + standby), and put both public halves in `update-keys.js` from the first release: a server only trusts keys inside its installed version, so losing the only update key would leave every installed server unable to take another update. |
| Store | The private PEM on two encrypted media (e.g. BitLocker-To-Go or hardware token), with two named custodians; passphrases in a sealed record held separately. | The same; the standby key in a different location from the primary. |
| Publish | The public half into `license-keys.ts` (reviewed commit), released in a server bundle. | Into `update-keys.js`, released in the installer **and** a bundle. |
| Log | `issued-licences.jsonl` beside the key: copy it off the machine after every issue. | The bundle versions signed, by kid. |
| Rotate | Add the new kid beside the old, issue with the new, remove the old once every licence it signed has expired. | Add the new kid in a release signed by the old; sign later releases with the new; remove the old once no installed server lacks the new. |
| Recover / compromise | Lost: generate a new key, ship it in a bundle; existing licences run to their end dates. Stolen: remove its kid in the next bundle and reissue licences; **offline servers cannot be told before they update** — keep licence terms short (e.g. a year) to bound the exposure. | Lost primary: sign with the standby. Stolen: release a bundle signed by the standby that removes the stolen kid; servers not yet updated still trust it — the reason for the standby. |

## Evidence — verified on this PC

Each line is an actual result; dates are 2026-10-15 unless noted.

| Area | Result |
|---|---|
| Backend jest | 72 suites, 774 tests passed |
| Licence end to end (`offline-license.e2e.js`) | 16/16 |
| Move online end to end (`offline-migration.e2e.js`) — real cloud + offline server, resume after a clash, a sign-in during the move corrected, both databases compared directly | 37/37 |
| **Tenant isolation** (`tenant-isolation.e2e.js`, run in this review against a fresh cloud built from the committed backend, two customers provisioned through the admin API) | **20/20** |
| Desktop `npm test` (after both fixes) | 119 passed, 3 skipped (the live tests below) |
| Live server tests: setup, supervision, recovery, backup → restore into a new database → put into service; a LAN host, pairing, gateway, removal | 2/2 (after D-1's fix) |
| Live bundle test: real bundles from both repositories, install, an update kept, a broken update rolled back by itself | 1/1 — rerun after both fixes, ≈12 min |
| Electron self-test, development copy (after D-2's fix) | 30/30 |
| Packaged app (Phase 8 build): fuses read back · self-test inside the package | 7/7 · 30/30 |
| Forced-signing build without a certificate | refused (exit 1) |
| Lab app (vitest) · build | 652 of 657 — the 5 failures predate this work (Transloco provider) · builds |
| Portal (vitest) · build | 58/58 · builds |

## Assumptions — not tested anywhere yet

- The Windows service (WinSW) registers, runs as LocalService, starts at boot, and stops cleanly
  on `sc stop` within its 90 s; `update.js` controlling it through `sc.exe`.
- The firewall rule: private profile only, and still matching after a junction switch (M4).
- UAC elevation from the desktop app, including Arabic names and paths with spaces passed
  through PowerShell `Start-Process`.
- Windows Defender / SmartScreen behaviour on signed builds.
- MongoDB **8.0** (every test here ran on 5.0 locally; the code uses no version-specific feature
  knowingly).
- A move online of a laboratory of realistic size (hours of data, thousands of pictures), over a
  real internet link; its time and memory.
- Two or more clients against a host under real load.

## Required decisions

| Decision | Owner (suggested) | Blocks |
|---|---|---|
| Code-signing route and certificate custody | Business owner + engineering lead | B1 |
| Approve the key ceremony; name two custodians per key; approve the two-update-key scheme | Engineering lead + security owner | B2 |
| MongoDB: fallback only, or pursue distribution approval | Legal / business owner | B3 |
| Audit retention period, offline and online | Compliance / quality manager | B4 |
| Offline administrator recovery: accept the mitigation or build the reset tool | Product owner | B6 |
| Whether M1–M3 are fixed before the first release or before the first update | Engineering lead | M1–M3 |

## Next actions

1. Take the decisions above (none needs code).
2. Run the key ceremony with **staging** keys first, and build the acceptance bundles and media as
   [ACCEPTANCE-TEST-PLAN.md](ACCEPTANCE-TEST-PLAN.md) section 0 says.
3. Execute the plan on clean VMs; file the evidence; fix what fails on `desktop-editions`.
4. Decide M1–M3; fix the ones chosen in isolated commits.
5. With the certificate and production keys: `dist:release`, `server:bundle` signed, `media`,
   then repeat sections A–C and H–I of the plan on the release artifacts themselves.
6. Push `desktop-editions` and open the reviews; merge only after the go decision.
