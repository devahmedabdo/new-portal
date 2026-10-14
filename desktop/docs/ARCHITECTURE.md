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
| D7 | A host gateway is the only LAN listener: TLS with a certificate generated on the host, serving the build, `/api/` and `/socket.io/` like the cloud's nginx. The API and MongoDB listen on loopback. | Decided, built (Phase 4) |
| D8 | Clients load the screens from the host, so screens and API can never be different versions. | Decided, built (Phase 4) |
| D9 | Pairing: a one-time code both sides prove over the certificate fingerprint they see; the client pins the key and gets a device token the gateway requires. Issuing codes needs administrator rights on the host. Manual address always. | Decided, built (Phase 4) |
| D10 | Offline uses the cloud's tenant schema with exactly one tenant, so migration is a filtered copy that keeps every `_id`. | Decided, built (Phase 6) |
| D11 | No Redis on an offline server: the API gets a single-process mode — an in-memory permission cache, socket.io without the Redis adapter, and a MongoDB-backed job queue that runs the worker's processors in-process. The cloud keeps Redis and BullMQ unchanged. | Decided 2026-10-14 |
| D12 | MongoDB 8.0 on offline servers (7.0 ends 31 Aug 2027; 8.0 runs to Oct 2029), single-node replica set. How it is distributed waits on Q2. | Decided 2026-10-14 (version) |
| D13 | A laboratory's tenant `_id` and code are reserved in the cloud registry before its server is set up (its licence then names them), so migration keeps every id and a code can never clash. | Decided, built (Phase 6: `POST /tenants/reserve`, the portal's “Reserve for an offline server”) |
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
| `server/admin.js` | `pair`, `devices`, `revoke` — needs administrator rights: the pairing store lives with the secrets. The desktop app on the host runs it elevated (Windows asks). |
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
the platform's Ed25519 private key lives only on the issuing machine (Q3, below), and the server
carries only public keys, by key id.

| | |
|---|---|
| The licence (`apps/lab/src/offline/license/license-core.ts`) | `{ payload, signature }` — Ed25519 over canonical JSON (keys sorted, no spaces). The payload names the laboratory (the tenant `_id` reserved in the cloud, D13, and its code), the edition (`offline-standalone` / `offline-host`), features (`all` or a list), limits (`maxDevices`, `users`, `branches`), `notBefore`, `expiresAt` (or none), `graceDays`, the signing key's `kid` (rotation), and the **installation** it is bound to: the SHA-256 of the installation key's public half. |
| The installation key | Ed25519, made by `setup.js` in the server's secrets (`secretsinstallation-key.pem`, administrators and the service only). Its fingerprint is what a licence is bound to, so a licence file copied to another PC is `other-installation`. |
| Activation, by file | `GET /license/activation-request` returns the laboratory and the installation's public key, **signed by that key** — no patient data, no secret. The laboratory sends it; the supplier runs `tools/license/license-tool.ts issue`, which refuses a request not signed by the installation it names and appends every licence to `issued-licences.jsonl` beside the private key; the laboratory installs the `.slic` from the Licence page or `POST /license`. |
| Enforcement | `LicenseService` is the `ENTITLEMENT_SOURCE` that `SubscriptionService.resolve()` answers from first, so every guard that reads a subscription in the cloud reads the licence offline, unchanged. `valid` and `grace` are full use; **anything else is read-only, never a lockout**: sign-in, reading, printing and export keep working, and so does renewing (`@AllowReadOnly` on the licence routes). A narrower feature list closes those features exactly as a cloud plan does. |
| The host's PCs | The supervisor reads `GET /license` before starting the gateway and at every health check; `maxDevices` caps pairing. An unusable licence, or the standalone edition, allows no pairing. Already-paired PCs keep reading. |
| The clock | The furthest time the server has seen is kept in `offline_license_state` (moved forward at most once a minute, never back). A clock more than six hours behind it is `clock-rolled-back`: read-only until the date is corrected. |
| The screen | `/license` in the lab app (sidebar entry shown only when `/init` says `deployment: 'offline'`): state and what it means, the licence's terms, this server's fingerprint, and the two renewal steps. A refused file says why — the server answers 422 with `errors.license` = the state. |

**What a signature does not do.** It stops anyone forging or altering a licence. It does not stop
someone with administrator rights on the PC from editing the server's JavaScript to skip the check
— nothing that runs on a machine its user controls can — nor a clock set back before first use,
nor a database edited by hand. The licence is a contract's evidence and honest people's protection,
not DRM; the design keeps it from ever costing a laboratory its own records.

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

## Open questions

- **Q1 — Redis.** Decided: D11.
- **Q2 — MongoDB distribution.** Community Server is SSPL; whether bundling its binaries in a
  commercial installer is acceptable needs your legal review (or MongoDB's OEM programme). The
  fallback is an installer that requires MongoDB to be installed first. Also: which version runs on
  the production server today?
- **Q3 — Licence private key.** Built with the safer default: only in an offline signing tool
  (`tools/license/license-tool.ts`), activation by file. Online activation — the key as a
  mounted secret in the admin API — can be added later beside it without changing the licence
  format; say if you want it.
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
| 3 | Offline runtime: single-process API mode (D11), the one-laboratory setup, `/health`, encrypted backups with verified restore, the server supervisor and its setup, the standalone profile with a fixed port and the lab app's CSP | Done 2026-10-14 (service registration and MongoDB distribution with Phase 7 / Q2) |
| 4 | Host and clients: the host gateway, its certificate, pairing with pinned keys and device tokens, the firewall rule, the desktop app's host and client profiles | Done 2026-10-14 (first-run wizard and connection indicators moved to Phase 8, with the installer's flows) |
| 5 | Licensing: signed licence, offline provider behind `SubscriptionService.resolve()`, activation, licence screen | Done 2026-10-14 (Q3 default: offline signing tool; the issuing key is generated at deployment) |
| 6 | Move Laboratory to Online: preflight, backup, empty destination, dry run, transfer, verification, cutover, resume | Done 2026-10-14 |
| 7 | Signed installers, updates with rollback, offline installation media | Needs Q7 |
| 8 | Full verification and documentation | |
