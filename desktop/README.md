# Space Lab — desktop app

The laboratory's desktop program. Two things in one app, because a lab PC runs
both all day:

- **The dashboard** — the lab app in a window.
- **The connector** — the analysers' lines. It runs in the main process, apart
  from the window: closing the window leaves it in the tray, still receiving
  results. Only **Quit** stops it.

```
analyser ──serial / TCP──▶ connector (this app) ──HTTPS──▶ lab API
         ◀── host query ──                     ◀── orders ──
```

The connector does not interpret a result. It parses ASTM or HL7 into
`{ sampleId, records[] }` and sends that to `/instrument-gateway/*`. The server
decides which visit a barcode belongs to, what an assay code means, and what a
value converts to. A mapping fix therefore needs no reinstall here. The contract
is `D:\Back-End\space-sass\apps\lab\src\modules\instruments\FRONTEND.md`.

**Where it reads is a setting too, so a new analyser is not a release.** Which
field holds the tube (`sampleIdField`), which OBX field names the test
(`hl7.codeField`: OBX.3, or OBX.4 for analysers like Wondfo's Finecare) and
which component (`codeComponent`) arrive with the analyser's config from the
server, and a change reaches a running connector within a heartbeat. The lab
app's analyser form tries them on a real message before they are saved (its
*Reading results* tab — a browser copy of these readers, held to this one by the
cases in `projects/lab/src/app/modules/instruments/reading/reading-cases.json`,
which `test/reading-cases.test.js` runs here). A message the connector can read
**no** result from is not dropped: it is sent with `records: []` and its raw
text, and lands in the inbox as `unread`, with a link to that tab. Only an
analyser whose quirk no setting covers needs code here — then add a setting
for it if the next analyser may share it, and a reading case either way.

## Profiles

What this PC is in the laboratory. The full design, and the phases still to
come, are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

| Profile | The window opens | The connector sends to |
|---|---|---|
| **online** | the laboratory's cloud address (`cloudUrl`) — HTTPS only in the installed app | `serverUrl`; if blank, worked out from the lab address (`https://host` → `https://host/api`) |
| **standalone** | the lab build bundled with the app, served on `http://127.0.0.1:4310` | `http://127.0.0.1:5000`, the server installed on the same PC |
| **host** | like standalone — this PC runs the laboratory server, and also serves it to paired PCs on the network | `http://127.0.0.1:5000` |
| **client** | the laboratory server on the network, its key pinned at pairing | the server's `/api`, with this PC's device credential |

A fresh install has no profile; the first run opens the settings. **The profile
never changes by itself**: a server that stops answering is shown as
unreachable, and the window never falls back to another laboratory. Changing
the profile, or the laboratory's address, asks for confirmation in a dialog of
the main process — the settings page cannot answer it.

Standalone serves the build over HTTP on `127.0.0.1:4310` exactly — the origin
the laboratory server lets call its API, and the one sessions are kept under; a
busy port is explained, never worked around. The lab app works out its API from
the page's own address, and from `127.0.0.1` it finds port 5000 on the same PC:
the **laboratory server** in [`server/`](server/), a Windows service that runs
MongoDB and the lab API, restarts them, and backs up every night. Its setup,
security and tests are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#the-offline-runtime-phase-3).

```cmd
REM the server's own test, live: needs a mongod and a built space-sass
set SPACE_TEST_MONGOD=C:\Program Files\MongoDB\Server\5.0\bin\mongod.exe
set SPACE_TEST_SERVER_ROOT=D:\Back-End\space-sass
npm test

REM the self-test, signed in to a laboratory server running on this PC
set SPACE_LAB_SELFTEST_LOGIN=<serviceCode>:<username>:<password>
npx electron . --self-test
```

## Setting up a lab PC

1. In the lab: **Analysers → Connectors → Add connector**. Copy the **key** and
   the **server address**. The key is shown only once; if it is lost, issue a
   new one.
