# Space Lab — clean-machine acceptance test plan

For the release engineer or QA tester who signs a release off on real, clean Windows machines.
Every case here is something the development PC **could not** prove (see the *Not proved* lists
in [ARCHITECTURE.md](ARCHITECTURE.md) and [RELEASE-READINESS.md](RELEASE-READINESS.md)). Record a
result **only from what you saw**; a case not run is *not run*, never *pass*.

Commands are `cmd.exe`; *(admin)* means an elevated prompt.

## 0. The test environment

**Machines** — virtual machines, each restored from a snapshot before its section so a rerun
starts from the same state:

| Name | Windows | Role |
|---|---|---|
| `SRV` | 11 Pro x64, fully updated, local administrator account `labadmin`, a standard account `labuser` | the laboratory's server (LAN host) |
| `CLI1`, `CLI2` | 10 22H2 x64 and 11 x64, standard user accounts | PCs of the laboratory |
| staging cloud | the cloud stack (admin API, lab API, portal) on HTTPS with a real certificate, **its own database** — never production | for activation and moving online |

All three PCs on one isolated network whose Windows profile is **Private**; one extra network
adapter on `SRV` that can be switched to **Public** (case E6).

**Builds** — made for the test from the commit under test on `desktop-editions`, never shipped:

1. Generate **staging** keys (never the production ones): a licence key and an update key, on a
   machine kept for staging.

   ```cmd
   cd D:\Back-End\space-sass
   npx ts-node -r tsconfig-paths/register tools/license/license-tool.ts keygen --out-private=D:\staging-keys\licence.pem --kid=staging-1
   cd "D:\Front-End\Front Apps\desktop"
   node tools\update-keygen.js --out-private=D:\staging-keys\update.pem --kid=staging-1
   ```

2. Put the two public keys in a **local, uncommitted** change to
   `apps/lab/src/offline/license/license-keys.ts` and `desktop/server/update-keys.js`; build
   (`npx nest build lab`, `npx nest build admin`, `npx ng build lab`). Record `git rev-parse HEAD`
   and `git diff --stat` (which must show only those two files).
3. Bundles, all signed with the staging update key:

   ```cmd
   npm run server:bundle -- --version=1.0.0 --out=D:\acc\server-1.0.0 --sign-key=D:\staging-keys\update.pem --kid=staging-1
   npm run server:bundle -- --version=1.0.1 --out=D:\acc\server-1.0.1 --sign-key=D:\staging-keys\update.pem --kid=staging-1
   ```

   The **rollback canary** 1.0.2 — a validly signed release whose API cannot start:

   ```cmd
   xcopy /e /i /q D:\acc\server-1.0.1 D:\acc\server-1.0.2
   echo process.exit(1)> D:\acc\server-1.0.2\api\dist\apps\lab\apps\lab\src\main.js
   node -e "require('./server/bundle').writeManifest(process.argv[1],{version:'1.0.2',kid:'staging-1',privateKeyPem:require('fs').readFileSync(process.argv[2],'utf8')}).then(()=>console.log('signed'))" D:\acc\server-1.0.2 D:\staging-keys\update.pem
   ```

4. The installer (`npm run dist` — or `dist:release` once the certificate exists, case B1) and
   the media: `npm run media -- --installer=… --bundle=D:\acc\server-1.0.0 --winsw=<WinSW-x64.exe> --out=D:\acc\media-1.0.0 --keys={"staging-1":"<update public key>"}`.
5. The **tampered media** for case A2: a copy of the media whose `server\server\install.js` has
   one line added after signing.

**Evidence to keep for every case:** screenshots of what the app said; and on `SRV`,
`C:\ProgramData\SpaceLab\server\logs\*`, `status.json`, and the command outputs named in the case.

## A. Media and signatures

| # | Steps | Expected |
|---|---|---|
| A1 | On `SRV`, check the media copy: `certutil -hashfile <each file> SHA256` against `SHA256SUMS.txt` (spot-check ten files, including `server\manifest.json` and the installer) | every hash matches |
| A2 | Install from the **tampered media** (section C, steps 1–7) | the install panel refuses: *nothing was installed … do not match what was signed (changed-file: server/install.js)*; **no UAC prompt appears**; `C:\Program Files\SpaceLab` does not exist |
| A3 | An unsigned bundle (`server:bundle` without `--sign-key`) on media | refused at *Choose the installation media folder* (`unsigned`) |

## B. The desktop installer

