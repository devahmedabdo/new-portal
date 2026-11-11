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
   `libs/common/src/license/license-keys.ts` and `desktop/server/update-keys.js`; build
   (`npx nest build lab`, `npx nest build whatsapp`, `npx nest build admin`, `npx ng build lab`). Record `git rev-parse HEAD`
   and `git diff --stat` (which must show only those two files).
3. Bundles, all signed with the staging update key, carrying **MongoDB Community Server** —
   its Windows **zip packages** from mongodb.com, unzipped on the build machine (the zip carries
   the Visual C++ runtime installer; an MSI-installed folder does not, and a signed build
   refuses it), never an Enterprise build. 8.0 for the main line; 7.0 for section M:

   ```cmd
   set MDB8=D:\mongodb\mongodb-win32-x86_64-windows-8.0.34
   set MDB7=D:\mongodb\mongodb-win32-x86_64-windows-7.0.45
   npm run server:bundle -- --version=1.0.0 --out=D:\acc\server-1.0.0 --sign-key=D:\staging-keys\update.pem --kid=staging-1 --mongodb="%MDB8%"
   npm run server:bundle -- --version=1.0.1 --out=D:\acc\server-1.0.1 --sign-key=D:\staging-keys\update.pem --kid=staging-1 --mongodb="%MDB8%"
   npm run server:bundle -- --version=0.9.0 --out=D:\acc\server-0.9.0-m7 --sign-key=D:\staging-keys\update.pem --kid=staging-1 --mongodb="%MDB7%"
   ```

   Each prints `"mongodb": "<version>"`; record them.

   The **rollback canary** 1.0.2 — a validly signed release whose API cannot start:

   ```cmd
   xcopy /e /i /q D:\acc\server-1.0.1 D:\acc\server-1.0.2
   echo process.exit(1)> D:\acc\server-1.0.2\api\dist\apps\lab\apps\lab\src\main.js
   node -e "const m=JSON.parse(require('fs').readFileSync(process.argv[1]+'/manifest.json','utf8'));require('./server/bundle').writeManifest(process.argv[1],{version:'1.0.2',extra:{node:m.node,mongodb:m.mongodb},kid:'staging-1',privateKeyPem:require('fs').readFileSync(process.argv[2],'utf8')}).then(()=>console.log('signed'))" D:\acc\server-1.0.2 D:\staging-keys\update.pem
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
| B3 | `"<install folder>\Space Lab.exe" --self-test` — the folder from the Start-menu shortcut's properties (per user, under `%LOCALAPPDATA%\Programs`) | every line `PASS` (32 at the time of writing) |
| B4 | Start the app | *How does this laboratory work?* with three choices |

## C. Installing the server (`SRV`, as `labadmin`)

| # | Steps | Expected |
|---|---|---|
| C1 | Install the desktop app. **Do not install MongoDB** — `dir "C:\Program Files\MongoDB"` must fail. Record whether `C:\Windows\System32\vcruntime140.dll` exists (a fresh Windows usually has none; keep a snapshot that has none) | — |
| C2 | Portal (staging): Customers → *Reserve for an offline server* → copy the *server setup key* | the customer is inactive, badge *Own server* |
| C3 | App → *This PC is the laboratory's server* → choose the media | the media line names the version, *signed*, and *It carries MongoDB 8.0.x*; **no MongoDB field** in the form |
| C3a | Paste the key → owner `owner` / password → backup administrator `backup` / its password (try `owner` first: refused, *not the administrator's*) → recovery passphrase twice → **serve the network** → Install | UAC prompt once; progress lines; *Installed (version 1.0.0)*; the laboratory opens; `owner` and `backup` both sign in, both with every permission |
| C3b | `type C:\ProgramData\SpaceLab\server\server.json` | `mongod.binary` is `C:\Program Files\SpaceLab\Server\current\mongodb\bin\mongod.exe` |
| C3c | On the snapshot without `vcruntime140.dll`: the install's progress lines; then `dir C:\Windows\System32\vcruntime140.dll` | *MongoDB needs the Visual C++ runtime: installing it*, then *… MongoDB 8.0.x starts*; the DLL now exists; the laboratory opened. (With the runtime already there: no such lines) |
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
| D3 | Staging portal (its admin API given the staging licence key as `LICENSE_SIGNING_KEY_FILE` / `LICENSE_SIGNING_KID`), as an operator with *Offline licences — create*: the customer → *Licences* → *Issue a licence* → D2's file → *Server for the laboratory's PCs*, 2 PCs, last day +30 days → *Issue*; install the saved `.slic` | the panel lists it; *Licence installed*; state valid; adding a patient works |
| D3a | *Issue a licence* with another laboratory's request file; then as an operator without *Offline licences — create* | *made by the server of “…”, not of this customer*; for the second, no *Issue a licence* button |
| D3b | Stop the staging admin API, remove `LICENSE_SIGNING_KEY_FILE`, start it; open *Licences* | *Licences cannot be issued from this platform right now* with the reason; the button cannot be pressed |
| D4 | Install a licence issued for **another installation** (from a second activation request, e.g. a fresh VM) | refused: *issued for another server* |
| D5 | Edit one character of a valid `.slic` and install it | refused: altered or forged |
| D6 | Set the clock back 2 days, restart the service, sign in | read-only, *this PC's clock is behind*; set it right → writable again within a minute |

## E. Pairing PCs (`SRV` + `CLI1`, `CLI2`)

| # | Steps | Expected |
|---|---|---|
| E1 | `SRV`: *This PC* → *Paired PCs* → *Pair a new PC* (UAC) | the app's own window shows a code (with *Copy*); the tab shows the addresses `https://<SRV-IP>:8443` |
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
| H3 | `SRV`'s own window, left open on a lab page through H1, then reloaded | before the reload: *the server is on another version* with *Reload*; after it: the 1.0.1 screens (they come from `current\lab`, not the desktop app) |
| H4 | `curl -sI http://127.0.0.1:5000/health` on `SRV` | `x-space-version: 1.0.1` |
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
| J7 | `SRV` and `CLI1`: *This PC* → *Open the online laboratory on this PC* | both open the online laboratory; analyser connectors point at the cloud API |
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