2. On the PC, open the app (the first run asks for the lab address). In the
   lab app, open **This PC** (هذا الجهاز) — in the menu, or on the sign-in
   screen — then **Analyser connector**: enter the key (and the server address
   when it is not the lab's own), **Test the connection**, then **Save**. A
   different server address asks first, in the app's own dialog.
3. In the lab: add each analyser on the **Analysers** screen. Pick its model so
   the usual settings fill in, choose this connector, then fill in the code
   table (**Suggest from the model**).
4. Set the analyser's own LIS / host settings to match. On the analyser form's
   **Connection** tab, type the analyser's IP, mask and gateway and this PC's
   address on that network (the LIS IP): the form shows exactly what to enter
   on the analyser, and — in this app, on the PC that holds the analyser —
   checks the PC: the LIS IP on one of its adapters, Windows Firewall letting
   the analyser in on that network's type (an analyser's network has no
   internet, so Windows usually calls it Public), and the connector listening.
   **Set up this PC** adds what is missing in one step (Windows asks once):
   the firewall rule for the port, from the analyser's address only; this
   app's own block rules switched off; the LIS IP added beside the adapter's
   addresses (D33 in `docs/ARCHITECTURE.md`).

**This PC → Analyser connector** shows every analyser's line: `listening` means
waiting for the analyser to connect, `connected` means the line is up. It also
shows the queue, the serial ports this PC has, and every message received and
what the server did with it. Those screens exist only in the desktop app (D21 in
`docs/ARCHITECTURE.md`); the app's own settings window — *Setting up this PC*,
drawn by the lab build bundled with the app (D22) — keeps the first run,
installing the laboratory server, and pairing — what has to work before there
is a laboratory to open.

**This PC → Printing** (الطباعة) chooses this PC's printer for each kind of job —
the results report, and the tube labels — and then those print straight there,
with no print dialog (D31). A kind left on *Ask every time* opens the dialog as
before, and so does a printer that is no longer installed (the app says which).
*Print a test page* tries the printer on the job's own paper. A browser cannot do
this: it always asks.

## Supported protocols

| | Notes |
|---|---|
| **ASTM E1381** (low level) | ENQ/ACK, frames with frame numbers 1–7,0, checksum, ETB continuation, NAK and re-send, the six-attempt limit, and contention (when both sides bid, the LIS yields). Used on serial, and on TCP when `lowLevel: e1381`. |
| **ASTM bare records** | `lowLevel: none` — records over TCP with no framing; a transmission ends at its `L` record, or after a pause. |
| **ASTM E1394** (records) | Delimiters are read from the H record. Several tubes in one transmission become one message each. Results are R records, with C records attached as comments. **O.12 = Q** marks a QC run. Escapes are undone. |
| **ASTM host query** | The tube is read from the Q record's Q.3 (bare id, `PID^SID`, or Sysmex `rack^pos^SID^B`). The answer is P and O records, with O.3 echoing the analyser's own specimen field. With nothing to run, the answer is `L\|1\|I` ("no information"), so the analyser moves on. |
| **HL7 v2 over MLLP** (or bare) | One message per OBR in an ORU^R01. The test is read from OBX-3, or OBX-4 (`hl7.codeField`); an empty OBX-3 falls back to OBX-4. A unit written into the value as well (`>200.0 ng/mL`) is taken out of it; a second reading in another unit (`22.02 pmol/L  1.70 ng/dl`) is sent as `alternatives`, exactly as written, and the server enters the one in its parameter's unit with no conversion; an arrow (`↑`/`↓`) becomes the flag H/L. CE values read their text. An ED OBX (a histogram) is blanked in the raw text and sent BESIDE it as an attachment, `{ code, name, data }` with its OBX-5 untouched (≤ 256 KB each, ≤ 12 a tube) — the SERVER reads it, a bitmap or the curve's numbers (`instruments/FRONTEND.md`, "Histograms"), so a new analyser's format needs no reinstall; RP is skipped. Every record carries the name beside its code (`RBC Histogram. Left Line`). NTE becomes a comment. Every message is ACKed (MSA AA), echoing MSH-18. |
| **HL7 host query** | Mindray BS-series style: QRY^Q02 → QCK^Q02 + DSR^Q03 (DSP-21 barcode, DSP-29+ one test each). Any other HL7 query is ACKed and answered "not found". |

Analysers whose preset is marked **proprietary** (their own format, not ASTM or
HL7) need a driver of their own. The analyser form says so.

## Never losing a result

- A result is written to `queue.json` **before** the analyser is acknowledged.
  Each message keeps its own `messageId`, and the server answers a re-sent id
  from its first answer, so sending twice never enters anything twice.
- A batch is cut at 100 messages or about 2 MB, whichever comes first (one
  message always goes): a count with its histograms is a few hundred KB, and
  a hundred of them would be a request the server refuses every time. With
  more than 500 messages waiting, a new one is queued WITHOUT its histograms —
  every result is kept; the pictures are what would grow the queue file.
