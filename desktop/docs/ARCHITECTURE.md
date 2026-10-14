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
hardware bridge: the lab window has no preload, and the connector sends parsed messages to the
API (`/instrument-gateway/*`), which does all the interpreting.

## Decisions

| # | Decision | Status |
|---|---|---|
| D1 | One API build and one Angular build for every edition; editions differ by composition and configuration, never by forked domain code. | Decided |
| D2 | Windows 10/11 x64 only. Server PCs preferably Windows 11 or Windows Server. | Decided 2026-10-14 |
| D3 | The deployment never changes by itself, and changing it needs confirmation in a main-process dialog. | Decided, built (Phase 1) |
| D4 | Every JWT strategy admits only its own principal type. | Decided, built (Phase 1) |
| D5 | Two installers: *Space Lab* (the shell, per user, no admin) and *Space Lab Server* (MongoDB and the API as Windows services, per machine). Client PCs never get MongoDB. | Proposed |
| D6 | The server runs on the official Node LTS under a service wrapper (WinSW), not on Electron's Node: it must run with nobody logged in, and the shell's RunAsNode fuse is to be off. | Proposed |
| D7 | A host gateway is the only LAN listener: TLS with a certificate generated at install, serving the build, `/api/` and `/socket.io/` like the cloud's nginx. The API and MongoDB listen on loopback (Phase 1 made that the offline default). | Proposed |
| D8 | Clients load the screens from the host, so screens and API can never be different versions. | Proposed |
| D9 | Pairing: the host shows a one-time code that commits to its certificate; the client checks it, pins it, and receives a device token the gateway requires. Manual address always. | Proposed |
| D10 | Offline uses the cloud's tenant schema with exactly one tenant, so migration is a filtered copy that keeps every `_id`. | Proposed |
| D11 | No Redis on an offline server: the API gets a single-process mode — an in-memory permission cache, socket.io without the Redis adapter, and a MongoDB-backed job queue that runs the worker's processors in-process. The cloud keeps Redis and BullMQ unchanged. | Decided 2026-10-14 |
| D12 | MongoDB 8.0 on offline servers (7.0 ends 31 Aug 2027; 8.0 runs to Oct 2029), single-node replica set. How it is distributed waits on Q2. | Decided 2026-10-14 (version) |
| D13 | A laboratory's tenant `_id` and code are reserved in the cloud registry when its licence is issued, so migration keeps every id and a code can never clash. | Decided 2026-10-14 |
| D14 | WhatsApp sending is off by default on an offline server; print and save-as-PDF are the local alternative. | Decided 2026-10-14 |
| D15 | The shell's own pages are served from `space-lab://app/`, not `file://`; the `file://` privileges fuse is off. | Decided, built (Phase 2) |
| D16 | The lab window keeps no preload at all. Connection indicators come with host/client (Phase 4), through a read-only status bridge if the page needs one. | Decided |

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
| Only the settings page's main frame gets IPC answers | `isFromPage()` via `answer()` | self-test (preload in another page) |
| Pages the main process writes carry no script (CSP `default-src 'none'`) | `pages.js` | unit tests |
| No DevTools in the installed app | `webPreferences({ packaged })`, menu | packaged self-test |
| Fuses: no RunAsNode, NODE_OPTIONS or `--inspect`; asar-only, integrity-checked; no `file://` extras | `build.electronFuses` | `npm run fuses`; packaged run with `ELECTRON_RUN_AS_NODE=1` |
| An unreadable connector queue is copied aside, never overwritten; writes are flushed | `connector/queue.js` | unit tests |

**Not yet:** a Content-Security-Policy on the lab app itself. It belongs where the app is served
(the host gateway, Phase 3; the cloud's nginx), and has to be proved against print, PDF, Excel
export and the report designer — the built `index.html` carries an inline `onload` (critical-CSS
inlining) and the print service injects `<style>`, so a policy written blind would break them.

## Open questions

- **Q1 — Redis.** Decided: D11.
- **Q2 — MongoDB distribution.** Community Server is SSPL; whether bundling its binaries in a
  commercial installer is acceptable needs your legal review (or MongoDB's OEM programme). The
  fallback is an installer that requires MongoDB to be installed first. Also: which version runs on
  the production server today?
- **Q3 — Licence private key.** In the admin API as a mounted secret (online activation possible)
  or only in an offline signing tool (file activation only). Needed by Phase 5.
- **Q4 — Tenant id.** Decided: D13.
- **Q5 — Audit retention.** `audit_logs` expire after 90 days (TTL index). Keep, or retain longer
  offline (and therefore in the cloud after a migration)?
- **Q6 — WhatsApp offline.** Decided: D14.
- **Q7 — Code signing.** Which certificate signs the installers. Needed by Phase 7.

## Phases

| Phase | Scope | Status |
|---|---|---|
| 0 | Repository audit and plan | Done 2026-10-14 |
| 1 | Configuration model and profiles; API profile and bind address; principal-type checks | Done 2026-10-14 |
| 2 | Shell hardening (the table above); lab app keeps the port in its API address, logs out only when the server refuses a refresh, and no longer logs out on a 403 from a retried request | Done 2026-10-14 |
| 3 | Offline runtime: single-process API mode (D11), first-run tenant, `/health`, server supervisor, host gateway with the lab app's CSP, backup and verified restore, services | Next; distribution needs Q2 |
| 4 | Host and clients: gateway on the LAN, certificate, pairing, device tokens, firewall rule, connection indicators; the first-run wizard for all four setup flows (moved here from Phase 2: two of the four flows do not exist before this phase) | |
| 5 | Licensing: signed licence, offline provider behind `SubscriptionService.resolve()`, activation, licence screen | Needs Q3, Q4 |
| 6 | Move Laboratory to Online: preflight, backup, empty destination, dry run, transfer, verification, cutover, resume | |
| 7 | Signed installers, updates with rollback, offline installation media | Needs Q7 |
| 8 | Full verification and documentation | |
