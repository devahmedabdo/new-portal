# Space Lab desktop editions — architecture

The plan for running the laboratory app as a desktop product in four ways, from the same
Angular build (`projects/lab`) and the same API build (`apps/lab` in `D:\Back-End\space-sass`).
It records what is decided, what is proposed, and what is still open. Update it when a decision
is made or a phase lands; it is the first thing to read before touching either side.

## Editions

| Profile | Who | The window opens | Data lives |
|---|---|---|---|
| **online** | any lab PC | the laboratory's cloud address, HTTPS | the cloud, multi-tenant |
| **standalone** | a laboratory with one PC | the bundled lab build, on this PC's own server | this PC |
| **host** | the server PC of a laboratory with several | the same, served to the others on the LAN | this PC |
| **client** | the other PCs of that laboratory | the host's address, its certificate pinned | the host |
| *online with a branch copy* (D37) | an online laboratory's branch | the cloud; the branch's copy while the cloud cannot be reached | the cloud, and a copy on one PC of the branch |

```
ONLINE                 STANDALONE / LAN HOST (one PC)                         LAN CLIENT
Space Lab shell        Space Lab shell ──┐                                    Space Lab shell
  └─HTTPS─▶ cloud                        ▼                                      └─HTTPS, pinned ─┐
                       ┌ "Space Lab Server" (Windows services) ──────────────────────────────────┐ │
                       │ host gateway (TLS) ◀── LAN, paired devices only ◀────────────────────────┘
                       │   serves the lab build, /api/ and /socket.io/ — the cloud's nginx layout │
                       │ lab API (apps/lab, DEPLOYMENT_PROFILE=offline) on 127.0.0.1              │
                       │ MongoDB single-node replica set on 127.0.0.1, data in %ProgramData%      │
                       └──────────────────────────────────────────────────────────────────────────┘
```

The analyser connector runs in the shell's main process in every profile and is the only
hardware bridge: the lab page's one bridge (D21) reaches the connector's state and settings,
never a port, and the connector sends parsed messages to the API (`/instrument-gateway/*`),
which does all the interpreting.

## Decisions