- The last configuration is cached. The lines open even when the PC starts
  without internet.
- 401 (key refused), 402/403 (plan or subscription), 429, 5xx and network
  errors leave the queue intact and retry later. Only a message the server
  refuses on its own merits (400/422) is dropped, and it is logged. One bad
  message never takes its batch down with it: the batch is re-sent one message
  at a time to find it.
- A host query the server cannot answer is answered "no orders", so the
  analyser moves on.
- **Nothing an analyser does reaches the main process as an uncaught exception.**
  Every socket has an `'error'` listener for its whole life, a reply to a
  connection already gone is dropped, and a message its session chokes on is
  logged (`link.js`). An uncaught exception there is not a crash but worse:
  Electron's modal error box FREEZES the main process — queue, heartbeat and
  every link — until somebody clicks OK. A Finecare sending its history
  (connect, send, reset, 350 times) did exactly that until 2026-11-23;
  `test/link.test.js` replays it.
- A request to the server is bounded as a whole, its reply's body included
  (20 s): a reply that never ends would otherwise hold the queue, and the
  heartbeat behind it, for good.

## Where things are on the PC

`%APPDATA%\Space Lab\` holds:

- `settings.json` — the configuration (`src/main/config/`); the key is encrypted with the Windows keychain (`safeStorage`)
- `settings.json.bak` — the last good copy. A file that cannot be read is copied aside as
  `settings.unreadable-<time>.json` and never overwritten; the app restores the backup, or
  starts as a fresh install, and the settings window says which. To start over by hand, quit the
  app and delete `settings.json` and `settings.json.bak` — the connector's queue is not in them.
- `connector\queue.json` — messages waiting for the server
- `connector\config-cache.json` — the last configuration, used only for the same server and key
- `connector\logs\connector-YYYY-MM-DD.log`
- `errors\errors-queue.json` — the app's own failures (an uncaught exception in the main process,
  a window or helper process that crashed) waiting for the platform's *Error reports*
  (`src/main/error-reporter.js`): at most 100, the Windows account name taken out of every path,
  removed once the platform takes them. Never the lab page's errors — the page reports those to its
  own API.

## Developing

```cmd
cd desktop
npm install
npm test                     REM protocol, queue, service and real-socket tests
npm start                    REM run the app
npx electron . --self-test   REM hidden windows, throwaway settings: checks the shell and exits
```

If Electron starts and stops with `Cannot read properties of undefined (reading 'setPath')`, the
shell has `ELECTRON_RUN_AS_NODE` set (an editor's terminal can inherit it), and Electron is
running as plain Node. Clear it with `set ELECTRON_RUN_AS_NODE=` and run again.

### The analyser simulator

`tools/simulate.js` plays an analyser over TCP. Use it to try a lab's setup
before the real analyser is cabled.

```cmd
node tools/simulate.js --port 5100 --sample V-00070 --results WBC=7.2,HGB=14.1
node tools/simulate.js --port 5100 --sample V-00070 --query
node tools/simulate.js --port 5600 --protocol hl7 --code-component 1 --sample V-00070 --results 1=5.1
node tools/simulate.js --port 5600 --protocol hl7 --sample V-00070 --query
node tools/simulate.js --port 5600 --protocol hl7 --code-component 1 --sample V-00070 --results 6690-2=7.2 --histograms bitmap   # or data
```

`--listen` is for when the connector is the TCP **client**. `--lowlevel none`
sends bare ASTM records.

### Building the installer

```cmd
cd ..
npx ng build lab
cd desktop
npm run dist
```

`npm run dist` copies `dist/lab/browser` into `app-bundle/lab` (without source
maps), then builds an NSIS installer into `release/`.

Before shipping a build, check it as it will run:

```cmd
npm run dist:dir                                       REM the same app, unpacked, in release\win-unpacked
npm run fuses                                          REM reads the fuses back out of the .exe
"release\win-unpacked\Space Lab.exe" --self-test      REM the self-test, inside the installed form
```

**The fuses** (`build.electronFuses`) are flipped inside the binary while packaging: no
`ELECTRON_RUN_AS_NODE`, no `NODE_OPTIONS`, no `--inspect`, code only from an integrity-checked
`app.asar`, no extra `file://` privileges, encrypted cookies. A virus scanner holding the fresh
`.exe` can make that step fail with `EBUSY` while the build carries on and produces an unfused
binary — `npm run fuses` is how you find out. Build again if it reports FAIL.