| # | Steps | Expected |
|---|---|---|
| B1 | Right-click the installer → Properties → Digital Signatures; `powershell Get-AuthenticodeSignature "Space Lab Setup x.y.z.exe"` | **Valid**, signed by the publisher of Q7. Unsigned: record *fail — blocked by Q7* |
| B2 | Run it as `labuser` on `CLI1` | installs per user without an administrator prompt; SmartScreen shows the publisher (signed) |
| B3 | `"<install folder>\Space Lab.exe" --self-test` — the folder from the Start-menu shortcut's properties (per user, under `%LOCALAPPDATA%\Programs`) | every line `PASS` (30 at the time of writing) |
| B4 | Start the app | *How does this laboratory work?* with three choices |

## C. Installing the server (`SRV`, as `labadmin`)

| # | Steps | Expected |
|---|---|---|
| C1 | Install MongoDB 8.0 (defaults); install the desktop app | — |
| C2 | Portal (staging): Customers → *Reserve for an offline server* → copy the *server setup key* | the customer is inactive, badge *Own server* |
| C3 | App → *This PC is the laboratory's server* → choose the media → paste the key → owner `owner` / password → recovery passphrase twice → MongoDB 8.0 → **serve the network** → Install | UAC prompt once; progress lines; *Installed (version 1.0.0)*; the laboratory opens and its owner can sign in |
| C4 | *(admin)* `sc qc SpaceLabServer` | `SERVICE_START_NAME : NT AUTHORITY\LocalService`, start type auto (delayed) |
| C5 | *(admin)* `sc query SpaceLabServer`; `type C:\ProgramData\SpaceLab\server\status.json` | RUNNING; `"state": "running"`, `"version": "1.0.0"` |
| C6 | *(admin)* `icacls C:\ProgramData\SpaceLab\server\secrets` and `icacls C:\ProgramData\SpaceLab\server\secrets\secrets.json` | `NT AUTHORITY\LOCAL SERVICE` with Modify; SYSTEM, Administrators; **no** `Users`/`Everyone` |
| C7 | As `labuser`: `type C:\ProgramData\SpaceLab\server\secrets\secrets.json` | *Access is denied* |
| C8 | *(admin)* `netsh advfirewall firewall show rule name="Space Lab Server (LAN)" verbose` | one rule, TCP 8443, profile **Private** only, program `C:\Program Files\SpaceLab\Server\current\node\node.exe` |
| C9 | Restart `SRV`; do not sign in for 3 minutes; then sign in | the service started on its own (C5 again) |
| C10 | `dir "C:\Program Files\SpaceLab\Server"`; `dir "C:\Program Files\SpaceLab\Server\current"` | `versions\1.0.0`, `current` a `<JUNCTION>` to it, `install.json`, `SpaceLabServer.exe/.xml` |

## D. Offline activation (`SRV`)

| # | Steps | Expected |
|---|---|---|
| D1 | Before any licence: sign in, open patients, try to add one | reading works; saving is refused (read-only); the tray says *the licence is not valid* |
| D2 | Licence → *Download the activation request* | a JSON file naming the laboratory and the installation |
| D3 | On the staging issuing machine: `license-tool.ts issue … --edition=offline-host --max-devices=2 --expires=<+30 days>`; install the `.slic` | *Licence installed*; state valid; adding a patient works |
| D4 | Install a licence issued for **another installation** (from a second activation request, e.g. a fresh VM) | refused: *issued for another server* |
| D5 | Edit one character of a valid `.slic` and install it | refused: altered or forged |
| D6 | Set the clock back 2 days, restart the service, sign in | read-only, *this PC's clock is behind*; set it right → writable again within a minute |

## E. Pairing PCs (`SRV` + `CLI1`, `CLI2`)