| # | Decision | Status |
|---|---|---|
| D1 | One API build and one Angular build for every edition; editions differ by composition and configuration, never by forked domain code. | Decided |
| D2 | Windows 10/11 x64 only. Server PCs preferably Windows 11 or Windows Server. | Decided 2026-10-14 |
| D3 | The deployment never changes by itself, and changing it needs confirmation in a main-process dialog. | Decided, built (Phase 1) |
| D4 | Every JWT strategy admits only its own principal type. | Decided, built (Phase 1) |
| D5 | Two installers: *Space Lab* (the shell, per user, no admin) and *Space Lab Server* (MongoDB and the API as Windows services, per machine). Client PCs never get MongoDB. | Proposed; for a laboratory installing with internet, D23: one installer carrying the server |
| D6 | The server runs on the official Node LTS under a service wrapper (WinSW), not on Electron's Node: it must run with nobody logged in, and the shell's RunAsNode fuse is to be off. | Proposed |
| D7 | A host gateway is the only LAN listener: TLS with a certificate generated on the host, serving the build, `/api/` and `/socket.io/` like the cloud's nginx. The API and MongoDB listen on loopback. | Decided, built (Phase 4) |
| D8 | Clients load the screens from the host, so screens and API can never be different versions. | Decided, built (Phase 4) |
| D9 | Pairing: a one-time code both sides prove over the certificate fingerprint they see; the client pins the key and gets a device token the gateway requires. Issuing codes needs administrator rights on the host. Manual address always. | Decided, built (Phase 4) |
| D10 | Offline uses the cloud's tenant schema with exactly one tenant, so migration is a filtered copy that keeps every `_id`. | Decided, built (Phase 6) |
| D11 | No Redis on an offline server: the API gets a single-process mode — an in-memory permission cache, socket.io without the Redis adapter, and a MongoDB-backed job queue that runs the worker's processors in-process. The cloud keeps Redis and BullMQ unchanged. | Decided 2026-10-14 |
| D12 | MongoDB 8.0 on offline servers (7.0 ends 31 Aug 2027; 8.0 runs to Oct 2029), single-node replica set. Distributed inside the server bundle (D19). | Decided 2026-10-14 (version), 2026-10-15 (distribution) |
| D13 | A laboratory's tenant `_id` and code are reserved in the cloud registry before its server is set up (its licence then names them), so migration keeps every id and a code can never clash. | Decided, built (Phase 6: `POST /tenants/reserve`, the portal's “Reserve for an offline server”) |
| D14 | WhatsApp sending is off by default on an offline server; print and save-as-PDF are the local alternative. | Decided 2026-10-14; superseded by D28 (2026-11-10) |
| D15 | The shell's own pages are served from `space-lab://app/`, not `file://`; the `file://` privileges fuse is off. Since D22 those pages are the lab build bundled with the app. | Decided, built (Phase 2) |
| D16 | The lab window keeps no preload at all. The connection is shown by the shell itself — the tray and the settings window — so no bridge into the lab's page was needed. | Built (Phase 8); superseded by D21 on 2026-10-26 |
| D17 | The server updates side by side behind a `current` junction, from Ed25519-signed bundles, with a backup first and an automatic rollback when the new version is not healthy. Data is never part of an update. | Decided, built (Phase 7) |
| D18 | The desktop app updates by its installer (offline media, or a download). Automatic shell updates wait for code signing (Q7): an auto-updater that cannot check the publisher would be the easiest way into every laboratory PC. | Decided; the update path superseded by D27 (the publisher is checked with our own release key instead) |
| D19 | MongoDB Community Server ships INSIDE the server bundle (`--mongodb`): `mongodb\bin\mongod.exe` with its licence files, its version in the signed manifest. The installer uses it through `current\`, so an update brings the next release — at most ONE release ahead of the data's featureCompatibilityVersion, which no update raises: `server/mongodb.js raise-fcv` does, deliberately, and after it a rollback to the older binary is refused. A signed bundle never carries an Enterprise build. `mongod.exe` imports the Visual C++ runtime, which Windows does not include: its installer travels in the bundle (from MongoDB's zip package) and runs, elevated, only where the bundle's `mongod` does not start without it — at install, and before an update switches. `--mongod` still names one installed apart, which updates then leave alone. | Decided 2026-10-15 (Q2 answered: embed), built |
| D20 | Licences are issued from the PORTAL (Q3 answered): the admin API holds the licence private key as a mounted file (`LICENSE_SIGNING_KEY_FILE` + `LICENSE_SIGNING_KID`) and signs from the laboratory's activation request, refusing one not signed by its installation or made by another laboratory's server; records in `offline_licences`; its own permission (`licences:create`). One issuing rule (`licensePayloadFor`, `libs/common/src/license`) shared with the offline tool, which stays for when the platform holds no key. In production a key offline servers do not trust signs nothing. Trade-off accepted: whoever controls the admin API host can mint licences — bounded by the permission, the audit log, the record of every licence, and licence terms. | Decided 2026-10-15, built |
| D21 | The lab window gets ONE narrow bridge (`src/preload/lab-preload.js`, `window.spaceDesktop`), so this PC's screens — connector, laboratory server, paired PCs, what this PC is — live in the lab app and appear only in the desktop app, replacing the settings window's panels (the owner's decision, 2026-10-26: one interface, the lab app's). Bounds: answered only for the lab window's main frame at the laboratory's exact origin (`isFromLab`) — never a frame, a window the page opens, another or look-alike origin, or the shell's own pages. No secret is ever returned: the connector's key, as before; a temporary password or pairing code the lab page asks for is shown in a main-process dialog instead (`showSecret`). A change of what the window opens (D3) or of where the analysers' results go asks in a main-process dialog; what needs administrator rights still needs Windows' own prompt. Installing the server and the first run stay in the settings window: until they are done there is no laboratory page to ask. Trade-off accepted: a script running in the laboratory's page — the cloud's included, which has no Content-Security-Policy yet — can read the connector's state and bring up those dialogs and prompts, though not answer them. The screens: the lab app's `/this-pc` (signed in, from the menu) and `/auth/this-pc` (from the login screen — the way back in when nobody can sign in), both behind `desktopGuard`; no lab permission gates them, as none gated the settings window: they are for whoever is at the PC. | Decided 2026-10-26, built (bridge; This PC screens) |
| D22 | The settings window is drawn by the lab app too — its `/setup` (إعداد هذا الكمبيوتر), from the lab build bundled WITH the app (`resources\lab`), served on the app's own scheme `space-lab://app/` (`app-protocol.js`): one interface for the whole desktop app (the owner's request, 2026-10-26). The plain `src/renderer` page is gone. The page holding the settings bridge — which installs the server — is still the app's own: never a laboratory's build or any network page, and on a scheme no other program can take first, unlike a port on 127.0.0.1. `isFromPage` answers the settings window's main frame on that origin (`appOriginOf`, compared exactly — `URL.origin` is `null` for a custom scheme), on any route, since the lab app routes within the page. Its Content-Security-Policy has no API: `connect-src 'self'` only. The window may reload itself (the lab app changes language by reloading) and go nowhere else. Its bridge is unchanged (`window.desktop`). | Decided 2026-10-26, built |
| D23 | **Online activation with an activation key, and one installer that carries the server** (the owner's request, 2026-10-26: "the setup exe does everything; the client enters the serial key from the portal"). The portal makes an *activation key* (`SLK-` + 25 Crockford base32, 125 bits; stored as a SHA-256) for a reserved laboratory, with the licence terms chosen then. The desktop app sends it to the admin API: `POST /activation/identify` names the laboratory (and gives the setup key the server is installed with); after installing, it signs in to the new server as its owner, takes its activation request, and `POST /activation/activate` returns the licence bound to that installation, which it installs. One installation per key — claimed before signing; the same installation again gets the same licence; another needs the operator's Reset; Revoke ends it. A licence already given cannot be taken back (an offline server is out of reach), so terms stay bounded. The installer carries a signed server bundle and WinSW (`npm run bundle:server`), used with no media to choose; the owner's password reaches only this PC's server, never the platform. No internet at install keeps the old route: a setup key, and the licence installed by hand. Needs the licence key on the admin API (B2). Supersedes D5's two installers for this case. | Decided 2026-10-26, built (backend `10dad2d`, portal, desktop); not proved: a real install from an installer carrying a signed bundle (needs MongoDB 8.0 zip and WinSW) |
| D24 | **Download, install, activate — nothing else asked** (the owner, 2026-10-27: "too much step — the client downloads the setup, installs it, activates inside the app, then works"). The installer is NSIS *one click* (no pages; per user; runs the app when done). A fresh PC with no server opens `/setup` on **Activate this laboratory**: the key, then — only once it names a laboratory — the owner's username and password, and one button. The rest is decided for the person: the server the installer carries; host or one PC from the key's licence (a setup key, which does not say, keeps the network checkbox); the standard catalogue. The **backup administrator** (B6: still required) and the **recovery passphrase** are no longer typed: `recoveryCredentials()` makes them in the main process (Crockford base32 — 80 bits for the password, 120 for the passphrase), and `server:install` returns them ONCE as the *recovery sheet*, to print or save as a PDF; the shell keeps neither, and the laboratory window does not open by itself — *Open the laboratory* waits until the sheet is printed or the owner says it was kept. Activation that did not finish (no internet then) is retried on the same screen (`server:activate`, the owner's password typed again; it skips the look-up, which refuses a key this installation already claimed). The other two answers (a PC on the laboratory's network, a laboratory online) sit under the activation and lead to the settings. | Decided and built 2026-10-27 |
| D25 | **A server PC starts its laboratory server before it opens the laboratory** (the owner, 2026-11-04: "when the exe starts, start the server first on an offline server"). On a standalone or host PC, when the server does not answer, the app looks at the `SpaceLabServer` service (`server/service-control.js`): stopped → it starts it; still starting (Windows starts it DELAYED after boot) → it waits; missing → the old "not running" page. The window says *Starting the laboratory server…* and the laboratory opens by itself once `/health` answers (up to 3 minutes). Starting a service is an administrator's right, so the installer grants the PC's interactive users (`IU`) START on this one service — start only: not stop, configure or delete (`withInteractiveStart`). An install from before asks Windows once (an encoded PowerShell script: grant, then start) and needs no prompt again. Never in the self-test. | Decided and built 2026-11-04 |
| D26 | **The server's own code ships as V8 bytecode, and runs only as released** (the owner, 2026-11-05: harder to get around the licence than editing a text file). The bundle build compiles every `.js` of ours — the lab API's `dist`, `server\`, `src\shared` — to `.jsc` with the bundle's own node.exe, leaving a two-line stub that runs it as that module (`server/bytecode-runtime.js`); the source maps leave the bundle for a symbols folder kept with the release (`tools/decode-stack.js`). Two checks against the signed manifest (`server/integrity.js`), with the signing key's public half stamped INTO the bytecode: at every API start the supervisor checks our own files and node.exe (~1,400 files, under half a second) and starts nothing that differs; and every server process refuses to load any file — a package's included — that is not in the manifest with that content, or that comes from outside the bundle. Refused → status `damaged`, the API not started again, repaired by `update.js repair` (the same release laid down again). Trade-off accepted: stack traces name a function and a byte offset (decoded with the symbols), and whoever rewrites the plain stubs or node.exe can still get through — this raises the cost from a text edit to reverse-engineering bytecode, it is not DRM. | Decided and built 2026-11-05 |
| D27 | **The desktop app updates itself from the platform, checking the publisher with our own release key** (the owner, 2026-11-10: "a place that checks for updates; put the program on the server; tell every customer through the portal's notifications"). D18 held automatic updates back because an updater that cannot check the publisher is the easiest way into every laboratory PC; this one checks it without Authenticode. The release tool (`tools/publish-release.js`) signs `latest.json` — product `space-lab-desktop`, version, the installer's name, size and SHA-256, notes — with a RELEASE key (`server/update-keys.js`, the keys that sign server bundles; the product field keeps the two kinds apart) and uploads it with the installer to the platform host; the admin API serves both as they are (`GET /desktop/latest`, `/desktop/download/:file`) and holds no key. The app (`src/main/updates.js`) offers a release only when the manifest verifies with a key it carries and the version is NEWER (an old signed release replayed is not an update); downloads only when someone says so (resuming a broken download); runs the installer only when its size and SHA-256 are the signed ones, measured again right before it runs, and only after asking in its own dialog. It looks 30 s after start and every 6 h; says so in the tray, a Windows notification (once per version) and *This PC → Updates* (bridge: `updateStatus`, `checkUpdate`, `downloadUpdate`, `installUpdate`, `onUpdate` — added to version 1, so a page checks they exist). The portal's *Desktop app* page (`desktop-releases:view`) shows what is published and, on the operator's word (`desktop-releases:create`), puts a notification in the bell of every active user of every laboratory customer working online; on a click it opens *This PC → Updates*, or the download anywhere else. Trade-offs accepted: whoever controls the platform can WITHHOLD updates (never substitute one); SmartScreen never sees the file (no mark of the web), so the release key is the only publisher check until Q7; offline laboratories get no notification (their users live on their own server) — the app's own check reaches them whenever the PC is online; the app updates, the laboratory SERVER still updates with `update.js apply` (a newer app carrying a newer server does not apply it by itself). | Decided and built 2026-11-10 |
| D28 | **WhatsApp on an offline server, as part of the licence; and new terms reach a running laboratory with no file** (the owner, 2026-11-10: "build the gateway; make it part of the package's features, and give the offline customer a place to update so a feature added starts to show"). Every bundle carries the cloud's WhatsApp gateway (`apps/whatsapp`, already in its `node_modules`; ~4 MB of its own code); the supervisor runs it (`server/whatsapp.js`) **only while the licence is usable and includes `integrations.whatsapp`** — re-read at every health check, so a licence that gains it starts the gateway within seconds and one that loses it stops it. It listens on 127.0.0.1 (`BIND_HOST`), allows no browser origin, seeds no operator and prints no password; its one caller is the lab API, with a key the supervisor generates once (`secrets.json`: `whatsappApiKey`, `whatsappWebhookSecret`, `whatsappJwtSecret`, `whatsappDbPassword` — added to an existing installation's file, never the old secrets regenerated) and the gateway provisions for itself at every start (`WA_PROVISION_*`). Its data is its own database `whatsapp` with its own MongoDB user, as its config asks — never the laboratory's, and not in the laboratory's backups: lost (a restore on another PC), the laboratory links its number again; its send log is in its own database and stays. **Terms:** the portal re-issues a licence for the server it already licensed (`POST /tenants/:id/licences/reissue`, no request), with any features ticked one by one; the lab API takes it from the platform (`POST /license/refresh` → public `POST /activation/licence`, its own signed activation request as the credential, nothing secret travelling) — by the Licence page's *Check for an update*, and by itself 2 min after start and every 12 h; installed only through `install()` and only when newer. Supersedes D14. Trade-offs accepted: ~150 MB more memory while WhatsApp runs; an offline server's lab API now calls the platform twice a day when online (a failed call is silent); a feature removed in the portal is removed at the laboratory as quietly as one added. | Decided and built 2026-11-10 |
| D29 | **A newer app updates the laboratory server it carries — asked, and run by the server already installed** (the owner, 2026-11-17, after installing 1.0.2 over a PC set up on 1.0.0 and finding the old sign-in with its service code: "will the next ones be fine?" — they would not: D27 updated the app and left the server, and with it the screens, on the version it was installed with). Supersedes D27's last trade-off. On a server PC (standalone or host), at every start the app compares the server it carries (`resources\server-media`, its signature checked now — an untrusted bundle is never offered) with the one installed (`current\manifest.json` through `server.json`), and offers only a NEWER one: a question in its own dialog (`Update now` / `Later`; started hidden with Windows, a notification instead), a tray line, and *This PC → Updates* (bridge: `serverUpdateStatus`, `updateServer`, `onServerUpdate` — added to version 1). Yes → Windows asks → the INSTALLED server's `update.js apply --bundle=<carried> --out --log` runs elevated (`src/main/server-update.js`): the elevated code is the copy in Program Files, never the media in the user's own folder, and `installVersion` checks every file of its own COPY before anything stops, so media altered after it was offered is refused. Meanwhile the window shows a page saying so, the service is started by nothing else and the connection probe is quiet; afterwards the laboratory opens again on the new screens and the app says how it went (kept / rolled back / failed, failures also to the error reports). `--out` is new in 1.1.1: an older updater writes nothing and aborts at exit even after a good update (`server/local-http.js`), so then the version installed afterwards decides. Not automatic: the update stops the laboratory (and on a host, every PC paired with it) for about a minute, and needs Windows' consent — the per-user installer has no administrator rights to do it silently, and an always-elevated updater would be a wider door than one question. LAN clients have no server and nothing to do. | Decided and built 2026-11-17 |
| D30 | **An offline server takes the PLATFORM LIBRARY from the platform: at activation, and by a button** (the owner, 2026-11-17: "the offline server takes the library from the platform online; it takes it at activation" — after an offline laboratory's report-design import said the platform had no designs, and its catalogue turned out to be the shipped seed, not the curated one). The library — catalogue template (categories, profiles, master parameters, tests, their parameter rows) and report designs and letterheads, `PLATFORM_LIBRARY_COLLECTIONS` — is what a cloud laboratory reads directly from the platform's database; an offline server had only its own seed of it, and no design at all. The admin API serves it whole to a server the platform LICENSED (`POST /activation/library`, the signed activation request as credential, `have` → `current` with nothing sent), as canonical EJSON. The lab API (`offline/library`) writes it into the same collections of its own database in ONE transaction and re-points the laboratory's records (`templateRef`, six collections, `LIBRARY_REFERENCES`) from the previous copy to the same CODE in the new — the template's ids are random per database, its codes are not — so the catalogue import, *Platform updates* and the design library then work unchanged. It never rewrites the laboratory's own catalogue, except at ACTIVATION (`fresh`, asked by the desktop app right after the licence): a laboratory with no visit and no test of its own is replaced by the platform's whole catalogue — it starts on what its supplier curated. Later additions arrive by *Update the library from the platform* (catalogue import and design library, offline only — the line is not drawn in the cloud, where the route is 404). Not automatic on a timer: the owner asked for activation, and a library change is the laboratory's to take, like the reference updates. A server installed without internet keeps the seed until it is online. | Decided and built 2026-11-17 |
| D31 | **Each PC chooses a printer per kind of job, and those jobs print with no dialog** (the owner, 2026-11-22: "a page for the printing settings, instead of being asked to choose the printer every time — a page where I set my printers"). A browser cannot print without its dialog, whatever a page asks; the lab window can, through `webContents.print({ silent, deviceName })`. So the PC keeps, in its own settings, one printer per KIND — `report` (the results report) and `labels` (the tube labels) — as `preferences.printers` (`''` = the dialog; no schema bump: a file without it reads as "none chosen"), set on *This PC → Printing* in the lab app. The job is the lab's own print pipeline unchanged: `@space/core-print` lays it out and shows it for print, then — for a job that says its `kind`, in an app that provides `PRINT_DISPATCHER` — hands it to the dispatcher instead of `window.print()`; the lab app's (`core/desktop/desktop-printing.ts`) calls `spaceDesktop.print`, and the main process (`print:job`, lab window only) prints THAT window on the kind's printer, at the paper the job's `@page` asked for (`printing.js`: `A4`, or `50mm 25mm` in microns). Anything else is the dialog, as before: no printer chosen, a printer chosen that is not installed any more (the page is told which), a printer that refused the job, a kind the shell does not know, a job with no kind (the designer's preview, the recovery sheet), a browser, a shell from before (`canPrint()`). A printer's name is not a secret, and nothing is fetched or opened to print: the lab window prints itself. | Decided and built 2026-11-22 |
| D32 | **A server update may be LIGHT: the release's own signed manifest, carrying only the files that changed — and nothing about trust moves** (the owner, 2026-11-23: "an option for Node and the database instead of installing them each time for nothing" — "start, but above all it must not touch the program's protection"). Of a release's ~354 MB, Node (85 MB), MongoDB (99 MB) and the API's modules (~210 MB with its build) seldom change; 1.1.7 over 1.1.6 changed 1,360 files, 10.2 MB. `tools/light-bundle.js --full --base --out` copies the release's `manifest.json` + `manifest.sig` byte for byte (nothing is re-signed) and the files whose hash differs from the base release. The server assembles the version (`versions.js fillFromInstalled`, in `installVersion` and `relayVersion`): the light bundle's files, then each one it leaves out from a version installed in its OWN install root — the running one first, then the previous, then any other — used only if that file's BYTES, read now, hash to the signed value (never on another manifest's word); the folder is then verified in full exactly as before (no file missing, none changed, none extra), and only then named. A file found nowhere refuses the update (`needs-full`) before anything stops. Unchanged on purpose: the signature is the only trust anchor; the elevated code is the installed updater (D29); first installs and USB media verify every file, so a light bundle can never install a server; integrity.js checks the assembled version like any other. A server whose updater predates this refuses a light bundle (a file is missing) — safe, but only a full release updates it: every manifest from the first release that assembles says so (`assembles: 1`, signed), and the app offers a light server only where `canApply` (the running manifest assembles, and every left-out file is in the running or previous manifest with that hash) — else `needsFull` on *This PC → Updates*: "needs the full installer". Not done: sharing the files between the two versions kept on disk (hard links) — Windows cannot delete one name of a running executable, so pruning the old version would fail while the new one runs from the same mongod.exe; the saving (~350 MB of disk) was not worth that. | Decided and built 2026-11-23; the first release that assembles must ship FULL. 2026-11-24: a light bundle ALWAYS carries `server/install.js` (`ALWAYS_CARRIED` in tools/light-bundle.js) — the app recognises the server in its installer by it (`findBundle`); 1.0.11-light and 1.0.12-light left it out (unchanged), so This PC → Updates called the server up to date. Fixed from 1.0.13-light; `test/light-update.test.js` pins it |
| D33 | **An analyser’s network is checked against the PC that holds it, and set up with one button — the app reads the PC, and adds only what is missing** (the owner, 2026-11-24: "connecting a device on a network confused me a lot, problems in the firewall and so on — I want something inside the device settings that makes the firewall commands from what I write: device IP and gateway, LIS IP, protocol and port; it shows what I should set, and a button that does it for the computer in one press"). The analyser keeps `tcp.deviceIp`, `deviceMask`, `deviceGateway` and `lisIp` (optional IPv4; the connector reads none of them — it listens on `port` or dials `host`, which the form keeps equal to `deviceIp` in client role). The analyser form shows what to type into the analyser, and in the desktop app checks THIS PC through the bridge (`analyserNetwork`, `setUpAnalyserNetwork`; `src/main/analyser-network.js`): read unelevated — adapters and their addresses and network type by the NetTCPIP cmdlets, the firewall through its COM interface `HNetCfg.FwPolicy2` (language-neutral, and readable by a standard user, where `Get-NetFirewallRule` returns NO rules and netsh prints translated text). Three lines: the LIS IP on an adapter; the firewall on THAT adapter’s network type (an analyser’s network has no internet, so Windows makes it Public) — a BLOCK rule covering the port beats any allow, then any allow rule covering the port, the analyser’s address and this app (or no app) counts whatever its name (the laboratory that asked had let its Finecare in by hand, “Finecare LIS 8004”); and the connector’s line for the analyser, live. The button: the PC read again in the main process (never the page’s word), the work listed in the shell’s own dialog, then ONE elevated PowerShell script (UAC): `Space Lab Analyser (TCP <port>)` inbound from the analyser’s address only, any profile, replaced whole; this app’s OWN block rules (what Windows’ “allow this app” prompt makes for the unticked network types) switched off, never deleted, and another program’s named and never touched; the LIS IP ADDED to the adapter the person picked (`New-NetIPAddress`, no gateway, nothing removed — beside a DHCP lease, as on the PC this was written on). Refused before anything asks: a public address, a port under 1024, the PC already on the analyser’s network under another address (the page offers that one as the LIS IP instead). Everything in the script is validated and quoted; it runs through the same `runElevated` as the shell’s other administrator work, so a PC with only a connector (no server) can do it too. | Built 2026-11-24; `test/analyser-network.test.js` 12/12 (and read on the laboratory’s own PC: address on Ethernet, firewall by “Finecare LIS 8004”, nothing to do), lab `analyser-network-panel.spec.ts` 7/7, instruments smoke 59/59, server `instrument-network.validation.spec.ts` 3/3. Not yet driven elevated on a clean PC |
| D34 | **Backups on the laboratory's schedule, to its other places, and brought back from This PC** (the owner, 2026-11-26: "backups to Google Drive, or an option called Backups where the time is set — how often — and the place: Google Drive, a flash, a certain disk; and a place to restore the backup; and do the fix too"). A backup is DUE when a scheduled time passed since the last good one, not only at 02:30, so a PC switched off at night is backed up at its next start (before, it had none at all). The schedule: `every` 6h / 12h / daily / weekly from `time` (+ `weekday`), and `keep`. `destinations` (≤ 5): folders on this PC's drives (a USB stick found again under another letter by its marker) and the laboratory's own Google Drive (`drive.file` scope, the refresh token in `secrets\backup-drive.json`, the OAuth client served by the platform's `GET /desktop/google-drive`). Changed by the installed admin.js, elevated; brought back by restore.js `bring-back` in one elevated step. | Built 2026-11-26 (see *Backups* below) |
| D35 | **Two channels: the download is always FULL, the update may be LIGHT** (the owner, 2026-11-29: "a link to update and a link to download — I sent two customers the version on the portal, so nothing may break"). The platform serves `latest.json` exactly as before — the download link (`/desktop/download/latest`) and the update every app since 1.0.1 checks — and beside it `update.json` (`/desktop/update`, `/desktop/download/update`): an installer carrying a LIGHT server (D32), its manifest signed with `light: { serverVersion, serverBase }`. Each channel holds only its own kind, checked three times: the release tool refuses a light installer on `latest`, a full one on `update`, and a light one whose left-out files the base does not have as signed (it reads the carried server from `win-unpacked`); the admin API serves a light manifest found on `latest` as broken (`light-on-latest`); the app refuses one too. Apps from 1.0.15 read both and take the light one only where its server can be assembled — this PC's server IS the base, or the PC has none (`chooseRelease`) — else the full one; 1.0.14 never reads `update`, so its laboratories get the update LINK by hand. A light installer on a PC with no server installs the app and says plainly that installing a laboratory needs the full one (`light-media`, with its link) instead of failing on a missing file. | Decided and built 2026-11-29; no light release published yet |
| D36 | **A licence is bound to its PC; a laboratory cancels it online before it moves** (the owner, 2026-11-29: "something that protects against copying" — a key Reset on request could be for a friend, and a data folder copied whole was the same licensed server). The server names its PC in every activation request (`machine`: a hash of the board's SMBIOS UUID and Windows' MachineGuid, `offline/license/machine-id.ts`, signed with the rest — every request schema must let it through), the platform puts it in `binding.machine`, and on any other PC the licence is `other-machine`: read-only. Licences from before are bound on the server's first online check (the first PC claims the installation; the same terms issued again bound); a copy asking later — or an older server asking for a bound licence — is refused and counted (`offline_licence_sightings`), and a copy still on an unbound licence is read-only once the platform says so (`machine-conflict`). *Cancel the licence on this PC* (Licence page, typed code, online only: `POST /license/release` → `/activation/release`) makes the server read-only for good (`release`: every licence issued before it is `released`; one issued after — the key activated again — works); the portal's *Licence alerts* shows it with the key's Reset. Servers before 1.1.12 send no PC and are answered exactly as before. Not stopped: an administrator changing the code or faking both ids, and a data folder copied before cancelling and restored on the same PC — both end at the licence's end date, which the platform no longer moves, so licences carry one. | Decided and built 2026-11-29; ships with server 1.1.12 |
| D38 | **Space Link: an offline laboratory reached from phones, branches and home through the platform's relay, with no fixed IP and nothing set on its router** (the owner, 2026-11-26: «هنطور تقنيه شبه كلاروس لينك»; 2026-12-02: «ابنيه طريقه وفي المستقبل لما المشتركين يكترو نحطه علي سيرفر لوحده» — build it the simple way now, on its own server once there are more subscribers). The laboratory's server DIALS OUT to `link.spacea.dev` (backend `apps/link`) and keeps that connection; each laboratory is `https://<code>.link.spacea.dev`. A device gets in only once LINKED with a one-time code from *This PC → Space Link* (60 bits, ten minutes, five tries, ten attempts a minute), then signs in as anyone. Off until the laboratory switches it on (elevated), and runs only while its licence has `integrations.link` — since 2026-12-04 a YEARLY SUBSCRIPTION OF ITS OWN (the owner: «مش عايزه يستخدمها، عايزها اشتراك سنوي»; never in a package; WhatsApp is never a subscription — «انا عايز الواتس شغال مش باشتراك» — every licence has it): the licence carries its last day (`featureEnds`), the portal's licence form has its own box and day and starts it OFF, and the relay refuses and closes the tunnel after that day on every server, old ones too. Simple first: TLS ends at the platform's nginx, so the platform's server is where phone and laboratory meet (as a cloud laboratory's data lives there); the relay keeps and logs nothing. | Built 2026-12-02; not deployed (see *Space Link* below) |
| D37 | **An online laboratory keeps working when its internet is cut: one PC of each branch holds a copy, the branch works on it while the cloud cannot be reached, and the copy sends what was done when it can** (the owner, 2026-12-01: "offline support for those subscribed online, on the desktop — the program works completely normally and saves the data locally until the internet returns, then it is synced; what the program needs, like the report designs, is saved the first time, and any change to the prices and so on updates it — so that a branch whose internet is cut does not stop entirely"). The cloud stays the truth: while it answers, every PC works on it exactly as today and the copy follows it; only when it does not does the branch move to the copy, and back once the copy's work is sent. The copy runs the same lab app and API build (D1) as an offline server, so every rule the cloud applies is applied offline too. See *Working without internet* below. | Steps 1–3 built 2026-12-02 (`test/branch-copy.e2e.js` in the backend, the branch's other PCs through the real gateway included); 2026-12-03 the analysers to the copy, the week's lease and one copy per branch; not released; step 4's WhatsApp and portal view open |