`npmRebuild` is off: serialport ships an N-API prebuilt that Electron loads as it is, and
rebuilding it would need Python and a C++ toolchain on the build machine for nothing.

**Signing.** `npm run dist` builds an unsigned installer, for testing. A release is built with
`npm run dist:release`, which **refuses to finish unsigned**: electron-builder takes the
certificate from `CSC_LINK` / `CSC_KEY_PASSWORD` (which certificate is open question Q7 in
`docs/ARCHITECTURE.md`). Windows SmartScreen warns about an unsigned installer, and rightly so.

### Publishing a release — the app updates itself

Installed apps look for a newer release on the platform (`https://portal.spacea.dev/api/desktop/latest`)
a little after they start and every six hours, and offer it — the tray, a Windows notification, and
*This PC → Updates* in the lab app. They download and install it only when someone says so, and
only an installer whose size and SHA-256 are signed by a **release key built into the app** (the
same keys as server bundles, `server/update-keys.js`) — D27 in `docs/ARCHITECTURE.md`.

```cmd
REM after npm run dist (bump "version" in package.json first: only a NEWER version is offered)
npm run release:publish -- --installer="release\Space Lab Setup 1.0.1.exe" --key=E:\space-lab-update-2026-1.pem --kid=2026-1 --notes-ar="…" --notes-en="…" --upload
```

It signs `latest.json` (version, installer name, size, SHA-256, notes), refuses a key that is not
the one `update-keys.js` holds under that id, and uploads over ssh into `~/desktop-releases` on the
platform host — the installer first, its SHA-256 checked there, then the manifest — and reads it
back through the public API as an installed app would. Without `--upload` it only writes the signed
files. Nothing tells the laboratories until an operator does: the portal → *Desktop app* →
*Notify all customers* (a notification in every user's bell; the admin API's
`apps/admin/src/modules/desktop-releases/FRONTEND.md`).

### Building the server and the installation media

The laboratory server ships as a **bundle** — one version of everything it runs, its manifest
signed with the release key (`server/bundle.js`; `docs/ARCHITECTURE.md`, Phase 7):

```cmd
REM the update keys exist (2026-1, standby 2026-2: server\update-keys.js); their private halves
REM live on encrypted media — E: below — plugged in only for this

REM each release: both repositories built first (npx nest build lab; npx nest build whatsapp; npx ng build lab)
npm run server:bundle -- --version=1.4.0 --out=D:\release\server-1.4.0 --sign-key=E:\space-lab-update-2026-1.pem --kid=2026-1 --mongodb=D:\mongodb-win32-x86_64-windows-8.0.x
npm run bundle:server -- --bundle=D:\release\server-1.4.0 --winsw=D:\tools\WinSW-x64.exe
npm run dist:release
npm run media -- --installer="release\Space Lab Setup 1.0.0.exe" --bundle=D:\release\server-1.4.0 --winsw=D:\tools\WinSW-x64.exe --out=D:\release\media-1.4.0
```

**A light server update (D32).** Node, MongoDB and the API's modules seldom change, so an update
need not carry them: a LIGHT bundle is the release's own signed manifest with only the files that
changed since an earlier release (1.1.7 over 1.1.6: 10 MB of 354). Build the FULL release as always —
it is what media, first installs and repairs use, and what a light one is cut from — then:

```cmd
node tools/light-bundle.js --full=C:\SpaceLab-release\<date>\server-1.5.0 --base=C:\SpaceLab-release\<date>\server-1.4.0 --out=C:\SpaceLab-release\<date>\server-1.5.0-light
npm run bundle:server -- --bundle=C:\SpaceLab-release\<date>\server-1.5.0-light --winsw=…   REM report says LIGHT
```

Nothing is re-signed: the server takes each file the light bundle leaves out from what it has
installed, only if that file's bytes hash to the signed value, and verifies the whole version as for
any bundle. It updates servers whose updater assembles (every release from the first that does — the
tool says when the base predates it) and that have the base's unchanged files; anywhere else *This
PC → Updates* says the full installer is needed, and nothing stops. A light installer never
installs a new server: keep the FULL installer for new laboratories and for the media.