| # | Steps | Expected |
|---|---|---|
| E1 | `SRV`: settings → *Pair a new PC* (UAC) | a code and the addresses `https://<SRV-IP>:8443` |
| E2 | `CLI1` as `labuser`: *Connect to the laboratory's server* → address + code | paired; the lab opens through the server; signing in works |
| E3 | `CLI2` the same | paired (2 of 2, the licence's limit) |
| E4 | A third pairing code | refused: the licence allows 2 |
| E5 | `SRV`: remove `CLI2` | `CLI2` shows *the laboratory's server no longer knows this PC* within a minute |
| E6 | Switch `SRV`'s network to **Public**; try `CLI1` | `CLI1` cannot reach it (firewall); back to Private → reachable |
| E7 | Restart `SRV` while `CLI1` is open | `CLI1`'s tray: unreachable, then *back* when the server is up |
| E8 | Put a different HTTPS server at `SRV`'s address (a second VM with its IP) | `CLI1` refuses it (pinned key) and does not show its page |

## G. Backups and restore (`SRV`)

| # | Steps | Expected |
|---|---|---|
| G1 | Add 5 patients and one result with a picture; *(admin)* set `"time"` in `server.json`'s `backup` to two minutes ahead; restart the service; wait | a new `space-lab-*.slbackup` in `backups`; settings shows it |
| G2 | Add 2 more patients (they must NOT come back in G4) | — |
| G3 | *(admin)* `restore.js list`; `restore.js restore --file=<G1's backup>` with the passphrase | `restored`: a new database name; the laboratory still running and unchanged |
| G4 | *(admin)* `sc stop SpaceLabServer`; `restore.js use --restored=<name>`; `sc start SpaceLabServer` | the laboratory shows the 5 patients and the picture, not G2's two |
| G5 | `restore.js restore` with a **wrong** passphrase | refused; no new database |

## H. Server update and I. automatic rollback (`SRV`, `CLI1` open)

| # | Steps | Expected |
|---|---|---|
| H1 | *(admin)* `cd /d "C:\Program Files\SpaceLab\Server\current"` → `node\node.exe server\update.js apply --bundle=E:\server-1.0.1` | `"ok": true`, `"from": "1.0.0"`, `"to": "1.0.1"`; downtime under 2 minutes; `backups\before-update\…` exists |
| H2 | `CLI1` reloads | the 1.0.1 screens; data intact |
| H3 | `SRV`'s own window | **record which build it shows** (risk M1: the desktop app's own copy, not 1.0.1's) |
| I1 | `update.js apply --bundle=E:\server-1.0.2` (the canary) | `"ok": false`, `"rolledBack": true`, `"healthyAfterRollback": true`; `status.json` version 1.0.1; data intact |
| I2 | `update.js status` | history: installed, update, rolled-back 1.0.2; current 1.0.1, previous 1.0.0 |
| I3 | `update.js rollback` | back to 1.0.0, healthy |
| I4 | `update.js apply` with the **tampered** 1.0.1 copy | refused before any switch; the service never stopped |
| I5 | C8 again after I3 | the firewall rule still lets `CLI1` in (risk M4: the rule names `current\node\node.exe`) |

## J. Moving the laboratory online (`SRV`, staging cloud)

| # | Steps | Expected |
|---|---|---|
| J1 | Portal: the customer → *Issue a migration key* (7 days) | a key, shown once |
| J2 | `SRV`: Move online → Connect → checks → back up (with the passphrase) → rehearse | each step green; rehearse writes nothing (staging DB unchanged) |
| J3 | Start copying; **unplug `SRV`'s network** half-way; plug it back; *Carry on copying* | the copy stops with an error, the laboratory read-only; carrying on finishes it |
| J4 | Sign in on `CLI1` during the move | works (read-only) — and is caught by J5 |
| J5 | Verify → Switch (type the code) | *identical*; *moved online* |
| J6 | Staging lab app: sign in with the laboratory's owner and password | the same patients, results and pictures |
| J7 | `SRV` and `CLI1`: settings → *Open the online laboratory on this PC* | both open the online laboratory; analyser connectors point at the cloud API |
| J8 | `SRV`'s offline lab | read-only, says where it went; nothing deleted (the database still holds every record) |
| J9 | The used migration key, pasted again | refused |

## K. Tenant isolation (staging cloud)

| # | Steps | Expected |
|---|---|---|
| K1 | On staging, provision two fresh customers (`alnoor`, `alshifa`, owners `noor_admin` / `shifa_admin`); in a local copy of `test/tenant-isolation.e2e.js` set `TENANT_API` to the staging lab API; run it | 20/20 |
| K2 | Sign in as the **migrated** laboratory's owner: list patients; open another customer's patient id directly | only its own; the other is 404 |
| K3 | Use J1's migration token against `/patients` | 401 |

## L. Indicators and failures

| # | Steps | Expected |
|---|---|---|
| L1 | `SRV`: fill the disk to under 1 GB free | tray warns *low disk space*; status degraded |
| L2 | Kill `mongod.exe` in Task Manager | the supervisor restarts it; the API recovers within a minute |
| L3 | Licence 10 days from its end | tray: *the licence ends soon* |

## N. Known gaps to confirm, not to pass

| # | Steps | Expected today |
|---|---|---|
| N1 | Forget the only administrator's password on the offline server | **no recovery** in the product — confirms the B6 decision is needed |
| N2 | Uninstall the server | no uninstaller: `SpaceLabServer.exe stop` / `uninstall`, delete `C:\Program Files\SpaceLab`, remove the firewall rule — by hand (M2) |

## Sign-off

A release is accepted when every case in A–L passes on the builds recorded in section 0 (commit,
diff, bundle versions, installer hash), with the evidence filed, and every N case has a recorded
decision. Any failure is a defect against that commit; fix, rebuild, and rerun the affected
sections from their snapshots.