| D39 | **The laboratory's data on another drive than Windows', and found again after Windows is reinstalled** (the owner, 2026-12-07: «انا عايز البرنامج يختار مكان التثبيت مثلا علي D» — after asking what happens when a customer's Windows breaks). Only the DATA folder moves — database, uploads, backups, licence, installation key, paired PCs, WhatsApp all live under it — the program stays in `C:\Program Files`, since a reinstall replaces it anyway. The setup offers the PC's local NTFS drives (never a USB disk) and picks the other one with the most room (≥ 20 GB) → `<X>:\SpaceLab\server`; Windows' drive keeps the classic folder. `install.js` records the choice (`%ProgramData%\SpaceLab\data-location.json`, read by every script), writes it into the service definition, and cuts what the folder would inherit from the drive's root. A drive that already HOLDS a laboratory is CONTINUED (`install.js --existing` → `setup.js --existing`): the program set up over the folder as it is, nothing of the laboratory made again, no recovery sheet — the first one still opens its backups. On a reinstalled Windows the licence reads `other-machine` (D36, on purpose: a folder carried to another PC looks the same): the supplier resets the key and the setup activates it. | Built 2026-12-07 (see *The data on another drive* below); not released |
| D40 | **An offline laboratory's BRANCHES each run their own server, always on its own, syncing with the main server in the background through Space Link — every branch server licensed by the platform** (the owner, 2026-12-11: «انا عايز الفرع يبقي مستقل يعني المزامنه تحصل في الخلفيه وتبقي معروفه ان البيانات دي تبع فرع كذا وعايز اتحكم في عدد الفروع مش عايز حد يتحايل علي النظام» … «هيدفعو علي كل نسخه اشتراك سبيسلينك» … «يكمل شغال من غير مزامنة لانه دافع تمن النسخه»). The D37 machinery, with the laboratory's MAIN offline server as the hub (`hubRole()` = `main`) and a branch server as a copy that never stops working: it takes the laboratory once, then sends its day's work and takes everyone else's every few seconds. Everything it registers is its branch's (forced server-side) and every code it gives carries the branch's code (`V-MAADI-00012`, its own sequence), so two servers numbering apart never collide. The catalogue, prices, users and settings are the main's while it syncs (402 `errors.branch: 'main-only'`). Its licence is its own — edition `offline-branch`, signed by the PLATFORM (never the main: its key sits on the customer's PC), bound to its installation and PC, with Space Link's last day; the main takes a branch only with such a licence and checks it again at every call; the platform issues no more than the main licence's `branches`, and the main holds to the same count; one server per branch (a new one REPLACES the old). When its Space Link ends the branch works ON ITS OWN — everything writable, nothing synced — because the server is paid for; renewed, it sends its day's work, a row it MADE elsewhere (a test) is taken by the main, and anything else it changed is kept on the main for a person (`copy_conflicts`, `kind: 'own'`) with the main's in force on the branch again. | Engine, platform licences and the transport over Space Link built 2026-12-11 (`test/offline-branch.e2e.js` on three real servers and the desktop's own Space Link site); the desktop setup (`install.js --branch-of`, licensed from its own PC), its steps in the setup window and *This PC → Branch*, and the relay's refusal of a branch licence built 2026-12-12. Not released |

### Why not Windows 7 or 32-bit (D2)

Each layer rules them out on its own:

- **Electron** dropped Windows 7/8/8.1 in v23 (2023). Electron 44 publishes Windows builds for
  x64 and arm64 only; 43 is the last line with 32-bit builds and leaves support when two more
  majors ship.
- **The lab UI** is styled with Tailwind 4, which targets Chromium 111+ (its palette is
  `oklch()`); the last Electron that runs on Windows 7 is Chromium 108.
- **MongoDB** has had no 32-bit build since 3.4, and its 7.x/8.x support list for Windows names
  Windows 11 and Windows Server only. Windows 10 runs it but is outside that list — which is why
  server PCs should be Windows 11 or Windows Server. 5.0+ also requires an AVX-capable CPU.
- **Node.js** has had no 32-bit Windows build since v23.

## Branch servers (D40)

An offline laboratory with branches in other places — customers who refuse the cloud — gets one server
per branch. Each works on its own at every moment (no internet needed between them for the day's work)
and syncs with the laboratory's MAIN server in the background.

**Who is who.** `hubRole()` (`apps/lab/src/copy/copy-format.ts`): an offline server with neither
`COPY_CLOUD_URL` nor `BRANCH_MAIN_URL` is a `main` — it serves the D37 feed and `/branch-copy-sync/*` for its
branches; a server with `BRANCH_MAIN_URL` (plus `BRANCH_TENANT_ID` / `_CODE` / `_NAME`) is a branch
(`apps/lab/src/offline/branch`). Both need MongoDB as a replica set (change streams with pre- and post-images).

**The licence is the count.** A branch server holds an `offline-branch` licence the PLATFORM signed for its
installation and PC, carrying Space Link's last day (`featureEnds["integrations.link"]`, required). The main
registers a branch (`POST /branch-copies`, a person with `branch_copies:create`, the branch server's signed
request, its licence and one of the main's branches) only with such a licence — not the main's own, not a
standalone's, not another server's, not one whose Space Link ended (`libs/common/src/license/branch-licence.ts`)
— and verifies the newest one at every hello: past its Space Link, 403 `link-ended`. The platform issues no
more branch licences (or unused branch keys) than the main licence's `branches` (`apps/admin/src/modules/licences/branch-servers.ts`),
and the main refuses one more registered server past the same number (409 `errors.copy: 'branches'`). A
server for a branch that already has one replaces it (`revokeReason: 'replaced'`): the old one sends what is
left and takes nothing new (402 `errors.branch: 'removed'`). Why the platform and not the main: the main's
key is on the customer's PC, and a key there could license branches for nothing.

**Working.** The first sync takes the laboratory whole (nothing may be written before: 402 `new`). From then
on `BranchLocalChanges` watches the branch's own database and lists every row of the day's work it changes
(`BRANCH_PUSHED` = D37's `PUSHED` + `daily_closings`) with the version it started from; the sync notes each
version it is about to write first (`offline_branch_applied`), so the main's rows never go back as an echo. A
round SENDS first (a row taken only where the main's is still the one the branch started from; otherwise both
kept on the main for a person, the main's in force, and the branch takes the main's), then TAKES the feed —
never over a change of its own not sent yet. Visits, expenses and closings are the server's branch whatever
was sent (`setServerBranch`), and every code it gives is `<prefix>-<BRANCH>-<n>` from `offline_branch_counters`,
started past the highest such code already there.

**On its own.** Past its Space Link the branch syncs nothing and writes everything (the write gate lets all
through). While on its own, its watcher also lists what a person changed outside the day's work, marked `own`
(`ownChangeSent`: never the platform library, the code sequences, nor a sign-in's `lastLoginAt`). Renewed, it
sends them: a row it MADE is taken (the visits it sent may name it) — except users, roles, branches and the
laboratory itself, which wait for a person — and anything it changed or deleted is kept in `copy_conflicts`
with `kind: 'own'`, the main's in force on the branch again. Never on a branch, even on its own: taking the
platform's library and moving the laboratory to the cloud (`NEVER_ON_BRANCH`).

**Through Space Link.** A branch server reaches its main at `https://<code>.link.spacea.dev/api` and is LINKED there
exactly as a phone is (D38): a one-time code from the main's *This PC → Space Link*, typed on the branch's This PC
(`POST /branch/link`), and the `space_link` credential the site answers is sent with every call afterwards — nothing
new is opened on the internet, the branch counts among the main's linked devices, and removed there it is told
`not-linked`. Both servers pay their Space Link: the relay refuses the main's tunnel past its own end too.

**The relay never carries a branch's tunnel.** A branch licence names the main's laboratory code and includes
Space Link, so a tunnel opened under it would take the main's address at the relay: `admitTunnel` refuses
`edition: 'offline-branch'` (`reason: 'branch'`), and the supervisor never dials one (`linkOffReason()` →
`branch`, worded on *This PC → Space Link*).

**Installed from the desktop app** (2026-12-12). The setup window identifies the branch's ACTIVATION key online;
its edition `offline-branch` takes `installBranchServer` (`src/main/main.js`): `install.js --branch-of=<main api>`
(`https://<code>.link.spacea.dev/api`, `branchMainApi()` in `src/shared/platform.js`; `SPACE_LAB_BRANCH_MAIN` in
development) with the laboratory's id, code and names, `--lan` — its own PCs pair with it as with a host, as many as
its licence allows — and no owner: `setupBranch` (`server/setup.js`) makes only the backup passphrase (shown once,
as the branch's recovery sheet), the installation key, the secrets and the MongoDB replica set, and writes
`config.branch` (`server/branch.js`), which the supervisor turns into `BRANCH_*`. Profile `host`. A server with no
users cannot be signed in to, so it is LICENSED FROM ITS OWN PC: `activateBranch` (`src/main/activation.js`) waits
for `GET /branch`, takes `GET /branch/activation-request`, has the platform sign it, and installs the answer with
`POST /branch/license` (both refused to anything but this PC). Before its first snapshot its `/health` answers 503
— still an answer, so the supervisor does not restart it.

Change-stream pre-images need `collMod`, which the API's readWrite user may not run: the SUPERVISOR, as root,
turns them on at start for `BRANCH_PUSHED`, and at each health check for whatever `/health` lists in
`branch.preImagesWanted` (a collection a person made while on its own).

**Its steps** are the lab app's `shared/branch-server/branch-server-panel.ts`, shown by the setup window right after
installing (`modules/setup/setup-branch.ts`, with the passphrase sheet; the shell opens that window again while the
server does not hold the laboratory) and by *This PC → Branch*: its licence (the key again), linked with the main's
Space Link (a code from the main's *This PC → Space Link*), the main owner's account lists the main's branches and
registers it as the one chosen (used once, never kept), then the first sync — through the `branch:*` channels
(`branchStatus`, `activateBranch`, `linkBranch`, `mainBranches`, `registerBranch`, `syncBranch`, on the settings
and the lab bridges). On the main, *Branch servers* (`/branch-servers`) lists them and their conflicts — D37's
*Working without internet* page with `data.branchServers`. Over every screen of a branch server, a banner says what
a person must know (main unreachable and N changes waiting, on its own, not linked, licence, removed).

Later: an alert in the portal when an online laboratory's copy (D37) works alone while its branch registers online
in the same hours.

## Desktop configuration (`src/main/config/`)

`schema.js` is pure (shape, migration, validation); `store.js` does the disk.

- **Shape (version 2):** `deployment { profile, cloudUrl }`, `connector { serverUrl, key }`,
  `preferences { language, openAtLogin, startHidden }`. Version 1 (the flat
  `{ mode, appUrl, … }`) is migrated on read: `offline` → `standalone`; `online` with no address
  → not set up.
- **Profiles:** `online` and `standalone` run today. `host` and `client` are known names that
  this version refuses (`profile-unavailable`), so a file written by a later version is never
  misread. A newer `schemaVersion` is set aside, not overwritten.
- **Three parts, three ways to change.** Preferences and the connector save freely. The
  deployment changes only through `changeDeployment()`, which the `settings:save` handler calls
  after `confirmDeploymentChange()` — a native dialog of the main process — unless the PC is
  being set up for the first time. A refused change leaves the old deployment in place.
- **Validation:** addresses are http(s) only and never carry a user name or password. The
  installed app (`app.isPackaged`) requires HTTPS for anything that leaves the PC; plain HTTP
  to loopback is always allowed. A part with a problem is reported (the settings window shows it)
  but never rewritten, and does not block saving another part. With a deployment problem, nothing
  opens but the settings; with a connector-address problem, the connector stays "not set up".
- **Durability and recovery:** written to a temporary file, flushed, then renamed; the previous
  good file is kept as `settings.json.bak`. An unreadable file is copied aside as
  `settings.unreadable-<time>.json`; the backup is restored, or else the app starts as a fresh
  install, and the settings window says which (`recovery`).
- **Secrets:** the connector key is encrypted with the Windows keychain (`safeStorage`) and
  leaves the main process only as "a key ending in …" (`redact()`).

## API deployment profile (`D:\Back-End\space-sass`)

`DEPLOYMENT_PROFILE=cloud|offline` (default `cloud`) and `BIND_HOST`, in
`libs/common/src/config/deployment.config.ts`. A misspelt profile stops the boot. `offline`
listens on `127.0.0.1` unless `BIND_HOST` says otherwise; `cloud` keeps listening on every
interface. The lab API also closes cleanly on a stop signal (`enableShutdownHooks`).

## The shell's security boundary (Phase 2)

| Rule | Where | Proved by |
|---|---|---|
| The lab window shows its laboratory's origin only, compared exactly — never as a text prefix | `security/url-policy.js`, `guardContents()` | unit tests; self-test (navigation, look-alike origin) |
| Links elsewhere go to the system; only `https`, `http`, `mailto`, `tel` are handed over | `mayOpenExternally()` | unit tests; self-test (`file:`, `ms-settings:`) |
| Windows the page opens: its own pages, blobs and blank pages only, under the same rules | `setWindowOpenHandler`, `did-create-window` | self-test (child window) |
| A redirect off the origin is stopped and explained | `will-redirect` → `unreachablePage({ reason: 'redirected' })` | unit test |
| Permissions: clipboard-write and full screen, for the laboratory's origin; no devices | `hardenSession()` | self-test (location, notifications, camera) |
| Only the settings page's main frame gets IPC answers — the app's own pages, `space-lab://app` (D22) | `isFromPage()` + `appOriginOf()` via `answer()` | unit tests (any route; a frame, another window, look-alike hosts refused — proved sensitive); self-test (preload in another page) |
| The settings page is the lab build bundled with the app, and connects to nothing but itself | `serveAppPages(bundledLabBuild)`, CSP `connect-src 'self'` with no API | self-test (it renders `/setup`; a fetch out raises a `connect-src` violation — proved sensitive by dropping the header) |
| The lab page's bridge (D21) answers only the lab window's main frame at the laboratory's exact origin | `isFromLab()` via `answer(…, { lab: true })` | unit tests (frame, child window, look-alikes, no origin); self-test (answers the lab; refused once the window shows another page; a child window has none) |
| No secret reaches the lab page: never the key; a temporary password or pairing code is shown by the main process | `showSecret()` | self-test (stand-in `accounts.js`; proved sensitive by handing the password back) |
| A change of where the analysers' results go asks first, in a main-process dialog | `connector:save` → `confirmResultsServer()` | — |
| Installing the server is the settings window's alone | `lab-preload.js` has no install call; `server:install*` are not answered to the lab | self-test |
| Pages the main process writes carry no script (CSP `default-src 'none'`) | `pages.js` | unit tests |
| No DevTools in the installed app | `webPreferences({ packaged })`, menu | packaged self-test |
| Fuses: no RunAsNode, NODE_OPTIONS or `--inspect`; asar-only, integrity-checked; no `file://` extras | `build.electronFuses` | `npm run fuses`; packaged run with `ELECTRON_RUN_AS_NODE=1` |
| An unreadable connector queue is copied aside, never overwritten; writes are flushed | `connector/queue.js` | unit tests |

The lab app's own Content-Security-Policy came with Phase 3, for the bundled build (below). The
cloud's is nginx's to send, and is still to be added there.

## The offline runtime (Phase 3)

### The API in the offline profile (`D:\Back-End\space-sass`)

`DEPLOYMENT_PROFILE=offline` makes the same `apps/lab` build run as **one process with no Redis**
(`singleProcess()`), chosen when each module's file loads — `apps/lab/src/load-env.ts` reads
`.env` before anything else so a profile kept there is seen:

| Cloud | Offline | Where |
|---|---|---|
| RBAC permission cache in Redis | in a `Map` in the process | `libs/cache` (`CacheStore`) |
| BullMQ queues; jobs in `apps/worker` | the same `@InjectQueue` tokens answered by a queue kept in MongoDB (`local_jobs`), run in-process by the worker's own processors | `libs/queue/src/local`, `apps/lab/src/offline/local-worker.module.ts` |
| socket.io Redis adapter + emitter | socket.io's in-memory adapter; emits go straight through the gateway | `libs/socket` |
| CORS reflects any origin | only `CORS_ORIGINS` (default `http://127.0.0.1:4310`) | `deployment.config.ts` |
| listens everywhere | `127.0.0.1` | `BIND_HOST` |
| — | `GET /health`: replica-set primary, one laboratory, disk | `apps/lab/src/offline/offline.module.ts` |
| — | refuses to start on a database holding more than one laboratory | `SingleLab` |

The local queue keeps BullMQ's contract: JSON-text job data, attempts and backoff, one job at a
time per queue, and a job cut off by a restart counts as an attempt — an export (two attempts)
runs again, a bulk import (one) is failed rather than run twice. The worker's subscription sweep
does not run offline: a laboratory there has a licence (Phase 5).

**Setting a laboratory up:** `apps/lab/src/offline/init.ts` (built to `…/offline/init.js`)
creates the one laboratory with the `_id` reserved for it (D13) through the same seed the
development setup uses. Safe to repeat; refuses to make a server into a second laboratory. The
owner's password comes from `OFFLINE_OWNER_PASSWORD`, never the command line.

**Backups:** `apps/lab/src/offline/backup/` — one encrypted file per backup:

- Every collection read at one point in time (a snapshot session), documents as canonical
  Extended JSON so every BSON type comes back as itself; the uploaded files beside them.
- Encrypted to the laboratory's backup PUBLIC key (X25519 → HKDF-SHA256 → AES-256-GCM). The
  server makes backups unattended and cannot read them. The private key is sealed with the
  RECOVERY PASSPHRASE (scrypt) and travels inside every backup: a backup and the passphrase are
  enough on a new PC. Losing the passphrase loses every backup — the setup says so.
- A restore goes into a NEW database and an empty folder, never over the live ones, and checks
  every collection's count and digest (order-independent SHA-256 sum) against the backup's own
  record before it reports success; anything wrong — a wrong passphrase, one altered byte, a
  digest that disagrees — drops what it wrote. `verify` is the same restore into a scratch
  database, removed afterwards.

### The server on the PC (`desktop/server/`)

Plain Node, no new dependency; MongoDB's driver comes from the server bundle.

| | |
|---|---|
| `setup.js` | Once, from the installer: `server.json`, secrets, MongoDB's replica set and users, the laboratory (`offline/init.js`), the backup key. Every step safe to repeat. |
| `main.js` | What the Windows service runs (`winsw/SpaceLabServer.xml`). |
| `supervisor.js` | Keeps MongoDB and the API alive — restart with growing pauses, an API that stops answering `/health` three times is restarted, a "degraded" one is not; a backup every night with the oldest pruned; `status.json` for the desktop app. Stops in order: the API over IPC (Windows has no signal to send it), MongoDB by command. |
| `mongo.js` | MongoDB as a single-node replica set on `127.0.0.1:27117` with authentication: the API signs in as `lab` (readWrite on its database only); `root` is the server's, for setup, backups and shutdown. |
| `secrets.js` | JWT secret, both MongoDB passwords and the replica-set key, generated on the PC and restricted to the service account, SYSTEM and Administrators. Never regenerated. |

Data lives in `%ProgramData%\SpaceLab\server` (`db`, `uploads`, `exports`, `backups`, `logs`,
`secrets`), never beside the program, so an update replaces the program only.

### The desktop app, standalone

- The bundled lab is served on `127.0.0.1:4310` **exactly** — the origin the API allows and the one
  every saved session lives under. A busy port is explained in the window, never worked around.
- Every page carries a Content-Security-Policy: scripts from the build only, plus by hash the inline
  handlers the build itself writes (computed from the served `index.html`, so a rebuild cannot
  break it unnoticed); connections to itself and the API only; no plugins, no framing.
- Before opening, the app checks the server answers; if not, the window says the server is not
  running instead of showing a lab that fails at every click.
- The settings window shows the server's state, restarts, last backup and free disk
  (`status.json`).

### Proved (Phase 3)

| Check | Result |
|---|---|
| `visit-lifecycle.e2e.js` (46: patients, transactional visits/items/invoices, samples, references, critical alerts, verification, payments, report) on the offline profile, Redis on a closed port | 46/46; no Redis connection attempted |
| `offline-runtime.e2e.js` (15: health, CORS allow-list, tokens of the wrong kind, socket delivery, notification and export jobs in-process, download) | 15/15 |
| Backup → verify → restore into a new database; wrong passphrase; one altered byte; restoring over an existing database | all as designed; restored copy identical (counts, indexes, file bytes); nothing left behind on failure |
| `desktop/test/server.test.js`, live: setup twice, supervised start, API killed, MongoDB killed, backup, orderly stop, start again | passes (~107 s) |
| Electron self-test with the server on this PC: the bundled lab boots under its CSP, a person signs in through the real form, pages open by address, no CSP violation | passes; the CSP checks fail when the handler hash is removed |

**Not yet proved:** the Windows service registration (needs the installer — Phase 7); print, PDF,
Excel download and the report designer under the CSP (the policy allows what they use — inline
styles, `blob:` and `data:` images, `blob:` frames — but no test drives them yet); MongoDB 8.0 (the
tests ran on the 5.0 installed here; production offline servers are to run 8.0, D12).

The host gateway, which serves the lab to other PCs over TLS, is Phase 4: a standalone PC needs
none, since its API never leaves 127.0.0.1.

## LAN host and clients (Phase 4)

A **host** is a standalone server set up with `setup.js --lan`: the same services, plus the
**gateway** — the only part of the server on the network.

| | |
|---|---|
| `server/gateway.js` | HTTPS on the host's port (8443 by default). Serves the lab build at `/`, proxies `/api/` (prefix stripped) and `/socket.io/` (WebSocket upgrades joined) to the API on 127.0.0.1 — the cloud's nginx layout, so the lab app runs unchanged (its API address keeps the port: Phase 2). Every request needs a paired device's credential except `/host/hello` and `/host/pairing/claim`; an unpaired PC gets a page saying so. The lab's CSP with `connect-src 'self'`. Pairing attempts limited to 10 a minute. |
| `server/cert.js` | A self-signed ECDSA P-256 certificate, made on the host. Node cannot make certificates, so the DER is written here — and read back and verified by Node's own parser before use. Re-issued from the same key at every start (new addresses, same pin). |
| `server/pairing.js` | One-time codes (12 Crockford characters = 60 bits, ten minutes, five tries) and paired devices (only the token's hash is kept). Both sides prove the code over the certificate fingerprint **they** see, so a machine in the middle fails and a fake host is never pinned. |
| `server/pairing-client.js` | The client's half, used by the desktop app's main process. |
| `server/admin.js` | `pair`, `devices`, `revoke` — needs administrator rights: the pairing store lives with the secrets. The desktop app on the host runs it elevated (Windows asks). `lan` (1.1.3 on) makes a server installed for ONE PC the network's — the gateway on (`labRoot` through `current`), its port let in on private networks, the service restarted — and nothing else: no password, no database. Refused under a licence that is not `offline-host` and usable (the gateway would let no PC pair). Before it, a laboratory that added a PC had to remove and reinstall its server: `setup --lan` starts its own MongoDB on the running server's data. The app offers it on *This PC* (`host:serve-network`, bridge `serveNetwork`) and makes the PC a host when it succeeds. |
| `setup.js --lan` | Turns the gateway on and adds a Windows Firewall rule for its port, on **private** networks only, for the server's Node only. |

Pairings are written to the laboratory's own audit log (`module: connected_devices`, `create` /
`soft_delete`) — the API trusts `X-Forwarded-For` from loopback only (offline profile), so the
audit trail records the client PC's address, not the gateway's. Refused attempts are in the
server's log.

**The desktop app as a client** (`profile: 'client'`): pairs from the settings window (asking first
when it already shows a laboratory), pins the server's key — Chromium's certificate check accepts
that key and refuses any other for the server's name (`security/pinning.js`), while every other site
keeps Chromium's own verification — and keeps the device token encrypted with the Windows keychain.
The token reaches the gateway as an HttpOnly, Secure cookie only that origin gets, and from the
connector as a header over `net.fetch` (Chromium's network stack, so the pin holds there too).
**A client never needs MongoDB, and never falls back:** a server it cannot reach is shown as
unreachable.

**The desktop app as the host** (`profile: 'host'`) opens the lab locally like standalone, and
shows the paired PCs (from `status.json`: names and dates, never tokens) with "Pair a new PC" and
"Remove".

### Proved (Phase 4)

| Check | Result |
|---|---|
| `desktop/test/gateway.test.js` (16): the certificate (parse, verify, SAN, TLS with full verification), the pin surviving re-issue, codes, proofs, tries, expiry, revocation, the device limit; the gateway end to end — unpaired refused, pairing, proxying, the WebSocket upgrade, a TLS-terminating relay in the middle refused, a fake host never pinned, rate limiting | 16/16 |
| `desktop/test/server.test.js`, live LAN host: setup `--lan`, a code from `admin.js`, pairing, the real API and lab through the gateway, socket.io's handshake through it, the audit entry, a removed PC refused | passes (~64 s) |
| Electron self-test, `SPACE_LAB_SELFTEST_CLIENT`: paired through the settings bridge, the cookie HttpOnly and Secure, `net.fetch` through the pin, the lab signed in through the gateway with no CSP violation | 34/34 |
| `pinDecision`: the paired name with the pinned key accepted, with any other key refused, every other site left to Chromium | unit tests |

**Not yet proved:** the elevated `admin.js` path from the host's settings window (UAC cannot be
driven by a test; the same `admin.js` is tested un-elevated); the firewall rule (needs
administrator rights — run by the installer, Phase 7); host discovery on the network (not built:
the address is typed, which the requirements keep mandatory anyway).

## Licensing (Phase 5)

An offline server's subscription is its **licence**. Nothing on a laboratory's PC can make one:
the platform's Ed25519 private key is held by the admin API, which issues from the portal (D20),
or by an issuing machine, and the server
carries only public keys, by key id.

| | |
|---|---|
| The licence (`apps/lab/src/offline/license/license-core.ts`) | `{ payload, signature }` — Ed25519 over canonical JSON (keys sorted, no spaces). The payload names the laboratory (the tenant `_id` reserved in the cloud, D13, and its code), the edition (`offline-standalone` / `offline-host`), features (`all` or a list), limits (`maxDevices`, `users`, `branches`), `notBefore`, `expiresAt` (or none), `graceDays`, the signing key's `kid` (rotation), and the **installation** it is bound to: the SHA-256 of the installation key's public half. |
| The installation key | Ed25519, made by `setup.js` in the server's secrets (`secretsinstallation-key.pem`, administrators and the service only). Its fingerprint is what a licence is bound to, so a licence file copied to another PC is `other-installation`. |
| Activation, by file | `GET /license/activation-request` returns the laboratory and the installation's public key, **signed by that key** — no patient data, no secret. The laboratory sends it; the platform issues from it in the portal (D20; `/tenants/:id/licences`, recorded in `offline_licences`) — or an issuing machine runs `tools/license/license-tool.ts issue`, appending to `issued-licences.jsonl` — both refusing a request not signed by the installation it names; the laboratory installs the `.slic` from the Licence page or `POST /license`. |
| Enforcement | `LicenseService` is the `ENTITLEMENT_SOURCE` that `SubscriptionService.resolve()` answers from first, so every guard that reads a subscription in the cloud reads the licence offline, unchanged. `valid` and `grace` are full use; **anything else is read-only, never a lockout**: sign-in, reading, printing and export keep working, and so does renewing (`@AllowReadOnly` on the licence routes). A narrower feature list closes those features exactly as a cloud plan does. |
| The host's PCs | The supervisor reads `GET /license` before starting the gateway and at every health check; `maxDevices` caps pairing. An unusable licence, or the standalone edition, allows no pairing. Already-paired PCs keep reading. |
| The clock | The furthest time the server has seen is kept in `offline_license_state` (moved forward at most once a minute, never back). A clock more than six hours behind it is `clock-rolled-back`: read-only until the date is corrected. |
| The screen | `/license` in the lab app (sidebar entry shown only when `/init` says `deployment: 'offline'`): state and what it means, the licence's terms, this server's fingerprint, and the two renewal steps. A refused file says why — the server answers 422 with `errors.license` = the state. |

**What a signature does not do.** It stops anyone forging or altering a licence. It does not stop
someone with administrator rights on the PC from editing the server's JavaScript to skip the check
— nothing that runs on a machine its user controls can — nor a clock set back before first use,
nor a database edited by hand. The licence is a contract's evidence and honest people's protection,
not DRM; the design keeps it from ever costing a laboratory its own records.

Since D26 that edit is no longer a text edit: the check is bytecode, and a server whose files differ
from their signed release does not run them (see *Program files* below). Still not DRM — the plain
stubs and node.exe remain — but getting around it now takes reverse-engineering, in several places.

**Deployment step this needs:** `license-keys.ts` ships **empty**, so every licence is refused and
every offline server stays read-only until the issuing key is generated (`license-tool.ts keygen`)
on the issuing machine and its public half is pasted there. That is the safe way to be
unconfigured; it must be done before the first offline installation ships.

### Proved (Phase 5)

| Check | Result |
|---|---|
| `license-core.spec.ts`: canonical JSON, signing and verifying, every refusal (altered, unknown key, wrong schema, malformed), every state (valid, grace, expired, not yet valid, other laboratory, other installation, clock wound back), activation requests forged and genuine | 12/12 |
| `test/offline-license.e2e.js`, a real offline server: unlicensed is read-only (sign-in and reads work, a write is 402), the activation request verifies and names the laboratory, a licence for another installation and an altered one are refused with their reason, the right one installs while read-only and writes resume, `/init` says offline and writable, a narrower licence closes a feature (402) and the full one reopens it, every change is audited | 16/16 |
| `license-tool.ts`: `keygen`, `issue` from a real activation request, `verify`; an activation request edited after signing refused; the issue log written | run by hand |
| `desktop/test/server.test.js`, live LAN host, now licensed with a throwaway key through `LICENSE_EXTRA_KEYS` (non-production only) | passes |
| `license-page.smoke.spec.ts`: licensed, unlicensed (read-only, renewal shown), a refused file's reason | 3/3 |
| Backend jest, all suites | 70 suites, 737 tests |
| Lab vitest | 647 of 652; the 5 failures predate this work (Transloco provider in four older specs) |

**Not yet proved:** the elevated host settings path still cannot be driven by a test; licence
expiry crossing into grace while a laboratory works (the states are unit-tested with a fixed
clock; the 30-second cache means a session sees the change within half a minute).

## Moving a laboratory online (Phase 6)

An offline laboratory is the cloud's schema with exactly one tenant, set up with the `_id` the
cloud reserved for it (D13). Moving it is therefore a **filtered copy that keeps every `_id`**
(D10): nothing is renumbered, every reference stays true, and the copy can be compared document by
document. Nothing runs by itself — every step is an administrator's request — and **nothing on the
offline server is ever deleted**: after the switch it stays, read-only, for reference.

```
PORTAL (operator)                     CLOUD lab API                       OFFLINE lab API (the laboratory)
reserve  ─▶ tenants {hosting:offline}                                     offline/init --tenant-id=<reserved>
issue key ─▶ tenant_migrations {jti}                                      … years of work …
   key (shown once) ──────── given to the laboratory ───────────────────▶ connect { key }
                                       /migration/* (migration token) ◀── check · back up · rehearse
                                                                       ◀── move (read-only here from now)
                                                                       ◀── verify (compare, correct)
                                       tenant active, key dead        ◀── switch
each PC: settings → "Open the online laboratory on this PC" (and its analyser connector follows)
```

| | |
|---|---|
| The key (`libs/shared/src/tenant/migration-key.ts`) | Issued by the admin API (`POST /tenants/:id/migration`), shown once: the cloud lab API's address, the lab app's address, and a **migration token** — its own principal type (`migration`), admitted by `migration-jwt` and nothing else, naming one laboratory and a `jti` the migration record must still hold. Cancelling, re-issuing, completing or expiry (7 days by default) kills it at once. Refused unless the laboratory is a reservation and holds **no records** in the cloud. |
| What moves (`apps/lab/src/migration/migration-format.ts`) | Every collection's rows of the laboratory (`tenantId`, as an ObjectId or a string), its code counters (the laboratory is in the counter's id), and the laboratory's own part of its row (name, logo, signatures, report settings — not the platform's fields). Not moved, each with its reason: sign-in sessions, the offline queue and licence clock, export history, billing, the platform's catalogue template. A collection with rows naming **no** laboratory stops the move at the checks — a module added later is never left behind in silence. |
| The receiver (`apps/lab/src/migration/receiver`) | Cloud profile only. Upserts by `_id` **and** laboratory, so an id another laboratory already uses is a duplicate-key refusal, never an overwrite; refuses a collection its code has no model for (an older cloud) and anything not of this laboratory; never touches the platform's fields; prunes a copy only while the laboratory is still a reservation; writes nothing to the laboratory's audit log until the switch. Bodies are canonical Extended JSON, so every BSON type arrives as itself; files are written at the key their records name (`FileStorage.storeAt`: same bytes again is fine, different bytes is a conflict). |
| The engine (`apps/lab/src/offline/migration`) | Offline profile only. One state document (`offline_migration`); a step cut off by a restart is marked interrupted and runs again from where it stopped — the copy from the last batch the cloud acknowledged. From `move` on the laboratory is **read-only** (the licence's entitlements with `isReadOnly`, so exactly the 402 an expired licence gives; reads, prints, exports and sign-ins keep working), for good once moved. `move` and `switch` need the laboratory's code typed. |
| Checks | Before anything is copied: the cloud expects this laboratory and holds nothing of it, knows every collection that moves, no file too large or oddly named, backups set up and room for one; warnings for an invalid licence (which never stops a laboratory leaving), analyser connectors, a key about to expire. |
| Backup | A full encrypted backup into `backups\before-move-online` (never pruned), checked with the recovery passphrase when it is given (`checkBackup`: decrypts every record and compares each collection's digest — no second database needed, which the laboratory's own database user could not create). |
| Verification | Count and order-independent digest per collection on both ends, the laboratory's row, and every file's SHA-256. What differs — a sign-in during the move changes `lastLoginAt` and adds an audit row — is found by `_id` slices of 1000 and copied again, and the cloud's extras in a slice are removed **there**; up to three rounds. Rows a TTL index deletes within a day are copied but not compared (both ends drop them on their own). The switch compares once more and the cloud completes only if everything matches. |
| The desktop app | The supervisor passes the API its backup paths and reports the move in `status.json`; a client reads the host's public summary through its pinned connection. The settings window says the laboratory is moving or has moved, and offers "Open the online laboratory on this PC" — the D3 confirmation, then the online profile at the new address, with the analyser connector pointed at the cloud API (same key: the connector moved with the laboratory; results that arrived meanwhile waited in its queue). |
| The screens | Lab app `/move-online` (offline only, `lab-profile:update`): the seven steps, what each found, progress, the reason a step failed or a request was refused. Portal: "Reserve for an offline server" on the customer list; on a customer, the move panel — issue the key (shown once, copy), its state, cancel. |

### Proved (Phase 6)

| Check | Result |
|---|---|
| `test/offline-migration.e2e.js` — a real cloud (admin + lab API, Redis) and a real offline server, filled through its own API by `visit-lifecycle.e2e.js` plus a result picture: reservation; a key for another laboratory, a forged one, a cancelled one refused; a migration token opening nothing else; steps out of order refused; checks, a checked backup, a rehearsal writing nothing; cancel resets and kills the key; a clash planted mid-copy stops it read-only, and after removing the clash the copy resumes without resending finished collections; a sign-in during the move caught and corrected by verification (≥ 2 rounds); the switch; the owner signs in online with the same password and finds the same patients and the picture byte for byte; the key dead; the offline server read-only, saying where the laboratory went, refusing a second move; **every moved collection identical in both databases, compared directly**; nothing deleted offline | 37/37 |
| `migration-format.spec.ts`, `migration-stages.spec.ts`: what moves, ownership by id and by string, counter ids, the laboratory's row, TTL cut-offs, id slices, every BSON type through a request, the key and its addresses; the whole table of which step may run at which stage | 23/23 |
| `principal-type.spec.ts`: the migration token admitted only by `migration-jwt`, every other token refused there, and no `tenantId` on its principal | 49/49 |
| Backend jest, all suites | 72 suites, 774 tests |
| Lab app: `move-online-page.smoke.spec.ts` (5); portal: `tenant-migration.smoke.spec.ts` (5) | pass |

**Not yet proved:** a move of a large laboratory (the e2e moves a few hundred records; batches,
slices and resumption are size-independent, but no timing is measured); the desktop "Open the
online laboratory on this PC" path end to end (its pieces are tested — the summary, the status
file — but not the button through the Electron self-test); the cloud's `MIGRATION_API_URL` /
`MIGRATION_APP_URL` must be set where the admin API runs, or each key's addresses typed in the
portal. Migration keys travel from the operator to the laboratory out of band — by whatever channel
you trust; the key alone moves nothing without the laboratory's administrator running each step.

## Installing and updating (Phase 7)

**The server ships as a bundle** — one version of everything it runs, verified before it is
installed and again on the disk it was copied to:

```
<bundle>\                       <install root> (C:\Program Files\SpaceLab\Server)
  node\node.exe                   versions\1.4.0\   a whole bundle
  api\dist\apps\lab\…             versions\1.5.0\
  api\node_modules\  (production) current  ─────▶   junction to the version that runs
  lab\               (lab build)  install.json      current, previous, history
  server\  src\shared\            SpaceLabServer.exe/.xml   WinSW, runs current\node current\server\main.js
  manifest.json  manifest.sig   data: C:\ProgramData\SpaceLab\server  (never touched by an update)
```

| | |
|---|---|
| `server/bundle.js` | `manifest.json` lists every file's SHA-256; `manifest.sig` is Ed25519 over its exact bytes, by a release key named by `kid`. A bundle is refused unless signed by a key in `server/update-keys.js` and every file matches — none missing, changed or extra, no link, no path that leaves the bundle. `update-keys.js` ships **empty**: until the release key exists every bundle is refused (an unsigned one is accepted only with `--allow-unsigned` AND `SPACE_LAB_ALLOW_UNSIGNED=1`). This is what makes a USB stick safe to carry to a laboratory; it is separate from Authenticode (Q7). |
| `server/versions.js` | Versions side by side; `current` is a junction (no privilege needed); the service and `server.json` only ever name `current\…`, so an update or a rollback is repointing one junction while the service is stopped. A rebuilt bundle cannot take an installed version's name. Pruning keeps current and previous. |
| `server/install.js` | First install from a bundle, elevated: the first version, setup.js run from `current\` (`--node`, `--server-root`, `--lab-root` through the junction), the data folder granted to LocalService, WinSW registered and started. |
| `server/update.js` | `apply`: verify and install beside the running version (no downtime) → back the laboratory up with the version that wrote it (`backups\before-update`, never pruned; refused without backups unless `--no-backup`) → stop the service → switch → start → wait until status.json names the new version AND `/health` answers 200 → keep it, or stop, switch back, start the old one and say so. `rollback` goes back by hand; `status` shows the history. `--out` (the outcome as JSON) and `--log` (the progress), from 1.1.1: what the desktop app reads when it runs the update itself (D29). |
| `src/shared/static-cache.js` | How long a browser keeps a file of the lab build, for the app's 127.0.0.1 server and the LAN gateway alike: for ever only when its name carries Angular's content hash (`chunk-ABCD1234.js`); everything else (`i18n/ar.json`, the icon sprite, pictures) `no-cache` with an ETag, answered 304 while unchanged. Through 1.1.1 everything was `immutable` for a year, so a server update left PCs on the old translations — every new key shown raw. The lab app also asks for its translations under its build's version (`/i18n/ar.json?v=…`, `core/system/versioned-translation-loader.ts`): a new address is the only thing that reaches a copy kept under the old rule; and the app clears its window's cache after updating the server (D29). |
| `server/local-http.js` | The server scripts' only HTTP: a GET to the API on 127.0.0.1, with `node:http`. Never `fetch()`: the bundle's Node 24.2 aborts on Windows (`Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)`, `src\win\async.c`) when `process.exit()` follows a `fetch()` in the same tick — the end of every `update.js apply` through 1.1.0, printed after a successful update, with a non-zero exit code. Pinned by `test/local-http.test.js`. |
| `tools/build-server-bundle.js` | Builds a bundle from both repositories: the Node runtime, the lab API's build with production modules (`npm ci --omit=dev`, or a prepared folder), the lab build, the server folder; refuses itself if the native modules do not load with the Node it ships; signs with the release key. |
| `tools/update-keygen.js` | The release key: the private half written outside the repository (refused inside it), the public half printed for `update-keys.js`. |
| `tools/build-media.js` | Offline installation media: the desktop installer (every PC), the server bundle (the server PC; verified with the release keys before it is put on the media), WinSW when given, a bilingual README and `SHA256SUMS.txt`. |
| The desktop installer | electron-builder NSIS, per user, no administrator rights (D5). `npm run dist` builds it unsigned for testing; **`npm run dist:release` refuses to build unsigned** (`forceCodeSigning`) — the certificate comes from `CSC_LINK` / `CSC_KEY_PASSWORD`, which Q7 decides. |

### Proved (Phase 7)

| Check | Result |
|---|---|
| `test/update.test.js`: a bundle verifies only signed by a known key and exactly as signed (a changed, planted, missing file; an edited manifest; another key); unsigned refused unless allowed; no manifest path can leave the bundle; versions side by side through a real junction, a rebuilt version refused its name, nothing left of a refused bundle; pruning keeps current and previous; an update kept, a failing one rolled back with `previous` never naming it, a rollback by hand; no update without a backup | 7/7 |
| `test/update-live.test.js` — real bundles built from both repositories (`tools/build-server-bundle.js`, signed with a throwaway key), a real mongod, the real supervisor and API: first install from a bundle (`install.js`, setup through `current\`), an update kept — backed up first, the new version's own status and `/health` — and an update whose API cannot start, **rolled back by itself**; the laboratory signs in after each | 1/1 (≈13 min, most of it copying 20,000 files) |

**Not yet proved:** the installers' Authenticode signing (Q7: no certificate yet — `dist:release`
refuses to build without one); registering the Windows service and the firewall rule on a real
machine (`install.js` without `--no-service` needs WinSW and administrator rights on a clean test
PC — this development PC was not changed); whether Windows Firewall's program rule matches the
server's Node when it is started through the `current` junction (if it does not, the rule must
name the version's own path and be renewed on each switch). MongoDB on the media: D19, built after
the release review.

## First run, connection, restore (Phase 8)

| | |
|---|---|
| First run | Since D24: a fresh install with no server opens on *Activate this laboratory* — the activation key (or the **server setup key** the portal shows for a reservation: id, code, name; no secret), then the owner's username and password; the backup administrator and the recovery passphrase are made by the shell and shown once on the recovery sheet. Beneath it, the other two answers: connect to the laboratory's server, the laboratory works online. A copy that carries no server asks for the media folder first (the main process opens the dialog and checks the bundle's signature there — the page never names a program to run), and for one of the MongoDB servers found under Program Files when the media carries none; a setup key adds *network host or not*. `server/install.js` runs elevated with the bundle's own Node; the two secrets reach it in a file only this user can read, which it deletes as it reads it; its progress (`--log`) is shown as it comes. Checks before Windows is asked anything: `src/main/server-install.js`. |
| Connection indicators | `src/main/lab-connection.js`: every 30 s the main process looks at the laboratory as this PC reaches it — the cloud's address (online), the host's `/api/health` through the pinned connection with the device credential (client), or the server's `status.json` (standalone, host) — and shows it in the tray (tooltip and menu) and the settings window's *Laboratory* card. A notice says when the laboratory goes away (two missed looks, not one), comes back, or a warning appears: licence read-only or ending within 14 days, last backup failed, disk low, moving or moved online. A change of deployment starts with a fresh look and no notice. The lab window had no bridge then (D16); since D21 the lab page shows the same connection on its *This PC* screens. |
| Restore | `server/restore.js`: `list`; `restore` — into a new database and folder, checked, with the server running; `use` — service stopped: server.json names the restored database, the files folder is set aside and replaced, the old database kept. The supervisor now gives the API's database user `readWrite` on the configured database, and only it, at **every** start (`ManagedMongo.ensureAppAccess`) — before, the user kept its rights on the first database for ever, so a restored copy could not have been put into service at all. |
| Runbook | [OPERATIONS.md](OPERATIONS.md): each edition installed, licensed, updated, backed up, restored and moved online, who does what, what each warning means, who keeps which secret. |

**Found by building from a bundle, not the repository** — both invisible until the server ran
from a folder with nothing but its build in it:

- `setup.js` ran the laboratory's `init` without `DEPLOYMENT_PROFILE` and `JWT_SECRET`. In the
  repository the API's `load-env` found them in the developer's own `.env`; an installed server
  has none, so `init` started as the cloud with no secret and failed. Every value is now passed.
- The API reads its messages at run time from `libs/i18n/src/translation` under its working
  folder — source, not build output. The bundle carries that folder beside `dist\`.
- `setup.js` recorded the program folder as Node resolved it — through the junction, to one
  version's own folder, which an update later prunes; the host's *Pair a new PC* runs `admin.js`
  from there. The installer now passes `--program-dir=<root>\current\server`.

### Proved (Phase 8) — and the whole, on 2026-10-15

| Check | Result |
|---|---|
| Desktop: `npm test` — configuration, security boundary, queue, gateway, bundles and versions, install checks (`server-install.test.js`: setup keys, finding the bundle on media, MongoDB found, every field checked before Windows is asked), connection states and their notices (`lab-connection.test.js`) | 118 pass, 3 skipped (the live tests below, which need their environment) |
| `server.test.js` live: setup, supervision, recovery, a backup, **that backup restored into a new database while the server runs, refused a switch while running, put into service once stopped, and the laboratory answering from it**; a LAN host paired, through the gateway, audited, a PC removed | 2/2 |
| `update-live.test.js` live (Phase 7) | 1/1 |
| Electron self-test, development copy: the first-run question and its three answers, the install channel refusing without media, the laboratory card, plus every earlier boundary check | 29/29 |
| The NSIS installer built (`Space Lab Setup 1.0.0.exe`, per user); its fuses read back; the self-test **inside the packaged app** | builds · 7/7 fuses · 30/30 — **unsigned** (`Get-AuthenticodeSignature`: NotSigned; Q7) |
| Backend jest | 72 suites, 774 tests |
| `offline-license.e2e.js` · `offline-migration.e2e.js` | 16/16 · 37/37 |
| Lab app vitest · build | 652 of 657 (the same 5 pre-existing Transloco-provider failures) · builds |
| Portal vitest · build | 58/58 · builds |

**Release review, 2026-10-15** ([RELEASE-READINESS.md](RELEASE-READINESS.md)): verdict NO-GO until the
decisions and the clean-machine plan ([ACCEPTANCE-TEST-PLAN.md](ACCEPTANCE-TEST-PLAN.md)) are done. It
found and fixed two blockers on the server-install path — the service account had no access to
its own secrets (`5b2b548`), and the install panel ran the media's code elevated after checking only
the signature (`97a1f36`) — and ran the tenant-isolation suite against a fresh cloud: 20/20.

**After the review, the same day**, on the owner's decisions: code signing (B1) deferred; MongoDB
inside the bundle (B3, D19, `0abfdbd`); no automatic deletion of audit entries (B4, Q5,
backend `ec3e26e`); a backup administrator and an elevated reset on the server PC (B6, `3068ee0`,
backend `861ebea`); the server PC's window serves the server's own screens, and every screen
knows the server's version (M1, `1f18374`, backend `727438e`); a server uninstaller that keeps
the data (M2, `a994b2b`); no environment variable widens what an installed server trusts (M3,
`af5bb1d`). Each with its tests; the results are in RELEASE-READINESS.md.

**Not proved — and needs a decision or a clean test PC rather than more code:**

- **Q7** — no code-signing certificate: every installer built so far is unsigned. The shell now
  updates itself (D27), checking the publisher with our release key; Windows' own check
  (SmartScreen, the UAC publisher) still waits on the certificate.
- **The Visual C++ runtime installed on a clean PC.** MongoDB Community 7.0.45 and 8.0.34 (the
  official zip packages, checksums verified) ran here in signed bundles through a real upgrade:
  kept with the data at 7.0, rolled back, raised to 8.0, the rollback after the raise refused.
  But this PC has the Visual C++ runtime, so the path that installs it was proved with stand-ins
  only: acceptance case C3c.
- On a **clean Windows test PC, as administrator**: `install.js` registering the WinSW service
  and starting it as LocalService, the firewall rule for a LAN host, and whether that rule
  (written for `current\node\node.exe`) still matches after an update switches the junction.
  None of it was run on this development PC, which already runs your own copy of the app.
- **Owner password offline** — built after the release review (B6): the installer requires a
  backup administrator, and the server PC resets a password or adds an administrator elevated
  (`server/accounts.js`, audited). Proved against the real API and an authenticated MongoDB; the
  UAC prompts and the settings panel on a clean PC are acceptance section N.

## This PC in the lab app (D21)

The settings window's panels moved into the lab app, as its *This PC* screens
(`projects/lab/src/app/modules/this-pc`), reached through `window.spaceDesktop`:

| What | Where now | Through |
|---|---|---|
| The connector: state, server, last contact, results waiting, sent; each analyser live; serial ports; activity; log folder | *This PC → Analyser connector* | `status`/`onStatus`, `ports`, `openLogs` |
| The connector's server and key, and *Test* | the same tab | `saveConnector` (a different server asks first, in the shell's dialog), `test` |
| The server's report: state, restarts, last backup, free disk | *This PC → Laboratory server* (standalone, host) | `serverStatus` |
| Administrator accounts: list, temporary password, add | the same tab | `serverAccounts` — Windows asks; the password is shown in the shell's dialog |
| Removing the server program | the same tab | `removeServer` — the shell asks, then Windows |
| Paired PCs, a new pairing code, removing one | *This PC → Paired PCs* (host) | `serverStatus().gateway`, `hostAdmin` — the code is shown in the shell's dialog |
| What this PC is: online at an address, a server, a client (pairing) | *This PC → Settings* | `changeDeployment` (D3's dialog), `pair` |
| Start with Windows, start hidden | the same tab | `savePreferences` |
| A move online, and following it here | above the tabs | `serverMoved`, `followMove` |

**What the settings window keeps** — what has to work before, or without, a laboratory page:
the first run, the deployment form (online address, pairing as a client), installing the
laboratory server, the language, and a summary (the connector's state, results waiting, the
server's state on a server PC). Its bridge lost everything else. Its form now saves only what it
sends, so it cannot blank the connector or the start-up preferences the lab page set. Since D22
it is drawn by the lab app too: `projects/lab/src/app/modules/setup` (`/setup`, behind
`setupGuard`), from the lab build bundled with the app.

**Reaching it:** the menu entry (`desktop: true`, shown only with the bridge), `/this-pc` signed
in, `/auth/this-pc` from the sign-in screen's *This PC* — the way back in when nobody can sign
in — and the tray's / menu's *This PC*, which takes the lab window there when the laboratory's
page is showing and opens the settings window when it is not.

### Proved

- `security.test.js`: who the bridge answers (4 tests, proved sensitive).
- Self-test in Electron: the lab page's bridge answers and has no install call; a temporary
  password asked for from the lab page is shown by the shell and not handed back (proved
  sensitive); a child window has no bridge; the lab window showing any other page is refused;
  the settings window has only the setup left, and saving it keeps the key and start-up
  preferences; **the bundled lab app draws `/auth/this-pc` from the main process's answers**,
  and the tray's *This PC* takes the window there.
- `this-pc.smoke.spec.ts`: each tab against a fake bridge — what is sent, what is drawn, a
  password never drawn, the routes only behind `desktopGuard`, every key in both bundles.

### Not proved

- The elevated paths from the lab page (accounts, pairing codes, removal) on a real server PC:
  UAC cannot be clicked by a test. The stand-in `accounts.js` proves the secret's route, not the
  elevation. To be walked in the acceptance run (E1, N2, N3, N6).
- The cloud lab page has no Content-Security-Policy yet (nginx's to send): until it has, D21's
  trade-off — a script in the page can read the connector's state and raise the dialogs — rests
  on Angular's own escaping alone.

## Program files: bytecode and an integrity seal (D26)

Before D26, getting around an offline licence was a text edit: the server's JavaScript sat
readable in `Program Files`. Now the server's own code is V8 bytecode, and a server runs its files
only as they were released.

| Part | How |
|---|---|
| The build (`tools/bytecode.js`, from `build-server-bundle.js`) | Every `.js` under `api\dist`, `server\` and `src\` except the runtime → `x.jsc`, compiled by the BUNDLE'S node.exe (V8 accepts a code cache only from its own version), then each loaded once more, not run, to prove it. `x.js` becomes two lines: `require('<…>/server/bytecode-runtime.js').run(module, require, __filename, __dirname)`. Not `api\node_modules` (other people's code; some reads its own source) and not `lab\` (a browser runs it). `--plain` builds without, for an unsigned developer bundle only. |
| The runtime (`server/bytecode-runtime.js`, plain on purpose) | Runs the bytecode AS the stub's module, so `require.main === module`, `__dirname` paths and every `require('./x')` are unchanged and nothing that starts the server knows. Sets `--no-lazy` and `--no-flush-bytecode`: V8 drops the bytecode of a function left idle and recompiles it from source — here a blank placeholder, so without the flag a server fails hours in (proved: the test fails without it). Installs the load guard before anything of ours runs, in every process and worker thread. |
| A class's text | Bytecode keeps no source, so `Function#toString` is cut out of the blank stand-in the runtime hands V8 — and libraries read OUR classes' text: NestJS calls a middleware without `new` unless its text starts with `class` (the first live run: every request answered 500, `/health` included), and @nestjs/mongoose reads `/^class\s/` to tell a nested schema from a plain type (which would have changed schemas without a word). The build records where `class ` stands in each module (`classOffsets`, from the Node that compiled it) and the stub passes the offsets; the runtime writes `class ` there and nothing else of the source. Pinned by the test, which fails without it. A new library that reads function text needs the same look. |
| The seal | `integrity.js` holds `/* @seal */ null /* @seal */`; the build replaces it, BEFORE compiling, with `{ signed: true, kid, key }` (the public half of the release key) or `{ signed: false }`. It lives inside the bytecode, not in a file beside it; no environment variable or setting changes it (M3). |
| The start check (`verifyInstalled`, before every API start) | The manifest's signature against the seal's key, then every file of our own (all but `api\node_modules`, `lab\`, `mongodb\`) — node.exe included — and nothing added among them. ~1,400 files, ~0.4 s; the whole bundle would be 44 s on a cold disk, which is why other people's code is left to the guard. |
| The load guard (`installLoadGuard`) | Wraps Node's loaders (`.js`, `.json`, `.node` …), the runtime's `.jsc` read, and — through `module.registerHooks` — the ES loader, which `require` never sees: forty-odd of the API's packages are ES modules (mdb-reader, which reads a restore, among them), and the files their entry imports load that way (proved: the test fails without the hook). Every file loaded must be in the manifest with that content, and none may come from outside the bundle (a `--require` or `NODE_OPTIONS` preload included). What never loads never runs, so this covers all the code that does, hashing what Node reads anyway. |
| Refused | The process writes why (`SPACE-LAB-INTEGRITY {reason, file}`) and exits 78; a worker that refuses ends only itself. The supervisor marks the server `damaged` (status.json: `state`, `damaged`), does not start the API again, and the desktop app and *This PC* say so. The data is never touched. |
| Repair (`update.js repair --bundle=<the release it came from>`) | The same version only, and the same build while the installed manifest still verifies; the service is stopped, the version folder swapped for a verified copy, started, and the damaged copy removed once healthy (kept otherwise; pruning removes it later). |
| Stack traces | A frame reads `main.jsc:1:620`. The build's symbols folder (`<out>-symbols`, beside the bundle, never shipped; nest build's maps folded in) decodes it: `node tools/decode-stack.js --symbols=<folder> api.log` → `[apps/lab/src/…ts:line:column]`. Keep it with each release, and put it on the platform (`npm run symbols:upload`, into `~/error-symbols/<version>`): the server ships its errors to the portal's *Error reports* (`apps/lab/src/offline/error-shipper.ts`), and the admin API decodes each stack there with that release's symbols. |

**What it costs** (this PC, the real API from the same build, plain against bytecode, steady state,
alternating six starts each): the server's start — supervisor to `/health` answering, MongoDB
included — **8.9 s → 11.1 s**; the API's memory **280 → 315 MB**; a request once running
**3.00 → 3.13 ms** (300 `GET /health`, median, twice). The first measurement said 19.3 s: the guard
resolved every loaded file's real path again (Node's JavaScript `realpathSync`, every folder of
thousands of `node_modules` paths), which cost 8 of its 10 seconds and found nothing the loaders had
not already resolved. It now takes the loader's path. `--no-lazy` measured at nothing; the hashing at
about 0.8 s; the ES-module hook at nothing once the paths were not resolved again.

What it does not do: something has to run first, and it is plain — node.exe, the stubs and
`bytecode-runtime.js`. Whoever rewrites those, or reverse-engineers the bytecode (strings and names
stay readable in it), can still get through. The aim is that it takes that, not a text editor.

### Proved (D26)

| Test | Result |
|---|---|
| `test/bytecode.test.js` — a small bundle compiled by the real step and signed: runs as the modules it replaces (`require.main`, `__filename`, a worker thread, private fields), no source left in stub, bytecode or `Function#toString`; idle bytecode dropped by V8 (`--stress-flush-code`) and called again — fails without `--no-flush-bytecode`; the start check (a changed, an added, a missing file; a manifest re-signed by another key; none); the guard (a changed package at load, in a worker too; a file an ES module imports; a file the manifest does not list, reached through a package.json; a preload from outside); an unsigned bundle still catching damage; a stack trace decoded to its line; another Node's bytecode refused with a reason | 9/9 |
| `test/update-live.test.js` on bytecode bundles built from both repositories (signed; the second unsigned with its MongoDB): installed, set up through the API's own bytecode CLIs, the supervisor and API started from bytecode, signed in, updated, a broken update rolled back, MongoDB carried and a release too far refused — every process under the load guard | 2/2 (the first run, before class texts were kept, failed: see *A class's text*) |
| `test/supervisor-integrity.test.js` — a failed start check: no API, now or later, status `damaged` with the file; an API refusing a file as it loads: `damaged`, not restarted | 3/3 |
| `test/update.test.js` — repair: another version and another build refused before anything stops; the damaged copy replaced, verified, healthy, removed; pruning removes a set-aside copy | 2 new, 12/12 |
| `test/lab-connection.test.js` · `this-pc.smoke.spec.ts` | the `damaged` warning; the state and its alert |

## WhatsApp and licence updates (D28)

```text
portal ── re-issue (no request) ──▶ admin API: offline_licences ◀── POST /activation/licence ── lab API (refresh: button, or every 12 h)
                                                                                                    │ install() if newer
                                                                                                    ▼
supervisor ── GET /license every 15 s ── usable + integrations.whatsapp? ──▶ start / stop the gateway (127.0.0.1:5103)
lab API ── X-API-Key (generated) ──▶ gateway ── Baileys ──▶ WhatsApp        gateway ── signed receipts ──▶ lab API webhook
```

| | |
|---|---|
| The process | `server/whatsapp.js`: `whatsappAllowed(licence)` (valid or grace, and the feature or `all`), the API's restart policy (backoff, IPC `shutdown`, a refused file → `damaged`), a start that waits for a stop in progress so two never share the port, its own log `logs\whatsapp.log`, `status.json.whatsapp`. Not run once the laboratory has moved online, nor on a damaged server. |
| Configuration | `server.json` `whatsapp: { port: 5103, database: 'whatsapp' }` — neither may be the API's, MongoDB's, the host gateway's or the laboratory's. Its media in `<data>\whatsapp`. |
| The lab API | Always given the gateway's address and the two shared secrets; without the feature it answers 402 before calling. For the seconds the gateway takes to start, a call may answer 503 as for a gateway that is down. |
| Licence refresh | `LICENSE_PLATFORM_URL` = `src/shared/platform.js` (`https://portal.spacea.dev/api`; a repository run may point elsewhere with `SPACE_LAB_PLATFORM_API`, a bundle never). `outcome` is `updated` · `current` · `none` · `failed` (with a `reason`) — always 200, the screen words it. Each licence taken is in the laboratory's audit log (`module: 'license'`, `newData.from: 'platform'`). |

### Proved (D28)

| Test | Result |
|---|---|
| `test/whatsapp.test.js` — the licence rule; the two processes share one key and webhook secret; an old secrets file gains the four secrets and keeps its own; ports and database checked; started and stopped cleanly over IPC; restarted after a crash; a refused file → `damaged`; a quick off-and-on waits for the old process; a release without the gateway runs nothing | 10/10 |
| …and **live** (`SPACE_TEST_MONGOD`, `SPACE_TEST_SERVER_ROOT`): a real server set up and supervised; no licence → no gateway; a licence with WhatsApp → the supervisor starts it within a health check, the lab API `connect`s a number through it with the generated key; a licence without it → stopped (not crashed), WhatsApp 402 | 1/1 (79 s) |
| The gateway as a RELEASE runs it: compiled to bytecode by `tools/bytecode.js`, signed, the load guard on (563 files, the installed bundle's `node_modules`): boots offline, answers with the provisioned key, creates a number, loads Baileys (ES modules) past the guard, shows a real QR, stops over IPC | 9/9 (a one-off script, not in the suite: it needs an installed bundle's modules) |
| Backend `test/whatsapp-offline.e2e.js`: offline profile with Redis unreachable; 127.0.0.1 only, not on the LAN address; no password printed; the key works, a wrong one 401, the inbox 403; no operator; key unpinned and hashed; the webhook and its four events; IPC stop; a second start repairs its own rows and makes none new | 16/16 |
| Backend `test/offline-licence-portal.e2e.js`, extended: `none` before any licence; re-issue refused for a cloud customer, one never licensed, an operator without `licences:create`; re-issued with no request (same server and laboratory, new terms, recorded and audited); the laboratory takes it (`updated`) and WhatsApp closes (402), then opens with it added; `current` when asked again; both in the laboratory's audit log; the public endpoint refusing an altered request and another server; the platform gone → 200 `failed`/`unreachable`, the licence untouched | 38/38 |
| Jest: `wa-provision.spec.ts` (the key's six codes exist, the webhook's events exist, settings refused), `license-issue.spec.ts` (re-issue keeps laboratory and installation, same term checks) | 4/4 · 2 new |
| Lab `license-page.smoke.spec.ts` (updated → features reloaded; unreachable worded, nothing reloaded; `refreshView`) · portal `tenant-licence.smoke.spec.ts` (offered only once licensed; starts from the current terms; WhatsApp ticked and sent for THAT server; an empty list refused; `all` kept) | 6/6 · 22/22 |

**Not proved:** a full signed release bundle on a clean PC (the bytecode run above used this PC's
installed modules and its Node); a phone actually scanning the QR on an offline server and a result
delivered — the sending path is the cloud's, unchanged, and `test/lab-whatsapp.e2e.js` covers it there.

## Backups: the schedule, the other places, bringing one back (D34)

Until D34 the supervisor set one timer for the next 02:30. A PC switched off at night was never
backed up: the timer fired into a sleeping machine, or never, and nothing made up for it. Now the
supervisor asks itself every minute (and two minutes after it starts) whether a backup is DUE — a
scheduled time has passed since the newest good backup in `backups\` (`backup-schedule.js`) — so
the backup missed overnight is made the next morning. A failed attempt is tried again after 30
minutes, not every minute.

| Part | Where |
|---|---|
| Schedule, due, validation | `server/backup-schedule.js`: `every` 6h / 12h / daily / weekly from `time`, `weekday` for weekly; local time through setHours, so a day with a clock change keeps its 02:30 |
| Other places | `server/backup-targets.js`: folders, copied through `.partial`, pruned to their own `keep` and never another file; a marker `.space-lab-backups.json` finds a stick under another letter; LocalService is given write there on NTFS (nothing needed on FAT32/exFAT); a drive letter only — LocalService reaches no network share |
| Google Drive | `server/gdrive.js`: node:https, no SDK; scope `drive.file` (only the app's own folder and files); resumable upload; errors named `relink`, `full`, `unreachable` |
| Settings, "back up now", the Drive link | `server/backup-admin.js` through admin.js, elevated. The supervisor re-reads server.json when it changes (no restart) and takes a request file for "now" |
| Bringing one back | `server/restore.js bring-back`: restore into a new database and check it with the laboratory running, stop the service, `use`, start it. `--drive=<id>` downloads first; the passphrase comes in a file, deleted as read |
| Linking the Drive | `src/main/google-drive-link.js`: the person signs in in their own browser, Google returns to 127.0.0.1 with a code, traded with a PKCE verifier. The client from `GET <platform>/desktop/google-drive` (404 until the owner sets `GOOGLE_DRIVE_CLIENT_ID` / `_SECRET` on the admin API) |
| The screen | the lab app's *This PC → Backups* (`modules/this-pc/backups-tab`): on a server PC, with a shell that has the calls and a server ≥ 1.1.11 |

The page is handed nothing it could misuse: a folder it saves is one chosen in the shell's own
dialog (or already saved); a backup it restores is named by an id the shell gave out with the
list; the Drive's token goes from the shell to the server; the passphrase goes no further than
restore.js. The shell asks in its own dialog before unlinking the Drive and before a restore, and
Windows asks for every change. Every copy is the same encrypted file: Google, a lost stick, or we,
hold nothing anyone opens without the recovery passphrase.

### Proved (D34)

| What | Result |
|---|---|
| `test/backups.test.js`: next and last time for each `every`; the 02:30 a switched-off PC slept through made up for at 09:00; a failure retried after 30 min; server.json from before D34 loads and validates; a folder (`.partial`, prune, a stick found under another letter); Google Drive against a local stand-in (one folder, uploaded once, pruned, downloaded intact, `full`, `relink`, `unreachable`); admin.js settings, link and unlink (the token never in the answer); the supervisor (a missed backup at its first look, "now" taken once, a stick pulled out and plugged back in, new settings without a restart) | 8/8 |
| `test/google-drive-link.test.js`: the PKCE verifier matches the challenge; a return with the wrong state ignored; `drive.file` only; a "no" at Google and a timeout named | 3/3 |
| Lab `this-pc.smoke.spec.ts`: the tab only with a capable shell; the places and their rounds; a save carries the chosen folder; a restore carries the id and the passphrase; a server before 1.1.11 says to update | 42/42 (4 new) |
| The whole desktop suite; `ng build lab` | 287 pass, 0 fail, 6 skipped (live); built, initial 1.29 MB |

**Not proved:** a real Google sign-in and upload (needs the owner's Google Cloud client); a real
`bring-back` on an installed server (the live `server.test.js` proves restore and `use`
separately, not the one step); LocalService writing to an NTFS external disk after the grant.

## The data on another drive (D39)

Before D39 the data folder was always `%ProgramData%\SpaceLab\server`: a Windows reinstalled over a
format of C: took the laboratory with it, and only a backup kept off the PC brought it back.

| Part | What it does |
|---|---|
| `server/data-location.js` | The one place that knows the folder: `defaultDataDir()` (the recorded one, else the classic one) for every script not handed `--data-dir`, and the shell's `serverDataDir()`; `dataDirOnDrive`; `laboratoryIn(dir)` — the laboratory a folder holds, from its `status.json` (never a branch copy, D37: that is installed again from the cloud); `serviceDefinition` (the WinSW XML with the folder in place of the classic one, escaped) |
| `src/main/data-drives.js` | The PC's local disks through CIM, unelevated, with the bus of the disk each sits on: USB and non-NTFS left out, Windows' drive always in. The drive picked: one holding a laboratory (the latest seen), else the other drive with the most room past 20 GB, else Windows' |
| `server:install-info` / `server:install` / `server:continue` | The page sees the places and sends a DRIVE letter; the folder is the main process's, read again at every call. Offered only when the media's server has `data-location.js`: an older `install.js` takes `--data-dir` but registers the service on the classic folder |
| `install.js` | Off %ProgramData%, the folder's permissions first (`<X>:\SpaceLab`, inheritance cut, by well-known SID: Administrators and SYSTEM full, LocalService modify, Users read — what %ProgramData% gives by inheritance, and the same on any Windows); `--existing` refused before anything is installed when the folder holds no laboratory; the record written once the service is registered (never with `--no-service`, which tests use) |
| `setup.js --existing` | Points what named the old program — API, Node, MongoDB, `programDir`, a LAN host's lab build — at this installation; keeps ports, database, backups and the rest; puts back the firewall rule of a LAN host; starts MongoDB once to prove the folder opens with its own keys. Refuses a folder that lost `secrets\` (a backup restored into a fresh installation is the way then) |
| Lab app `modules/setup` | The drive choice first on the install card; a drive holding a laboratory turns it into *Continue with this laboratory* (no key, no owner); `SetupContinued` then reads the licence from a status written AFTER the installation began, and on `other-machine` activates with the reset key and the owner's own account (`server:activate`) |

What survives a reinstalled Windows with the data on D:: everything the laboratory is, its paired
PCs and its WhatsApp included. What does not, being Windows' or the app's: the program, the
service, the firewall rule (put back), and the app's own settings on that PC — the connector's
key, the printers chosen, an analyser's network (D33).

### Proved (D39)

| What | Result |
|---|---|
| `test/data-location.test.js`: the record and its fallback; the folder per drive; a found laboratory, never a copy; the service definition; where the permissions go; `install.js --existing` and `setup.js --existing` refusing what cannot be continued before anything is done; the drives as CIM reports them; USB and FAT left out; the drive picked | 11/11 |
| Live `server.test.js`: a laboratory set up through one program folder, that folder deleted, `setup.js --existing` through another with NO password or passphrase in the environment — nothing set up twice, the configuration naming the new program, the backup key unchanged — then started: health 200, the owner signs in with the password they had | 1/1 (214 s, MongoDB 8.0 bundled, the backend built) |
| The exact `icacls` line on a scratch `SpaceLab\server\db\file`: the file made BEFORE ends with the four inherited entries alone | by hand |
| `readDrives()` on the developer's PC: four NTFS drives, G: (98 GB free) picked over D: (2 GB) | by hand |
| Lab `setup.smoke.spec.ts`: drives offered with the pick chosen, the DRIVE sent and never a folder; the hints; a drive holding a laboratory → continue, no key or owner; a refused continue reads the drives again; the continued view — no sheet, a stale status is "reading", valid, `other-machine` → activation through the real form | 42/42 (13 new) |
| The whole desktop suite | 357: 350 pass, 0 fail, 7 skipped (live) |

**Not proved:** the elevated path end to end — `install.js` registering the service on `D:` and the
service starting there, and a real Windows reinstalled over it (needs a spare PC or a VM); the
platform re-licensing the same installation on a new PC after a Reset is the existing
`activate` path (a reset key is claimed afresh and signed for the request's PC), not run for this.

## Space Link: the laboratory from anywhere (D38)

**Why.** An offline laboratory's server has no address on the internet: a branch, the owner at
home or on a phone cannot reach it without a fixed IP and a router someone configures — which a
laboratory does not have and its competitors sell around (Clarus Link). Space Link makes the
laboratory reachable at `https://<code>.link.spacea.dev` with neither.

**How.**

```
laboratory server ──HTTPS, Upgrade: space-link──▶ link.spacea.dev/tunnel ──▶ relay :5105   (it dials OUT, stays connected)
phone ──https://<code>.link.spacea.dev──▶ nginx (TLS) ──▶ relay :5106 ──CONNECT stream in that tunnel──▶ linkSite on the server
```

- **The relay** (backend `apps/link`, its own service `space-link`, no database, no framework,
  ~150 KB): admits a server that shows its licence file and an `ActivationRequest` signed NOW
  by its installation key (`tunnel-auth.ts`, the platform's own `verifyLicense` /
  `verifyActivationRequest` / `evaluateLicense`): the request names the licence's installation,
  is within ten minutes of the relay's clock, the licence is usable and has `integrations.link`,
  not past its own end (`featureEnds`, 2026-12-04 — the yearly subscription); an open tunnel is
  closed at the first ping after that end or the licence's (`tunnelUntil`).
  Refusals say why (`not-included`, `expired`, `licence`, `clock`, `other-installation`).
  The upgraded connection then carries HTTP/2 with the relay as the CLIENT: each connection a
  phone makes becomes one CONNECT stream, piped untouched — pages, API, uploads, the socket.
  A newer tunnel for a laboratory replaces the older one. `/health` gives a count, never names.
  Nothing is stored or logged but tunnels opening and closing.
- **The server** (`server/space-link.js`): `SpaceLink` dials out (`space-link-request.js` signs
  the request — its `canonicalJson` MIRRORS the backend's), pings every 25 s, reconnects by
  itself (1 s after a drop, slower after failures, minutes after a refusal no retry fixes).
  `linkSite` is an HTTP server with no port: the streams are handed to it as connections. An
  unlinked device gets only the *link this device* page (a plain form, no script); a linked one
  carries the `space_link` cookie (HttpOnly, Secure, SameSite=Lax, 400 days; only its hash is
  kept, in `secrets\link-devices` — apart from the LAN's PCs) and gets the lab app, its API and
  its socket through `serve-lab.js`, the same code the LAN gateway now uses. The supervisor
  runs it while server.json's `link.enabled` is on (taken within one health check, no restart)
  and the licence allows it, never on damaged program files, after a move online, or without
  the lab build; `status.json → link` says how it stands and lists the devices.
- **This PC → Space Link** (lab app `modules/this-pc/space-link-tab`): the state in words, the
  address, *Switch on / off* and *Link a device* / *Remove* — each through the shell's own dialog
  and then Windows (`admin.js link-on | link-off | link-pair | link-devices | link-revoke`). The
  code is shown in a small window of the shell's own (`src/main/link-code-window.js`: no script,
  CSP `default-src 'none'`, a `data:` URL with no bridge) with the address and a QR of
  `<address>/link/pair?code=…`: scanned, the phone opens the link page with the code filled in, one
  tap left. The QR is drawn by the server with the lab API's own encoder (`qrcode`, already in every
  bundle) and the patient link's own function, mirrored in `server/qr-path.js`. Never handed to the page.
- **The platform**: `tools/deploy-link.sh` — its own certificate (`*.link.spacea.dev`), its own
  nginx file (`00-spacea-link`), `MemoryMax=128M`. **Moving it to its own server** is that script
  with `SERVER_HOST` set and the `link` / `*.link` DNS records moved; nothing in any laboratory
  changes (`src/shared/platform.js` names only the host).

**Simple first, on purpose.** TLS ends at the platform's nginx: what passes is encrypted on the
internet both ways, but the platform's server is where the two halves meet — as every cloud
laboratory's data lives there already. On a server of its own the relay can own port 443 and pass
TLS untouched to a certificate on the laboratory's PC (DNS-01 through the platform), so not even
the platform could read it; not built.

**Found while proving it.** Node's HTTP server writes its headers as latin1 STRINGS, and an
HTTP/2 stream does not decode strings: through the real relay, the real lab API's answers (~20
headers) arrived with their first 16 bytes as garbage — "Expected HTTP/" on the phone — while a
static file's few headers passed. Every stream handed to `linkSite` is wrapped by `bytesOnly`
(strings become bytes before they reach the stream). Also fixed on the way: an upgraded socket
left HALF-OPEN on the API after its client went (`serve-lab.js upgradeToApi`, the gateway too).

### Proved (D38)

| What | Result |
|---|---|
| Backend `apps/link/src/relay.spec.ts`: admitted with Space Link or `all`; refused, with the reason, for no headers, another key, another installation's request, a request an hour old, no Space Link, an expired licence, an altered licence; the host read off `<code>.link.spacea.dev` only; 503 until the server dials in, then a GET, a 2 MB upload, 25 at once, another laboratory's name not reached, 503 again after it goes; an upgraded socket both ways; a newer tunnel replacing the older; `/health` a count | 9/9 |
| `test/space-link.test.js`: the request's canonical bytes and signature; `linkAllowed`; the address and a released relay never overridden; the code (no code, bad, wrong, loose typing, label as name, used once, five tries, revoked); the whole way over real sockets (link page, refused API, the code, the cookie, lab files, API with the cookie stripped and the client's address, socket refused then joined, API socket closed after, a removed device refused, a dropped tunnel back by itself); strings written as bytes, and every stream wrapped; ten attempts a minute; refusal and unreachable named; admin.js on/off/pair/devices/revoke | 11/11 |
| `test/space-link.test.js`, the QR: identical to the lab API's own `qrPath` (its build) for the same link; none without an encoder; the code's window escaped, no script, CSP none; the link page filled from `?code=` and nothing else reflected. The window rendered in Electron and looked at | 3 more: 14/14 |
| The REAL relay (`dist/apps/link`) with a licence signed by a test key: one without Space Link refused (`not-included`); the server's own signed request admitted; through it, the link page, a code, the real lab build (index, a 119 KB script cached immutable), the real lab API on 5010 (`/health`, `/auth/login-context`), `/health` counting one; switched off → the "not connected" page (scratchpad `link-proto/e2e.js`) | 11/11 |
| Lab `this-pc.smoke.spec.ts` (tab only with a capable shell; connected, address, devices, *Link a device* through the shell; off → *Switch on* through the shell; licence without it; refused and unreachable in words; a server before 1.1.19); every key in both bundles. Portal `tenant-licence.smoke.spec.ts` | 76/76 with patient-access · 27/27 |
| The whole desktop suite (the gateway on `serve-lab.js` included) | 310 pass, 0 fail |

**Not proved:** on the real platform (not deployed: DNS, certificate, `deploy-link.sh`); from a
real phone over a mobile network; an installed 1.1.19 server (not built); a lab sign-in and a day's
work through the tunnel on a slow line (the 2 MB upload and 25 parallel requests are the only
load measured); the elevated *Switch on* and *Link a device* clicked in the packaged app; a real phone scanning the QR.

## Working without internet: the branch copy (D37)

**Why.** An online laboratory stops entirely when its line drops: no registration, no result, no
report — only the analysers' results survive, on the connector's disk queue
(`src/connector/queue.js`), where nobody can see them. Laboratories in the provinces lose the line
often, and until now the only answer was "buy offline". D37 lets the online one survive it.

```
THE CLOUD ANSWERS                                 THE CLOUD DOES NOT
branch PCs ──HTTPS──▶ cloud (the truth)           branch PCs ──LAN, pinned──▶ branch copy (one PC)
                        │ the laboratory's                                    │ what was done here,
                        ▼ change feed                                         ▼ row by row
                 branch copy follows              the cloud answers ─▶ the copy sends ─▶ PCs back on the cloud
```

**One copy per branch, not per PC.** Reception registers, the bench enters results, the desk
prints: three PCs that must see the same visits while cut off. So one PC of the branch — the one
that is always on — holds the copy (the server bundle as it is: MongoDB and the lab API, D19/D23),
and the others reach it over the LAN as clients reach a host today (Phase 4: pairing, the pinned
key, the device token). A branch with one PC is its own copy.

**What the copy holds.**

- Everything the program needs, whole: the laboratory's profile, logo, signatures and stamp;
  branches, users and roles; the catalogue with its prices, price lists and contracts; report
  designs and letterheads; doctors and referrers; analysers and their mappings; settings; and the
  platform library a cloud laboratory reads from the platform's database (taken the way D30 takes it).
- Every patient — small rows, and a returning patient must be found by phone or name.
- The branch's working visits: every open one, and the last N days of finished ones with their
  results, payments and pictures — enough to reprint and to answer "is my result ready" (Q9). Older
  visits are read online; offline the screen says so instead of showing nothing.

Taken whole at the first sync (the owner's "saved the first time"), then kept current by the feed:
a price changed online reaches the copy within seconds while the line is up. A copy whose PC was off
for longer than the feed keeps catches up by a full sync, never by guessing.

**Changed offline: the day's work only.** Patients, visits, samples, results, payments, expenses.
The catalogue, prices, contracts, designs, users, roles and settings are read-only on the copy and
changed online, where they flow to every branch's copy — which removes most conflicts before they
can happen (Q12).

**Pull: a change feed per laboratory.** The cloud's MongoDB is a replica set (`rs0` in
`docker-compose.prod.yml`), so a change stream can write each change of a laboratory's rows to a log
of its own, numbered; the copy asks "after N" and applies in order. A log, not `updatedAt > since`:
a deletion or a TTL removal leaves nothing to compare, and a clock is not an order.

**Push: rows, keeping every `_id`, as the move online does (Phase 6).** Offline, the copy's API runs
the same rules as the cloud's and writes ordinary rows, recording for each row it changes the version
it started from. When the cloud answers, they go to a receiver built on the migration one —
canonical EJSON, upsert by `_id` AND laboratory, files stored at their key — which takes a row only if
the cloud's is still at the version the copy started from. ObjectIds made on a PC never clash with the
cloud's. *Replaying the requests* instead was considered and rejected: the cloud would make new ids
for everything the later requests point at, and a request it refuses after the patient left with a
printed report has nowhere to go.

**What can conflict, and what cannot.** A patient, visit, payment, expense or result entered
offline is a NEW row: nothing to clash with. A row changed on both sides while cut off — a visit
edited from another branch, say — is not settled by a rule: it goes to an *After the outage* list
with both versions side by side, the cloud's kept until someone chooses. A result is never
overwritten silently. Money is added as rows of its own, never edited, so totals add up on both sides.

**Numbers.** Patient, visit and invoice codes come from one atomic counter per laboratory
(`generateCode`, `code_counters`: `P-`, `V-`, `INV-`, unique per laboratory), and a visit's code is
printed on its tubes and read back by the analysers: it can never change after the fact, so it cannot
be "fixed at sync". The copy therefore holds a BLOCK of each, reserved for it by the cloud while
online (Q11), and takes offline numbers only from it; the cloud's counter skips reserved blocks. A
block running low is said on screen while there is still line to refill it.

**Signing in offline.** Cloud tokens are signed with the platform's one `JWT_SECRET`
(`libs/common/src/config/jwt.config.ts`), which never leaves the cloud, so a cloud session cannot be
checked on a PC. Offline, people sign in to the copy with their own password, checked against the
copy's row of their account (as on an offline server today), and the copy signs its own tokens with a
secret of its own. A password changed or a user disabled online reaches the copy through the feed.

**Moving between the two.** The desktop app already probes its server. When the cloud stops
answering — several probes, not one — the window says so and moves to the copy's address, as a LAN
client's does, with a sign-in. What was being typed when the line dropped is not lost: the open form's
draft goes through the bridge and the copy's page offers it back. On the copy a banner says *Working
without internet — N changes waiting*. When the cloud answers again, the copy sends; once everything
is in, the window returns to the cloud — never with unsaved work on the screen (`liveDocument`'s rule).

**The analysers.** While the cloud cannot be reached, the connector sends to the copy instead, so
results appear and reports print offline. The gateway's message rows travel with the push, so a
message the copy took is answered by the cloud as one it already has — never entered twice.

**What waits for the internet** — said on screen rather than failing: results on WhatsApp (queued on
the copy, sent by the cloud after the push); the patient link and the report's QR (Q10); patients'
home-visit bookings and online sign-ins, which reach the cloud and come to the copy afterwards; other
branches' visits; reports across branches.

**How long.** The copy works offline under a signed LEASE from the platform, renewed at every sync —
the licence's machinery: signed as D20, bound to the PC as D36, with `expiresAt` and `graceDays` —
of about a week. Past it the copy is read-only (the 402 an expired licence gives): a laboratory that
stopped paying cannot carry on on its copy, and one cut off for longer still sees and prints everything.

**Steps** (each worth shipping alone):

| Step | What it gives | Writes to the cloud |
|---|---|---|
| 1 | The copy, the feed, moving between the two; offline the branch FINDS patients, sees its visits and results and REPRINTS reports | Nothing |
| 2 | Working offline on a one-PC branch: registration, payments, results; number blocks; the push with the version check; *After the outage* | Yes — the receiver |
| 3 | Several PCs per branch: the copy on one, the others its LAN clients while the cloud is down; the analysers to the copy | Through step 2 |
| 4 | WhatsApp after the outage; the lease; the portal's view of each laboratory's copies (last sync, changes waiting, blocks left) | — |

Step 1 alone removes the worst moment of an outage today: a patient at the desk, and a report nobody
can print again.

### As built (2026-12-02): steps 1, 2 and 3

The owner, 2026-12-02: "we do not stop the customer working if the internet cuts on them; the data
is kept until the internet returns and is synced to their account". Built in the backend
(`apps/lab/src/copy` — the shared rules and the cloud's side; `apps/lab/src/offline/copy` — the
copy's), this app (`server/copy.js`, `setup.js --copy-of`, `src/main/branch-copy.js`) and the lab
app (`core/copy`, `modules/working-offline`, *This PC → Working without internet*). Contract:
`apps/lab/src/copy/FRONTEND.md`.

- **The feed.** One MongoDB change stream on the cloud (any process; a 30-second lease in
  `copy_feed_state` keeps it to one) writes each change of a laboratory that HAS a copy to
  `copy_changes`, numbered, kept 30 days. It runs only while some laboratory has a copy. History
  lost (the oplog rolled past the resume token) starts a new EPOCH, and every copy takes the
  laboratory whole again — never a guess.
- **What a copy holds** is worked out from the lab API's own models: the laboratory's row, its code
  counters, the platform library, and every collection with a `tenantId` — the WHOLE laboratory,
  every visit (Q9, for now) — less `NEVER_COPIED` (sessions, logs, the bell, billing, WhatsApp, AI
  keys, patients' access codes and photos, analyser messages, …). A new collection is copied by
  itself; one that must not be goes into `NEVER_COPIED` (`copy-format.ts`).
- **The copy** is this PC's server installed with `--copy-of=<the cloud lab API>`: no owner, no
  password, no licence, no backups — the cloud keeps the laboratory. It proves who it is with an
  activation request signed by its installation key (D20's machinery), fresh for ten minutes, for a
  copy the laboratory registered (`POST /branch-copies` from *This PC*) and has not removed. It takes
  the laboratory a collection at a time, then asks the feed every five seconds. While the cloud
  answers it refuses every write (402 `following`); the window shows the cloud.
- **Moving.** The app looks at the cloud every 10 s on a PC holding a copy. Two misses, or the cloud
  not loading at all, and a copy that has held the laboratory whole (`firstSyncedAt`) → the copy is
  asked to go local (it refuses while the cloud answers IT), the server's own lab build is served on
  127.0.0.1:4310, and the window shows it: a sign-in with the same passwords. The copy also goes
  local by itself after 30 s without the cloud.
- **Offline**, the copy takes the day's work only (Q12): `/visits`, `/patients`, `/results`,
  `/payments`, `/invoices`, `/expenses`, `/critical-alerts`, `/doctors`; anything else is 402
  `online-only`. Every change to those collections is listed in an outbox by a change stream on the
  copy, with the version the row had BEFORE (MongoDB pre-images, which the supervisor turns on as
  root — `COPY_PUSHED` mirrors the backend's `PUSHED`).
- **Numbers** (Q11): the cloud reserves 500 patient, visit and invoice codes and 100 expense codes
  per copy, topped up when half is used, and its own counter jumps past them. Offline codes come
  from those blocks only; a kind used up is 409 `no-numbers`, and the banner warns below 50.
- **The push.** Whenever the cloud answers a copy working on its own, the outbox goes, 200 rows at a
  time. A row is taken only if the cloud's is still the version the copy started from (or new);
  otherwise both go to `copy_conflicts` and the cloud's stays — *After the outage* on
  `/working-offline` shows them field by field, and a person keeps one. A unique-index clash (a
  username, a code) is a conflict too. Files a pushed row names follow it.
- **Back.** The window never leaves the copy by itself — a person may be half-way through a visit.
  The banner (and the tray) say the internet is back and offer *Back online*: the copy sends what is
  left, follows the cloud again and catches up, and the window shows the cloud. A copy left working
  on its own while the window shows the cloud (the app restarted, say) is brought back by the app.
- **The branch's other PCs** (step 3) reach the copy through the copy PC's GATEWAY — the LAN
  host's (Phase 4: HTTPS on 8443, private networks only, a certificate each PC pins, a device
  token), switched on with `admin.js lan` (no licence asked of a copy; 25 PCs unless
  `gateway.maxDevices` says otherwise). Each is paired once with a code from the copy's PC (*This
  PC → Working without internet*) and STAYS ONLINE: its pairing is kept in `deployment.host` with
  `copy: true`, which only a client's would hold otherwise, and is dropped when the laboratory's
  address changes. When the cloud is gone it moves to the copy PC's address exactly as the copy's
  PC moves to its own — and takes the branch back online from its banner as well. The gateway names
  the paired PC to the API (`x-space-paired-device`, set by it alone and stripped from what any PC
  sends), and the copy takes "go local", "finish" and "sync" from those PCs (`fromBranch`); its
  signed request stays this PC's alone.
- **Not yet**: WhatsApp waits; the portal has no view of the copies. A row the cloud hard-deletes
  before the feed ever logged it is not passed on (soft deletes are).

### As built (2026-12-03): the analysers, the lease, one copy per branch

The owner, 2026-12-03: an automated laboratory cannot type a day's analyser results in by hand, so
the analysers must save to the copy as the branch does; and close the ways one subscription could
carry another laboratory — "give the offline copy a week only, reset when the internet comes back,
and let each copy overwrite the one before it" (one copy per BRANCH, he chose).

- **The analysers to the copy.** `/instrument-gateway` is the day's work (`OFFLINE_WRITE_ROUTES`).
  The connector follows the window: when the app moves it to the copy, `connectorTarget()` in
  `main.js` points the running connector there (`ConnectorService.retarget`) — this PC's server, or
  the copy PC's gateway with this PC's device credential — with the same key, queue and open lines,
  and its cached configuration kept under the laboratory's own address. It goes back when the window
  returns, or as soon as the copy answers `following` / `removed` (the `copy-following` event). Host
  queries are answered by the copy, which holds the visits registered offline; nothing changes on
  the analyser. `instrument_messages` is PUSHED (still never copied cloud → copy), and the cloud takes
  a pushed message once — one with the same connector and `messageId` is skipped. After each push the
  cloud retries, by itself, every `unmatched_sample` message naming a visit code or tube ID that just
  arrived (`rematchArrived`): a bench PC that stayed online while the branch worked on its copy loses
  nothing either.
- **The lease.** At every contact (hello, push, finish) the cloud SIGNS how long the copy may work
  on its own: a week from now, or until the subscription's grace ends if sooner, with the plan's
  features, read-only and suspended states (`libs/common/src/license/copy-lease.ts`; Ed25519 over
  canonical JSON, a key of its own — `COPY_LEASE_KEY_FILE` / `COPY_LEASE_KID` on the cloud lab API,
  made by `tools/setup-copy-lease-key.sh`, the public half in `COPY_LEASE_PUBLIC_KEYS`). Bound to the
  laboratory, the installation and the PC. The copy keeps the latest; past `until`, a write is 402
  `lease` (reads, reports and printing go on); reaching the cloud again starts the week over. A clock
  set more than 6 h behind the latest time the copy saw is `clock`. Offline the copy's plan is the
  lease's, never its own. A copy whose cloud answers without a lease (no key yet) works only while
  following: `missing`.
- **One copy per branch.** A laboratory with branches names the copy's branch (`branch-required`
  otherwise); registering one REPLACES the branch's earlier copy (`revokeReason: 'replaced'`). The
  replaced copy may still send what it did on its own — its hello, push and files are still answered
  — and takes nothing else: no changes, no numbers, no lease. It learns it at its next contact, sends
  what is left, stops, and shows `removed`; the desktop app never moves a window to it.

**Why these close the loopholes.** A subscription could otherwise keep copies without limit, each a
laboratory that never needs the cloud. Copies are now bounded by the branches the plan prices; none
works more than a week from its last contact with the cloud; and none can be kept alive by a server
answering in the cloud's place, because only the platform's key signs a lease. The cloud's address
is not pinned: it need not be, for the same reason.
- **Not proved:** a copy installed by the packaged app on a real PC (`install.js --copy-of`,
  elevated), and the window switching there; the feed on the production replica set (`rs0`,
  `mongo:7`: change streams and pre-images need 6.0, so both are there).

## Open questions

- **Q1 — Redis.** Decided: D11.
- **Q2 — MongoDB distribution.** Decided 2026-10-15: embedded in the server bundle and updated
  with it (D19). The build ships Community Server's binary unmodified with its licence files and
  refuses Enterprise; whether SSPL suits a commercial installer (or MongoDB's OEM terms are
  wanted) remains a question for counsel, not one the code settles. The
  cloud runs `mongo:7` (`docker-compose.prod.yml`); a move online is a logical copy, so an
  offline 8.0 moving to a 7.0 cloud is not a problem for the data — but the cloud's 7.0 support
  ends 31 Aug 2027.
- **Q3 — Licence private key.** Decided 2026-10-15: on the admin API, so the portal issues (D20).
  The offline signing tool stays beside it, with the same rule. Activation is still by file: the
  laboratory's server never calls the platform.
- **Q4 — Tenant id.** Decided: D13.
- **Q5 — Audit retention.** Decided 2026-10-15: nothing is deleted automatically until a period
  is approved. `AUDIT_LOG_RETENTION_DAYS` (unset or 0 = keep for ever) replaces the 90-day TTL in
  every app sharing `@app/audit-log` — the cloud's included — and the old TTL index is dropped at
  start. The period itself is still the compliance owner's to choose; give an offline server and
  the cloud the same value.
- **Q6 — WhatsApp offline.** Decided: D14, then D28 — it runs on the server PC, while the licence
  includes it.
- **Q7 — Code signing.** Which certificate signs the installers (an OV or EV code-signing
  certificate, or Azure Trusted Signing). Phase 7 is built to take it: `npm run dist:release`
  signs with `CSC_LINK` / `CSC_KEY_PASSWORD` and refuses to build without them. Until then every
  installer is unsigned; the app's own updates check the publisher with the release key (D27).
- **Q8 — D37's price.** Included in every online package (the one-price rule of 2026-11-26), or an
  option? It needs one PC per branch able to carry the server (MongoDB and the API, ~354 MB).
  Built with no plan gate.
- **Q9 — D37's working set.** How many days of finished visits a copy keeps, and whether it holds
  its own branch's visits only (smaller, fewer conflicts) or the whole laboratory's. Built: the
  whole laboratory, every visit — the simplest that is always right; narrow it when a laboratory's
  size asks.
- **Q10 — The report's QR offline.** A report printed on the copy carries none (as an offline
  server's), or the cloud mints patient tokens in advance for the copy's block of visit numbers.
  Built: none, as on an offline server.
- **Q11 — Block sizes.** How many numbers of each kind a copy holds, and what happens when a
  branch runs out while still cut off. Built: 500 patients, visits, invoices; 100 expenses;
  topped up at half; used up → 409 `no-numbers` (the banner warns below 50).
- **Q12 — The day's work only.** Confirm that the catalogue, prices, contracts, designs, users and
  settings change only online (read-only on the copy). Built so.

## Phases

| Phase | Scope | Status |
|---|---|---|
| 0 | Repository audit and plan | Done 2026-10-14 |
| 1 | Configuration model and profiles; API profile and bind address; principal-type checks | Done 2026-10-14 |
| 2 | Shell hardening (the table above); lab app keeps the port in its API address, logs out only when the server refuses a refresh, and no longer logs out on a 403 from a retried request | Done 2026-10-14 |
| 3 | Offline runtime: single-process API mode (D11), the one-laboratory setup, `/health`, encrypted backups with verified restore, the server supervisor and its setup, the standalone profile with a fixed port and the lab app's CSP | Done 2026-10-14 (service registration and MongoDB distribution with Phase 7 / Q2) |
| 4 | Host and clients: the host gateway, its certificate, pairing with pinned keys and device tokens, the firewall rule, the desktop app's host and client profiles | Done 2026-10-14 (first-run wizard and connection indicators moved to Phase 8, with the installer's flows) |
| 5 | Licensing: signed licence, offline provider behind `SubscriptionService.resolve()`, activation, licence screen | Done 2026-10-14 (Q3 default: offline signing tool; the issuing key is generated at deployment) |
| 6 | Move Laboratory to Online: preflight, backup, empty destination, dry run, transfer, verification, cutover, resume | Done 2026-10-14 |
| 7 | Signed installers, updates with rollback, offline installation media | Done 2026-10-15 (Authenticode waits on Q7; MongoDB in the bundle added after the release review, D19) |
| 8 | Full verification and documentation; the first-run wizard and server install, connection indicators, restore into service, the runbook | Done 2026-10-15 (see *Not proved* above) |
| D28 | WhatsApp on the server PC, run while the licence includes it; licences re-issued in the portal and taken by the laboratory online | Done 2026-11-10 (see *Not proved* in its section) |
| D29 | The laboratory server updated by the app that carries it: offered at start, run by the installed updater, the outcome read back | Built 2026-11-17; run end to end on the owner's PC the same day (1.1.0 → 1.1.1 → 1.1.2 → 1.1.3, each kept) |
| D30 | The platform library on an offline server: taken from the platform at activation and by a button, the laboratory's records re-pointed by code, a fresh laboratory starting on the platform's catalogue | Built 2026-11-17; `test/offline-licence-portal.e2e.js` (backend) 49/49 |
| D31 | A printer per kind of job on each PC (*This PC → Printing*); reports and labels print there with no dialog, anything else through it | Built 2026-11-22; `test/printing.test.js` 12/12, `print.service.spec.ts` (space-libs) 5/5, lab `desktop-printing.spec.ts` + *This PC* smoke. Not yet driven on a real printer |
| D38 | Space Link: the relay (`apps/link`), the server dialling out and linking devices with a code, *This PC → Space Link*, `tools/deploy-link.sh` | Built 2026-12-02; not deployed; ships with server 1.1.19 / app 1.0.22 |
| D37 | An online laboratory keeps working without internet: a copy on one PC per branch, the feed, moving between the two, the push, number blocks, offline sign-in, the lease — in four steps (*Working without internet*) | Steps 1–3 built 2026-12-02: backend `test/branch-copy.e2e.js` 56/56 (with the desktop's gateway), `copy-format.spec.ts` + `copy.controller.spec.ts` 12/12; desktop suite 330/330; lab `working-offline.smoke.spec.ts` 17/17. Not released; Q8–Q12 built provisionally (see each); the analysers to the copy and step 4 open |
| D39 | The data on another drive than Windows', chosen at installation, and a laboratory found on a drive continued after a reinstall (*The data on another drive*) | Built 2026-12-07; not released. Existing laboratories stay where they are (moving one is not built) |
| D40 | An offline laboratory's branch servers: the sync engine on the main and the branch (codes by branch, branch forced, the write gate, conflicts, on-its-own and back), `offline-branch` licences and branch keys from the portal, counted against the main licence's branches (*Branch servers* below) | Engine built 2026-12-11; e2e on three servers through the Space Link site, portal specs. `setup.js --branch-of`, the setup window's steps and *This PC → Branch* built 2026-12-12 (desktop `test/branch.test.js`, lab `branch-server.smoke.spec.ts`). Not released |