**One download for a laboratory with internet.** `npm run bundle:server` puts the signed server
bundle and WinSW INSIDE the next installer (`app-bundle\server-media` → `resources\server-media`),
after checking every file against the keys this app trusts. That installer is all an offline
laboratory needs when its server PC can reach the internet while it is installed: the setup
screen uses the server it carries (nothing to choose) and takes the **activation key** from the
portal — the laboratory is looked up and the server licensed online (D23 in
`docs/ARCHITECTURE.md`; `docs/OPERATIONS.md`). Every `npm run dist*` says whether the installer will
carry a server; `npm run bundle:server -- --none` builds one without.

The media folder is what a laboratory without internet receives: the desktop installer (every
PC), the server bundle (the server PC), WinSW (the service wrapper, from github.com/winsw/winsw),
a README in Arabic and English, and `SHA256SUMS.txt`. **MongoDB is inside the server bundle**
when it is built with `--mongodb=<MongoDB Community Server folder>` (8.0 for production): its
`mongod.exe` and licence files go into `mongodb\`, its version into the signed manifest, and the
installer uses it with no question asked. An Enterprise build is refused for any signed bundle
(it is never redistributed). Point `--mongodb` at MongoDB's **zip package**, unzipped — not a
folder its MSI installed: `mongod.exe` imports the Visual C++ runtime, which Windows does not
include, and only the zip carries its installer (`vc_redist.x64.exe`). It travels in the bundle
and runs only on a PC where `mongod` does not start without it; a signed build refuses a
`mongod` that needs it when it is missing. Updates bring the next MongoDB release with them, one release at a
time, and never raise the data's compatibility version themselves — `server/mongodb.js` holds
the rule and the explicit `raise-fcv`.

**On the server PC** the desktop app installs it: Settings → *This PC is the laboratory's
server* → choose the media folder → the laboratory setup key from the portal, the owner's
password, the recovery passphrase → Install (Windows asks for administrator rights). By hand,
elevated: `node <media>\server\server\install.js --bundle=<media>\server --winsw=… --mongod=… …`
(see the file's header).

**Updating a server** — elevated, with the laboratory working until the switch:

```cmd
"C:\Program Files\SpaceLab\Server\current\node\node.exe" "C:\Program Files\SpaceLab\Server\current\server\update.js" apply --bundle=E:\server
"C:\Program Files\SpaceLab\Server\current\node\node.exe" "C:\Program Files\SpaceLab\Server\current\server\update.js" status
"C:\Program Files\SpaceLab\Server\current\node\node.exe" "C:\Program Files\SpaceLab\Server\current\server\update.js" rollback
```

`apply` installs the new version beside the running one, backs the laboratory up
(`backups\before-update`), switches, and keeps the new version only if it comes up healthy —
otherwise it goes back by itself and says so.

**The server's own code ships as bytecode, and runs only as released** (D26). The bundle build
compiles it with the bundle's node.exe (`tools/bytecode.js`) and writes its source maps to
`<out>-symbols`, BESIDE the bundle: keep that folder with the release and never ship it —
`node tools/decode-stack.js --symbols=<it> api.log` is how a laboratory's `main.jsc:1:620` becomes
a file and a line. A server whose files differ from its signed manifest starts nothing and reports
*damaged* (`server/integrity.js`); `update.js repair --bundle=<the same release>`, run from the
media, lays it down again. `--plain` builds an unsigned developer bundle without bytecode.

## The security boundary

- **The lab window may only show its laboratory's origin**, compared exactly
  (`src/main/security/url-policy.js`). Its one bridge to this process (`window.spaceDesktop`,
  D21 in `docs/ARCHITECTURE.md`) is what the lab app's *This PC* screens use; the main process
  answers it only for the lab window's main frame at that origin, and never returns a secret. A link elsewhere
  goes to the browser; only `https`, `http`, `mailto` and `tel` are ever handed to Windows, so
  `file:`, `smb:` and `ms-…:` addresses go nowhere. A window it opens is held to the same rules.
- **Permissions:** clipboard-write and full screen, for the laboratory's origin only. No camera,
  microphone, location, notifications, or USB/serial/HID — analysers are the connector's, in
  this process, never a page's.
- **The settings page** is served from `space-lab://app/`, not `file://`, and is the only page
  whose messages the main process answers (`isFromPage`); its bridge is a fixed list of calls.
- **The installed app has no DevTools.** A developer's copy (`npm start`) does.
- `npx electron . --self-test` tries all of this from inside real windows.