## M. MongoDB in the bundle (a second server VM, `SRV2`, same as `SRV` before section C)

| # | Steps | Expected |
|---|---|---|
| M1 | On the build machine: `server:bundle … --sign-key=… --mongodb=<an Enterprise MongoDB folder>` | refused at once: *MongoDB Enterprise … is never redistributed*; no output folder |
| M2 | `SRV2`: install from media built on `server-0.9.0-m7` (section C, C1–C3a); add 3 patients | installed; *(admin)* `node\node.exe server\mongodb.js status` → `"bundled": true`, `"version": "7.0.x"`, `"fcv": "7.0"` |
| M3 | *(admin)* `update.js apply --bundle=E:\server-1.0.0` (MongoDB 8.0) | `"ok": true`; `mongodb.js status` → version 8.0.x, **fcv still 7.0**, `"canRaise": true`; the 3 patients there |
| M4 | *(admin)* `update.js rollback` | back on 0.9.0 and MongoDB 7.0, healthy, the 3 patients there |
| M5 | `update.js apply --bundle=E:\server-1.0.0` again; then `mongodb.js raise-fcv` | `{"fcv":"8.0","changed":true,"from":"7.0"}` |
| M6 | `update.js rollback` | **refused**: *the laboratory's data was raised to 8.0, which an older MongoDB cannot open*; the service never stopped |

## N. Administrators and removal (`SRV`)

| # | Steps | Expected |
|---|---|---|
| N1 | Sign in as `backup`; Users → the owner → set a password; sign out | works: the backup administrator is a full administrator |
| N2 | Sign-in screen → *This PC* → *Laboratory server* → *Administrator accounts* → username `owner` → *Temporary password* → confirm → UAC | a dialog first; then the app's own window (not the page) shows a password like `k7mq-2xpa-v9dn` once, with *Copy*; the page says only that it was shown; the old password is refused at once, the temporary one works; `owner`'s open session on `CLI1` is sent to sign in within 15 minutes (its next token renewal) |
| N3 | *Show administrators*; *Add an administrator* `deputy` | the list marks `owner (owner)`; `deputy`'s temporary password is shown in the app's window, and it signs in |
| N4 | Lab app → audit log, module Users | one entry per reset and per new administrator, *by the server PC's administrator* |
| N5 | *(admin)* `setx /M SPACE_LAB_UPDATE_EXTRA_KEYS "{\"rogue-1\":\"<a public key>\"}"`; reboot; `update.js apply` with a bundle signed by `rogue-1` | refused (`unknown-key`): no environment variable adds a trusted key. Remove the variable after |
| N6 | *This PC* → *Laboratory server* → *Remove the server program* → confirm → UAC | `backups\before-uninstall\…` exists; `sc query SpaceLabServer` → 1060 (no such service); C8's rule gone; `C:\Program Files\SpaceLab\Server` gone; `C:\ProgramData\SpaceLab\server` intact; `CLI1` says the server cannot be reached |
| N7 | Install again from the same media | the same laboratory, its patients, and the owner's password from before |

## Sign-off

A release is accepted when every case in A–N passes on the builds recorded in section 0 (commit,
diff, bundle versions, installer hash), with the evidence filed. Any failure is a defect against
that commit; fix, rebuild, and rerun the affected sections from their snapshots.
