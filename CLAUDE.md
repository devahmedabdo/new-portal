# Space SaaS — frontend workspace

Four Angular applications. The shared libraries they are built from are not in this workspace:
they live in `D:\Front-End\space-libs` and arrive here as linked `@space/*` packages — see
**The shared libraries** below before changing anything in them.

| Project | API | Dev server | Audience |
|---|---|---|---|
| `projects/lab` | Lab API — `http://localhost:5000` | `ng serve lab` (4200) | Lab staff: patients, visits, results, billing |
| `projects/portal` | Admin API — `http://localhost:5001` | `ng serve portal` (4301) | Platform operators: create and manage labs |
| `projects/convoys` | None — offline PWA | `ng serve convoys` (4302) | A convoy team in the field: registration, lab worklist, books |
| `projects/factory` | ERP API — `http://localhost:5002` | `ng serve factory` (4303) | One factory on site: HR, accounting, inventory, users and roles |
| `projects/fitness` | None — offline PWA | `ng serve fitness` (4304) | One person on their phone: meals, calorie and macro targets, the exercise library |
| `projects/party` | Party API — `http://localhost:5004` | `ng serve party` (4305) | Friends watching one video together: a room by code, play/pause for everyone |

**`party` is NOT on the server any more** — removed 2026-11-25 at the owner's request, with its site,
certificate and database, to leave the 2 GB box to the laboratories; the code stays, and
`tools/deploy-lab.sh --party` would install it again. **`party` is a watch party** (`apps/party` on the backend; contract in its `FRONTEND.md`). No
accounts: a name and a `memberId` kept on the device. The ROOM is the truth and every player only
shows it — a click moves the room (optimistically) and the player is then brought to where the
room is, the same path a remote click takes (`party/room-session.ts`); "now" is worked out from
the room's one stored fact and the measured server clock (`party/sync.ts`). Both players (a
`<video>` with hls.js, YouTube's iframe) run without their own controls, so every action goes
through the room. A `blob:` address can never be a room's video — it exists only in the tab that
made it — and both entry points explain how to find the stream behind one (`party/blob-help.ts`).

**`site/` is not an Angular project either**: the product landing for `spacea.dev` (Vite +
three.js, its own `package.json`; started 2026-11-25). All copy lives in `index.html` for search
engines and share previews; the 3D hero loads on idle and never blocks the page. Each laboratory's own page at
`<serviceCode>.spacea.dev` is the lab app's *Lab website* (`/lab-site`), rendered to static HTML by
`libs/shared/src/lab-site` (everything the lab typed escaped — it is served on our domain); the landing,
the factory's move to `factory.spacea.dev` and the labs' hosts go live with `tools/deploy-site.sh`. Read
`site/README.md`.

**`android/` is not an Angular project either**: *Space Lab for Android* (2026-12-09, Kotlin + Gradle, no
AppCompat), a tablet paired with an offline server like a PC — it finds the server by asking `/host/hello`
across the /24, takes the 12-character code, and opens the lab app from the gateway in a WebView pinned to the
server's key, with the `space_device` cookie. Its pairing is `desktop/server/pairing.js` in Kotlin (`Pairing.kt`,
held to it by vectors the server's code made — change both); its own screens are local HTML in
`app/src/main/assets/setup/`. The page's one bridge (`SpaceLabAndroid`, paired origin only) prints through
Android, saves and opens the blobs the page makes. Its `print()` BLOCKS like a browser's, which
`@space/core-print` relies on: WebView's own `afterprint` (sent at every preview) and the page's timers that
come due while the dialog is open are held until it closes — else the 60 s safety net took the job away and the
screen printed instead of the report (`tools/page-bridge.test.mjs`). Each tablet counts in the
licence's `maxDevices`. The release key is OUTSIDE the repo (`C:\SpaceLab-release\android-signing`) — lose it
and no tablet can update. `tools/test-gateway.js` runs the real gateway for the emulator. Read `android/README.md`.

**`desktop/` is not an Angular project.** It is the laboratory's Electron app: the lab dashboard in
a window (the lab's address online, or the bundled `dist/lab/browser` served on 127.0.0.1 offline)
plus the **analyser connector** in the main process — serial/TCP lines, ASTM E1381/E1394 and HL7
(MLLP) parsing, host queries, and a disk queue that sends to the lab API's `/instrument-gateway/*`
with a connector key. Its own `package.json` and `node_modules` (Electron and serialport stay out
of the workspace), its own tests (`npm test` in `desktop/`, plain `node --test`), and an analyser
simulator (`tools/simulate.js`). The connector only PARSES: barcode → visit, code → parameter and
unit conversion happen on the server, so a mapping fix needs no reinstall. WHERE it reads — the tube's
field, the OBX field and component that name the test (`hl7.codeField` is OBX.3 or OBX.4) — is a
server-sent setting as well, tried on a real message in the analyser form's *Reading results* tab
(`modules/instruments/reading/`: a browser copy of the connector's readers, held to it by
`reading-cases.json`, which `ng test lab` and the desktop's `test/reading-cases.test.js` BOTH run —
change a reading rule in both, with a case). A message it can read no result from is sent anyway, as
`unread`, raw text and all, so a new analyser is a setting, not a release. **Histograms the same way**
(2026-11-30): the connector sends an HL7 `ED` OBX untouched, as an attachment beside the message; the
SERVER reads it (`libs/shared/src/labs/instruments/instrument-histograms.ts` — a bitmap becomes a PNG,
or the curve's numbers are kept; which histogram from its name or the analyser's `histogramCodes`; the
dividing lines from records named beside their codes) and puts it on the result; the report draws every
analyser's in ONE frame (`labReportHistogram`, `@lab-shared/reports`), at the top of the column beside
the count. The kind guess is mirrored in `modules/instruments/reading/histogram-kinds.ts` — change both.
`node tools/simulate.js … --histograms bitmap|data` sends a count with them. Read `desktop/README.md`
and the lab backend's `apps/lab/src/modules/instruments/FRONTEND.md` before touching either side.
The desktop editions — online, standalone, LAN host and client — with their decisions, open
questions and phase plan are in `desktop/docs/ARCHITECTURE.md` (installing, licensing, updating,
restoring and moving a laboratory, step by step: `desktop/docs/OPERATIONS.md`); read it before changing the
shell's configuration, its security boundary (the lab window may show only its laboratory's
origin, and its ONE bridge — `window.spaceDesktop`, D21 — is answered only for that origin's main
frame and never returns a secret), or anything the offline server will run. The lab app's side of
that bridge is `core/desktop/desktop.ts` (`DesktopService`, `desktopGuard`) and the *This PC* screens
in `modules/this-pc` — connector, laboratory server, paired PCs, what this PC is, its printers — which exist only
where the bridge does: a menu entry flagged `desktop: true`, and `/this-pc` + `/auth/this-pc`.
**Printing with no dialog (D31)** goes through the same bridge: a print job that passes `kind`
(`report`, `labels`, `invoice`) to `@space/core-print` is handed to the lab app's `PRINT_DISPATCHER`
(`core/desktop/desktop-printing.ts`), which prints on the printer that PC chose on *This PC →
Printing*; no kind, no printer chosen, or a browser → the dialog, as before. A new kind of job
is added in three places: the job's `kind`, `PRINT_KINDS` in `desktop.ts`, and `printing.js` in the shell
(plus `noPrinters()` there). A shell from before a kind answers `unknown-kind` and the job opens the dialog —
so `invoice` (2026-12-02) prints silently only from the desktop app release that carries it.
**An analyser's network (D33)** too: the analyser form's connection tab
(`modules/instruments/network/`) shows what to type into the analyser and, through the bridge's
`analyserNetwork` / `setUpAnalyserNetwork` (`src/main/analyser-network.js`), checks the PC that holds
it and adds what is missing in one elevated step. Its validation is mirrored in `network-settings.ts`
— change a rule in both. Read the firewall through `HNetCfg.FwPolicy2`, never `Get-NetFirewallRule`:
unelevated, that returns no rules at all, and every check would say "missing". The
shell's settings window is the lab app as well (D22): `modules/setup` at `/setup` (first run,
installing the server, pairing), shown from the lab build BUNDLED with the desktop app on
`space-lab://app/` and reached through that window's own bridge, `window.desktop` (`SetupService`,
`setupGuard`). A change there ships with the desktop app: `ng build lab`, then `npm run bundle:lab`.

**An offline server's backups follow the laboratory's schedule and go to its other places** (D34,
server 1.1.11): *This PC → Backups* sets how often (6 h / 12 h / daily / weekly from a time), how
many to keep, and where else — folders on the PC's drives (a USB stick is found again under another
letter by its marker file) and the laboratory's own Google Drive — and brings one back in one step.
A backup is DUE when a scheduled time passed since the last good one (`server/backup-schedule.js`),
never only at the minute: before D34 a PC switched off at night was never backed up. The Drive's
OAuth client comes from the platform (`GET /desktop/google-drive`, env `GOOGLE_DRIVE_CLIENT_ID` /
`_SECRET` on the admin API) — never in the app; its refresh token lives in the server's secrets,
never in the page. A new main-process `require` of a server file goes into `build.files`.

**An offline server's DATA folder is chosen at installation, on another drive than Windows' when the
PC has one** (D39, 2026-12-07; `desktop/server/data-location.js`, `src/main/data-drives.js`): the setup
offers the PC's local NTFS drives (never USB) and picks `<X>:\SpaceLab\server`, so a reinstalled Windows
finds the laboratory there and CONTINUES with it (`install.js --existing` — nothing of the laboratory made
again, no new recovery sheet; the licence reads `other-machine` until the key is reset, D36). Never write
`%ProgramData%\SpaceLab\server` into code: a script takes `--data-dir`, else `defaultDataDir()` (the folder
recorded in `%ProgramData%\SpaceLab\data-location.json`); the shell uses `serverDataDir()`.

**An offline server bundle runs its own code as V8 bytecode, and only as released** (D26).
`tools/bytecode.js` compiles the lab API's `dist`, `server/` and `src/shared` with the BUNDLE'S
node.exe; `server/bytecode-runtime.js` runs each `.jsc` as the module it replaced; and
`server/integrity.js` refuses, at every start and at every load, any file the signed manifest does
not list with that content — a package's included, and the files an ES-module package imports
(`module.registerHooks`). Bytecode keeps no source, so a function's text is blank — except the word
`class ` at each class, which the runtime writes back because NestJS (middleware) and
@nestjs/mongoose (`@Prop` types) read it; without it every request answered 500. So code that ships in a
bundle must not depend on any other part of a function's text, nor load code from outside the bundle;
`integrity.js` requires nothing of ours (it loads before the guard exists) and `bytecode-runtime.js`
stays plain.
A server that refuses its files reports `damaged`; `update.js repair` lays the release down again.

**An offline server runs WhatsApp only while its LICENCE includes `integrations.whatsapp`** (D28):
every bundle carries the cloud's gateway (`dist/apps/whatsapp` — build it with the lab API), and
`server/whatsapp.js` starts or stops it as the licence read at each health check says, on
127.0.0.1:5103 with its own database and a key the supervisor generates. New terms reach a running
laboratory without a file: the portal's *Change the terms* re-issues for the same server, and the
lab app's Licence page (*Check for an update*, or the server by itself every 12 h) takes it from
the platform — `src/shared/platform.js` is the one place the platform's address lives.
Keep every release's `<bundle>-symbols` folder and never ship it: it is the only way a laboratory's
`main.jsc:1:620` becomes a file and a line (`tools/decode-stack.js`).

**Patients read their own results online** (2026-11-27; lab API `/patient-access`, contract in
its `FRONTEND.md`; lab app `modules/patient-access`). Three ways in: the LINK in the WhatsApp result
message (`{{resultLink}}`, else appended), the QR the report prints beside the patient block
(`access.qr` in the report payload — a server-made SVG path), and the phone sign-in with a code
sent on the lab's WhatsApp. **They live on the LAB's own host**, `<code>.spacea.dev` (where its
website is): nginx there serves the lab app's `/r/`, `/results`, `/patient` and proxies only
`/api/patient-access/*` + `/api/client-errors` (`tools/deploy-site.sh`); the app reads the lab off the
host (`labFromHost`, whose reserved names mirror the server's `RESERVED_SITE_CODES`). A code that
cannot be a host falls back to `lab.spacea.dev/patient?lab=<code>`. **The patient IS the phone number
within one lab**: signed in, it sees every patient registered with that number, matched however
reception typed it (`patient-phone.ts`); a link or a QR opens ONE visit only. Never let the code
request say whether a number is registered. A `patient` token is its own principal (no role, refused
by every staff strategy) and the lab app sends it with `patientCall()` (`core/http/patient-call.ts`),
which keeps the staff token and the refresh off it. **Cloud only**: an offline server offers no link
and prints no QR. Staff side: *Connections → Patients' results online* (`/online-results`), and the
report page's *Patient link* for SMS. Routes `/patient` and `/r/:token` sit BEFORE the shell.

**Patients book home visits on the same page** (2026-11-28; lab API `modules/home-visits`, contract in its
`FRONTEND.md`; lab app `modules/patient-access/home-visit` at `/patient/home-visit`, and
`modules/home-visits` for reception at `/home-visits`). A booking is a REQUEST — nothing becomes a
patient or a visit until reception CALLS the number, which is the verification. Its public routes live
under `/patient-access/` (`home-visits`, `geocode`) because that is all a lab's own host forwards.
The phone's location fills the address through OUR server (`geocode` asks OpenStreetMap's Nominatim,
one request a second, cached; only the point is sent) and the map is OSM's own embed — no map script,
no key; show "© OpenStreetMap contributors" beside an address filled from it. The prescription photo is
shrunk on the phone (1280 px, ~150 kB), kept apart from the request (`home_visit_photos`, staff-only bytes),
and DELETED by a TTL index 60 days after booking or 30 after the request closes — never keep it longer. Off by
default; switched on (with a fee and a note) on *Patients' results online*. Either feature alone opens
the patient page: `labs/:code` answers `results` and `homeVisit`.

**A laboratory's page is free for its FIRST YEAR, and the portal follows it** (2026-11-29; admin API
`modules/lab-sites`, contract in its `FRONTEND.md`; portal `modules/lab-sites` at `/lab-sites`, *Lab websites*,
with the count of pages past their year beside it). The year counts from the customer's joining day unless
the operator sets another (`lab_sites.siteUntil`, a paid year). Nothing happens by itself on that day.
**Stop** moves the page aside (`<SITES_DIR>/<code>.held`, a name no host reaches) and sets `heldAt`; while
it is set the laboratory's Publish is refused (`errors.site: 'held'`, the cloud lab API and the
platform's `/activation/site` alike), and **Run** puts the very page back. Never delete a stopped page's
folder: it is the only copy of a cloud laboratory's page as it was published, results button and all.

**A customer is deleted FOR GOOD only from the portal's deleted customers** (2026-11-30; admin API
`GET|POST /tenants/:id/delete-forever`, `tenants:hard_delete`; portal `DeleteTenantForeverModal`). Only a
customer already soft-deleted, after a preview of what goes (rows by collection, PAID invoices, a licence
still in use on a PC, a page online) and the code typed again. It takes everything with its `tenantId` AND
the platform's licence records named `laboratoryId` (`BY_LABORATORY` in `tenants.service.ts` — a new one
goes there), its code counters and its page folder (the one exception to the rule above), and frees the
code: a soft-deleted customer keeps its code taken for ever. Its own row goes LAST, so a delete stopped
half-way is run again from the same list.

**Laboratories send the platform SUGGESTIONS from their own app** (2026-11-29; lab API `modules/suggestions`,
admin API `modules/suggestions`, contracts in their `FRONTEND.md`; lab app `/suggestions` from the header's user
menu — every user, no permission; portal *Customer suggestions* `/suggestions`). The state is `suggestionState`
(new → reviewing → planned → in_progress → done, or declined) — never `status`. A change of state or reply rings the
author's bell (`notification.suggestion.changed`, `data.kind: 'suggestion'` → `/suggestions?open=<id>`); the
portal's `internalNote` never reaches the laboratory. An offline laboratory's live on the platform, relayed by its
server (`/activation/suggestions…`), which polls for answers and rings its own bell (server 1.1.12).

**A laboratory chooses how its visits run** (2026-12-02; lab API `modules/labs/visit-settings`, contract in its
`FRONTEND.md`; lab app *Settings → Visit settings* at `/visit-settings`). Nine switches, all OFF by default (how
every laboratory worked before): results before collection, hide «collect», hide «approve», print / send on WhatsApp
before approval, print the job order / the client's invoice after a NEW visit is saved, one tube per main section
(`tubePerSection`, 2026-12-03 — a CBC and an HbA1c never share an EDTA tube; a section is a category's parent, else itself),
and amend an approved result without a reason (`amendWithoutReason`, 2026-12-06 — the SERVER takes a person's
amendment with none; the entry form asks through `ResultEntryBackend.asksAmendmentReason`). A switch that SKIPS a step
makes the SERVER do it — `hideCollect` collects on save, `hideApprove` approves a person's whole save in their name
(never an analyser's partial one) — so worklists, statuses and the patient's page keep working; never fake a skipped
step in the UI alone. A test whose sample is NOT drawn now (a lipid profile, the patient has eaten) is HELD on the
save — `collectLater`, the «not drawn» toggle on the test picker's basket, offered only with `hideCollect` — and stays
pending until *collect samples* draws it (the button shows whenever something waits); the server refuses a person's
result on it, and a save collects only ITS OWN tests, never one already waiting. Screens read them through `VisitSettingsService` (`core/settings/visit-settings.ts`): `settings()`
in a template or computed, `whenLoaded()` before a request that depends on them (the report's `?unverified=true`). The
job order (`report` kind, A4) and the invoice (`invoice` kind, paper per computer — `InvoicePaperSettings`, a receipt
roll's page is as long as the receipt) live in `modules/visits/print`; *Visit history* (`GET /visits/:id/history`,
who did each step) is `modules/visits/history`. The patient's own page never shows an unapproved result.

**A referring doctor's ASSISTANT earns a commission of their own, and a month is closed on one page**
(2026-12-11; lab API `modules/labs/doctors` and `modules/accounting/monthly-closing`, contracts in their
`FRONTEND.md`; lab app the doctor form's assistant block, the *Doctors' assistants* report at `/analytics/assistants`,
and `modules/accounting/monthly-closing` at `/monthly-closing`). One assistant per doctor, on the doctor's record
(name, phone, a percent of the invoice after discount and before tax, or a fixed amount per visit that billed
something) — paid by the laboratory ON TOP of the doctor, never taken from him; a visit snapshots the terms
(`assistantRate` / `assistantFee`) like `referralRate`. The monthly closing shows the month's money and its PROFIT,
which counts the commissions EARNED (paid or not) and so leaves the commission PAYMENTS out of the expenses there —
never count both. Below it every doctor's month: earned / paid / left, for him and his assistant; a payment is an
EXPENSE (`commissionDoctor`, `commissionParty`, `commissionMonth`; `POST /monthly-closing/payments` only), so the
daily closing counts it on its day, and its amount may not pass what is left. A month closes only once it is over,
snapshots what was earned, and is never reopened; what was PAID stays live. A left below 0 (paid in excess) is shown,
never hidden. The laboratory as a whole, not a branch.

**Every tube drawn has its OWN sample ID, `<visit code>-<n>`** (2026-12-02; the owner's fasting and after-meal glucose
go on one analyser — under one barcode per visit the after-meal tube ran the visit again and wrote over the fasting
value). Given by the server at collection (`sample.barcode`, with `sample.tube`); the collect dialog sends its `tubes`
and may `join` a tube already drawn (an added test run from the serum taken). An analyser reading a tube's ID gets and
fills THAT tube's tests only; the visit's code still names the whole visit (pre-printed labels, visits collected
before). A code may now map to two parameters — the tube decides; where it cannot, the value is refused `ambiguous`.
Once drawn, a tube IS its ID: `sampleGroups(items, visit.code)` groups by it — labels, job order, reject dialog — and
the undrawn by the rule, which mirrors the server's `groupIntoTubes` (`libs/shared/src/labs/sample-tubes.ts`): change both.
With `tubePerSection` both group within a section (`{ bySection }` / `{ sectionOf }`); every caller passes the setting.

**Duplicate patients and doctors are MERGED by a person, never by a name** (2026-12-01; lab API
`modules/labs/merge`, contract in its `FRONTEND.md`; lab app `modules/merge` at `/merge/patients` and
`/merge/doctors`, cards on Settings → Data, a *Duplicates* button and a *Merge* bulk action on both lists.
NOT on the Restore page any more (the owner, 2026-12-09: "the sidebar is enough") — `MergePanel` keeps its
`syncTabs` input from that card).
The list groups names that FOLD alike (`name-fold.ts`: hamza forms, ة/ه, ى/ي, harakat, «عبد ال…»; for
doctors a title too). A review of one name ticks NOTHING by itself and goes through a confirm step listing what
moves. **«دمج الكل» on the list's toolbar merges the WHOLE list** as filtered (the owner, 2026-12-01: 5,000+
names) — a background job (`POST /merge/<kind>/all`, `record_merge_jobs`, polled at `/all/latest`) after a
window with the counts and a box to tick: each name keeps its most-visited file, empty fields are filled from
the others, and files of both sexes take the sex with the MOST VISITS (`auto-merge.ts`, mirrored by
`majoritySex` in `merge-fields.ts`, which a review uses as its default — change both). One
transaction moves every row naming a folded record (`PATIENT_REFS` / `DOCTOR_REFS` — a new collection with
`ref: 'Patient'` or `'Doctor'` goes there; `merge-refs.spec.ts` fails until it does), applies only the fields
the person chose (`profile`), and soft-deletes the others with `mergedInto` — never restored. `record_merges`
keeps each folded record as it was. Permissions `patients:merge` / `doctors:merge`; the owner role is given
both at every API start (cloud and offline), because a system role cannot be edited.

**An offline licence is bound to its PC, and cancelled online to move** (D36, 2026-11-29). The server names its
PC in every activation request (`machine`, a hash — `apps/lab/src/offline/license/machine-id.ts`), SIGNED with the
rest: any schema that parses a request must let `machine` through, or the signature fails. On another PC the
licence is `other-machine` (read-only). *Cancel the licence on this PC* (lab app Licence page) → the platform's
`/activation/release` → the portal's *Licence alerts* (`/licence-alerts`) with the key's Reset. Servers before
1.1.12 send no PC and get the very same answers as before — keep it so.

**Space Link: an offline laboratory reached from phones and branches** (D38, 2026-12-02; backend
`apps/link` — its README is the tunnel's contract; server `desktop/server/space-link.js`; lab app
*This PC → Space Link*; `tools/deploy-link.sh`). The server DIALS OUT to `link.spacea.dev` and keeps
the connection (HTTP/2 inside it, one CONNECT stream per phone connection); each laboratory is
`https://<code>.link.spacea.dev`. A device gets in only once linked with a one-time code from This PC
(shown with its QR in a small window of the shell's own — `link-code-window.js` — never the page; the
QR is drawn by the server with the lab API's own encoder, `server/qr-path.js` mirroring `patient-qr.ts`),
then signs in as anyone. Off until switched on,
and only while the licence has `integrations.link`. **It is a YEARLY SUBSCRIPTION of its own** (the owner,
2026-12-04 — never in a package; WhatsApp is NEVER a subscription: every package and licence has it, and
no preset takes it away): the licence carries its last day as
`featureEnds["integrations.link"]` (`linkUntil` in the portal's terms; `null` = not included, an end at the
issue instant under `features: 'all'`), the portal's licence form has its own box for it and starts it OFF —
a licence from before, with no end, too — and the RELAY refuses a tunnel past that day and closes an open one,
so a server too old to read it is held to it as well. Nothing renews it but a re-issue with a later day. Its request signing mirrors the backend's `canonicalJson` — change both.
Every stream handed to the site goes through `bytesOnly`: an HTTP/2 stream does not decode strings,
and the API's headers arrived as garbage without it. The relay keeps nothing and needs only Node,
so moving it to its own server is the deploy script and two DNS records. Not deployed yet.

**An ONLINE laboratory keeps working when a branch's internet is cut** (D37, 2026-12-02; backend
`apps/lab/src/copy` — the shared rules in `copy-format.ts`, the cloud's feed and `/branch-copies` — and
`apps/lab/src/offline/copy`, the copy itself; contract `apps/lab/src/copy/FRONTEND.md`; desktop `server/copy.js`,
`setup.js --copy-of`, `src/main/branch-copy.js`; lab app `core/copy` (the banner) and `modules/working-offline` at
`/working-offline`, also *This PC → Working without internet*). One PC of a branch holds a COPY — the server bundle
installed `--copy-of` the cloud, no owner, licence or backups of its own — that takes the whole laboratory once and
follows every change from a change feed on the cloud. While the cloud answers the copy refuses every write (402
`following`) and the window shows the cloud; when it does not, the app moves the window to the copy (same passwords),
which takes the DAY'S WORK only (402 `online-only` for the rest) with codes from blocks the cloud reserved
(`OFFLINE_CODES`; 409 `no-numbers`). Once the cloud answers, what was done is sent by itself, a row also changed
online goes to *After the outage* with the online one in force, and the window returns only on *Back online*. A
collection with a `tenantId` is copied by itself — one that must not be goes into `NEVER_COPIED`; a new offline
route goes into `OFFLINE_WRITE_ROUTES` with its collection in `PUSHED` (and `COPY_PUSHED` in `server/copy.js`,
held to it by `test/copy.test.js`) and its generated code in `OFFLINE_CODES`. Control fields cross as plain JSON
(`plain()`), rows as canonical EJSON: an `Int32` broke the copy's signature once. The branch's OTHER PCs (step 3) pair
with the copy's PC through its gateway (`admin.js lan`, a code from *This PC*) and stay online — the pairing lives in
`deployment.host` with `copy: true` — moving to the copy PC's address when the cloud is gone; the gateway names the
paired PC to the API (`x-space-paired-device`, never taken from a PC) and the copy takes go-local / finish / sync from
it (`fromBranch`). **The analysers go to the copy too** (2026-12-03): `/instrument-gateway` is the day's work, the
connector follows the window (`connectorTarget()` in `main.js`, `ConnectorService.retarget` — same key, queue and lines;
its config cache stays under the cloud's address), `instrument_messages` is PUSHED (taken once online), and after a push
the cloud re-matches its `unmatched_sample` messages for the codes that arrived (`rematchArrived`). **One copy per
branch, a week at most** (the owner, 2026-12-03): a laboratory with branches names the copy's branch and a new copy
REPLACES that branch's old one (`revokeReason: 'replaced'` — it sends what it holds, then takes nothing: phase
`removed`); and the copy writes only under a LEASE the cloud signs at every contact — a week from then, the plan
inside, Ed25519 with a key of its own (`libs/common/src/license/copy-lease.ts`; `COPY_LEASE_KEY_FILE` on the cloud lab
API, made by `tools/setup-copy-lease-key.sh`, its public half in `COPY_LEASE_PUBLIC_KEYS` — EMPTY until then, so no
copy can work offline before that key exists); past it a write is 402 `lease`. A replaced or removed copy answers
402 `removed`.

**An OFFLINE laboratory's branches each run their own server** (D40, 2026-12-11; backend `apps/lab/src/offline/branch`,
the main's side is D37's `apps/lab/src/copy/cloud` run with `hubRole()` = `main`; contract `apps/lab/src/copy/FRONTEND.md`
*BRANCH servers*; portal *Branch servers* in the customer's licence panel). A branch server always works on its own and
syncs with the MAIN server in the background: its day's work goes up, everyone else's comes down, the main's row in force on a
conflict. What it registers is its branch's whatever was sent (`setServerBranch`), and its codes carry the branch's code
(`V-MAADI-00012`). **Every branch server holds its own licence, `offline-branch`, signed by the PLATFORM** (never the main —
its key is on the customer's PC) with Space Link's last day; the main takes a branch only with one and re-checks it at every
call, the platform issues no more than the main licence's `branches` (unused branch keys hold a place), and the main holds to
the same count. Branch keys sit beside the main key and never revoke it. While it syncs, the catalogue, prices, users and
settings are the main's (402 `errors.branch: 'main-only'`, worded from `lis.branchServer.refused.*`). **Its Space Link ended →
it works ON ITS OWN**, everything writable, nothing synced (the owner: «يكمل شغال من غير مزامنة لانه دافع تمن النسخه»);
renewed, a row it MADE is taken by the main (users, roles, branches excepted), anything else it changed waits for a person
(`copy_conflicts`, `kind: 'own'`). A new day's-work collection goes into `BRANCH_PUSHED` as well as `PUSHED`. It reaches the main
through the main's Space Link, LINKED there with a one-time code like a phone (`POST /branch/link`, the `space_link`
cookie on every call) — nothing new opened on the internet. **The RELAY refuses a tunnel under an `offline-branch` licence**
(`reason: 'branch'`; the supervisor never dials one either): it names the main's code, so its tunnel would take the main's
address. **Installed from the desktop app with the branch's activation key** (2026-12-12; `install.js --branch-of=<main api>`,
`server/branch.js`, `src/main/branch-server.js`): no owner — only the passphrase of its own backups, shown once — profile `host`,
its PCs paired by LAN; it has no users until its first sync, so it is LICENSED FROM ITS OWN PC (`GET /branch/activation-request`
→ platform → `POST /branch/license`, `activateBranch` in `activation.js`). The setup window then shows its steps
(`modules/setup/setup-branch.ts` over the shared `shared/branch-server/branch-server-panel.ts`: licence → the code from the main's
*This PC → Space Link* → the main owner's account picks the branch → first sync), and so does *This PC → Branch* — through the
`branch:*` channels (`branchStatus`, `activateBranch`, `linkBranch`, `mainBranches`, `registerBranch`, `syncBranch` on both bridges).
Change-stream pre-images need a root mongo user: the SUPERVISOR turns them on, at start for `BRANCH_PUSHED` and at each health
check for what `/health` lists as `branch.preImagesWanted`. The lab app knows it by `/init`'s `deployment: 'branch'` (a banner
over every screen, `core/copy/branch-server-banner.ts`); the main's *Branch servers* page is `/branch-servers` (Working without
internet's page with `data.branchServers`). `test/offline-branch.e2e.js` (two real servers, a replica-set MongoDB in `E2E_MONGO`)
is its proof.
**A parameter's formula may read the PATIENT** (2026-12-04, for the eGFR): besides codes, numbers, `+ - * /`
and brackets, a formula has `^`, `MIN(…)`, `MAX(…)`, `AGE` (whole years), `FEMALE` / `MALE` (1 or 0) — from the
visit's reference context, never a parameter, never in `dependsOn` — and `EGFR(<creatinine>)`, CKD-EPI 2021 in
mg/dL, blank under 18 (`adults-only`). The engine is the server's `libs/shared/src/labs/parameters/formula.ts`,
MIRRORED by `@lab-shared/results` (`result-sheet/formula.ts`, the live preview) — change both, with a case in both
specs. Both parameter forms list the tools under the formula (`FORMULA_TOOLS`, `@lab-shared/catalogue`).

**A laboratory's AI is ITS OWN** (2026-12-02; lab API `modules/ai`, contract in its `FRONTEND.md`; lab app
`modules/ai` at `/ai`, *Connections → AI*). Each laboratory connects its own providers — Gemini, Groq,
OpenRouter, OpenAI, Anthropic Claude, Cloudflare Workers AI — with its own keys and quotas; the addresses are
fixed on the server (a connection names a provider, never a URL). A key is typed once, stored AES-256-GCM
(`AI_KEYS_SECRET`, else derived from `JWT_SECRET`), and NEVER answered — `keyHint` (`…abcd`) only; testing and
listing models work on the key being typed, before it is saved. Every AI call goes through the gateway
(`AiService.ask({ purpose, messages, task? })`): the connection, the key, the laboratory's preferences as ONE
system text (`ai-prompt.ts`, the same for every provider — no per-provider tuning), and a usage row WITHOUT the
question or the answer. A feature that uses AI imports `AiModule`, guards on `ai:create`, and calls `ask()`.
Permissions `ai:view|update|test|create`, given to the owner role at every API start; no plan feature.
Its first feature (2026-12-03): «explain the results with AI» in the visit menu beside the job order —
`POST /reports/visits/:visitId/ai-explanation`, which sends ONLY the patient's sex and age with the results (`report-ai.ts`)
and never a name, code, phone or doctor; the lab app's `modules/visits/ai-explain` draws the answer without HTML.
Answers are WRITTEN AS THEY COME (2026-12-03): every `…/stream` route (`ai/ask/stream`, `…/ai-explanation/stream`) sends
newline-delimited JSON — `{t}` pieces, then the plain body with `done: true` — with `X-Accel-Buffering: no` for nginx
(`ai/ai-stream.ts`, `streamWith` in `ai-clients.ts`); the lab app reads it through HttpClient's download progress
(`modules/ai/data-access/ai-stream.ts`) and asks the plain route when a server answers the stream 404.

**The desktop app has TWO download channels** (D35, 2026-11-29). `/desktop/download/latest` is ALWAYS the
full installer — the link to give a new laboratory, and the update every app since 1.0.1 reads.
`/desktop/download/update` is a LIGHT one for laboratories whose server is its base. The release tool, the
admin API and the app each refuse a light installer on the full channel: a laboratory installed from it
would fail. Publish a light one with `--channel=update --base=…` only (`desktop/docs/OPERATIONS.md`).

**The portal's home is ONE request** (2026-12-02; admin API `modules/overview`, contract in its `FRONTEND.md`;
portal `modules/overview`). `GET /overview?tz=` answers customers, subscriptions and their money, the cloud
laboratories' use, what needs an operator and the team — each block only for the permission of the screen it
summarises, ABSENT otherwise, so the page draws what arrived and never a zero for a missing block. Its attention
counts are the modules' own `summary()` services (exported for it), the same numbers the sidebar shows: add a new
count there, not a second request on the page. Money is per currency, never added across them.

**The platform has its OWN WhatsApp number, for selling** (2026-12-06; admin API `modules/whatsapp`, contract in its
`FRONTEND.md`; portal `modules/whatsapp` — *WhatsApp conversations* `/whatsapp` and *WhatsApp link* `/whatsapp/settings`
under Sales). It is a session of the same gateway the laboratories use (`platform`), reached with a key PINNED to it —
`PLATFORM_WA_*` in the admin API's `.env` (never `WA_GATEWAY_*`: one dev `.env` serves every API), written once by
`scripts/wire-platform-whatsapp.js`, which `deploy-lab.sh` runs (`--portal`, `--whatsapp`). The admin API never shows
another session's chat (404). A number nobody knows that writes first BECOMES a prospect (`channel: 'whatsapp'`), and the
gateway's webhook moves a prospect's state FORWARD only — messaged → seen → replied, never past a state a person set; the
judgement (interested, trial, won, lost + reason, follow-up) is the card beside the chat, a PATCH of its own fields.
*Not a prospect* keeps the number out (`whatsapp_ignored`). Built to be driven by the sales agent (instinct) signed in
as an operator: every action a labelled button, `whatsapp:view|create|command`. The prospects list's WhatsApp button and a
demo request's phone open the chat here (`?phone=&name=`) for whoever holds `whatsapp:view`, `wa.me` otherwise.

A tenant token is invalid on the admin API and vice versa. The API-backed apps keep separate
auth contexts, separate permission catalogues, and separate i18n bundles.

**`factory` is the on-site ERP** (`apps/erp` on the backend, port 5002). It is installed once for
one factory, so there is no tenant to resolve: the credentials carry no `serviceCode` and one
origin serves the whole app. Its lookup endpoints are `*/lookup` and return `{ _id, label }` rows
already localized from `x-lang`.

Its contract is **not** in `docs/FRONTEND-API.md` — that file belongs to the two lab-side apps. Each
ERP module keeps a `FRONTEND.md` beside its own controller
(`D:Back-Endspace-sassappserpsrcmodules**FRONTEND.md`), and what CHANGED goes in
`apps/erp/FRONTEND-CHANGES.md`. Read the module's own file before touching its screens.

Two rules the accounting area (`src/app/modules/accounting`) imposes on the UI, because the server
enforces them and a screen that ignores them teaches the user that the app is broken:

- **A posted journal entry is immutable.** Edit and delete are offered on `draft` rows only; the
  correction for a posted one is *Reverse*, which writes a second entry and leaves both in the
  books. An unbalanced DRAFT is a legitimate save — it is *Post* that the imbalance blocks.
- **A reversed entry is still counted**, together with its reversal: the two net to zero only if
  both are counted. Any total computed client-side must include `entryStatus: 'reversed'`.

The chart-of-accounts screen (`modules/accounting/accounts`) is the app's one **CSS-grid table**
rather than a `<table>` or a `provideDataTable` list, and the only screen with a component
stylesheet of its own. Both are deliberate: it reads `GET /accounts/chart`, which serves one level
at a time, so there is nothing to paginate; and the rows share a column track with the
parent-account notice band, which a table cannot express. Money there is masked until revealed and
a zero sits in the account's own nature column — see
`D:Back-Endspace-sassappserpsrcmodulesaccountingaccountsFRONTEND.md`.


**The expenses area (`src/app/modules/expenses`) is not a corner of Receivables**, and the
distinction is the one thing to keep straight there. An expense recorded on credit and a supplier
invoice are both debts, and they clear through **different accounts** — `expensesPayableId` against
`accountsPayableId`. That is deliberate on the server: an unpaid expense sitting in accounts payable
would show in the AP balance and in **no aging list at all**, because `/purchase-invoices/outstanding`
reads purchase invoices and nothing else. So `/expenses/outstanding` is its own screen beside the two
aging ones, and merging them into a single "what we owe" list without saying which document each row
is would leave somebody cancelling the wrong one.

Three more rules the expense screens rest on:

- **The voucher form shows CATEGORIES, never an account picker.** The server resolves the account
  from the category and **snapshots it onto the line**, so a posted voucher's line and its category
  may name different accounts — and when they do, the line is the truth. Show `line.accountId`.
- **Only `taxAmount` is typed.** `subtotalAmount` and `totalAmount` are derived server-side and are
  stripped if sent, and the tax is the **recoverable** half only — an asset, booked to its own
  account and absent from every expense account. A tax that cannot be reclaimed belongs in a line.
- **A `paid` voucher can never be settled by a payment.** It settled itself at the till; allocating
  to one is refused with `allocationExpenseNotCredit`. The payment modal's picker therefore offers
  outstanding expenses only on a `supplier_payment`, and encodes the KIND into the option value
  (`expense:<id>` / `invoice:<id>`) because `submit` sees the form value and not the picker.

**`convoys` has no backend at all** and no auth: it is a recreation of the standalone
`D:\Front-End\Projects\Convoys` app on these libraries, storing everything in `localStorage`
through the signal-backed collections in `src/app/core/data`, and installable as a service-worker
PWA. It still uses the shared list and form machinery — `core/data/local-list.ts` answers a
`provideDataTable` query out of an in-memory array, so search, filters, sorting and paging work
the same way they do on a server-backed screen. Do not go looking for API docs for it.

**`fitness` has no backend either**, and follows convoys' pattern: signal collections
(`src/app/core/local-db.ts`) — persisted to IndexedDB, loaded before the first render, localStorage
in specs — a service-worker PWA, no auth. Today is three `sa-tabs`
(kept in `?tab_url=`): **meals** — logged from a food list, calories and macros worked out from the
quantities and measured against targets derived from the profile (`core/nutrition/targets.ts`;
protein is a GOAL, calories/carbs/fat are LIMITS, and the stop/near/still-needed alerts come from
`core/nutrition/totals.ts`); **exercises** — the day's sets, pre-filled from last time; and
**measurements** — one record per day, whose latest weight becomes the profile's weight (and so the
targets'). Three things to know before touching it:

- **The exercise library is a separate download, reached through a junction.** 1,324 exercises
  (8.7 MB JSON, 1,324 images, 1,324 GIFs — ~150 MB) live in their own folder, and Angular refuses
  asset folders outside the workspace, so `npm run fitness:dataset` links
  `projects/fitness/exercise-db` to it (gitignored, never copied). Without the link the app still
  builds, and the exercise screens say the library could not load.
- **"Offline" includes the whole library.** `ngsw-config.json` PREFETCHES `/exercises/**`, so the
  first visit downloads ~150 MB in the background and the shell shows a banner until the worker takes
  control. That is a deliberate choice (everything usable in a gym basement); do not add media to a
  lazy group without asking.
- **"Estimate with AI" uses the user's OWN Gemini key**, kept in `localStorage`
  (`core/ai/ai-nutrition.service.ts`). The button is one component, `shared/ai-estimate.ts`, always
  shown; without a key its first tap asks for one in place. The previous version of this app
  hardcoded a key in its source — never put one in code, an environment file or the build.
- **Number inputs that save as they are typed go through `shared/typed-number.ts`.** Taken
  literally, "62." is 62, and binding 62 back deletes the point being typed — so only a finished
  number is committed, and an empty field on `change`.
- **A shared plan IS its link, and a backup only ever adds.** "Share plan" packs the week into the
  `#share=` fragment (`core/training/plan-share.ts`) — there is no server to keep it on — and the
  plan page offers whatever arrives there. A backup restore (`core/backup/`) merges by id, except
  `measurements` and `dayLogs`, which are one-per-day and merge by DATE; it never deletes, and it
  re-syncs the profile's weight to the latest weighing afterwards. A new collection must be added
  to `BACKUP_COLLECTIONS` and to the stores `BackupService` injects, or backups silently skip it.

## The shared libraries

**The `@space/*` libraries live in their own workspace, `D:\Front-End\space-libs`, with its own git
repo, `CLAUDE.md` and tests.** This workspace consumes their BUILD: `package.json` links each package
with `file:../space-libs/dist/<lib>`, so `node_modules/@space/ui` is a symlink into
`space-libs/dist/space-ui`. A fix to a component is made THERE, never here: nothing in
`node_modules/@space` is source, and a hand edit there is overwritten by the next build.

- **Work with `npm run watch` running in `space-libs`.** A saved library change is rebuilt in a few
  seconds and `ng serve` here reloads with it. Without the watch, `dist/` holds whatever was built
  last, and that is what `ng build` bundles. The deploy scripts therefore run `npm run build` there
  first, and so should anything else that ships a build.
- **First setup on a machine:** in `space-libs`, `npm install && npm run build`; then
  `npm install` here. The links point at `dist/`, so the libraries must be built before this
  workspace can compile.
- **Import only what a package exports**, and only by its name: `@space/ui`, `@space/ui-entity`, …,
  plus `@space/ui/testing` for `provideSpaceUiTesting()` in specs. There is no deep import and no
  relative path into a library; neither has anything to point at.
- **Everything here resolves through the links, not their targets.** From a target inside
  `space-libs`, a library would find that workspace's own `@angular/core`: a second Angular, which
  breaks dependency injection with `NG0203` at runtime and type-checks against the wrong declarations.
  That is why these four settings exist, and removing any of them fails in a different place:
  - `preserveSymlinks` in `tsconfig.json` covers type-checking and the editor.
  - `preserveSymlinks` in each app's `angular.json` build options covers bundling.
  - `prebundle.exclude` in the serve options lists every `@space` package. Without it the dev server
    caches the packages and never shows a rebuild.
  - `runnerConfig: true` in the test options loads `vitest-base.config.ts`. The test builder does not
    pass `preserveSymlinks` on to Vitest by itself.
- **A new `@space` package needs adding in two places**: a `file:` line in `package.json` and an
  entry in every app's `prebundle.exclude`. Tailwind and the translation check find it by themselves.
- **Tailwind scans the whole `node_modules/@space` scope** (`@source` in each app's `styles.scss`).
  Keep it that way rather than listing packages: a package missing from a list does not fail, its
  components just render without the classes they ask for.
- **The library templates' translation keys ship with each package** as `i18n-keys.json`, and
  factory's `library-translations.spec.ts` checks them against its bundles. (It used to report 141
  `reportDesign.*` keys from `@space/lab-reports`, which factory never renders; that package now
  lives in `projects/lab-shared`, below, and is no longer installed.)

### The laboratory's own shared code: `projects/lab-shared`

**What only the lab app and the portal share lives HERE, not in `space-libs`** (the owner,
2026-11-18: "the shared things of the lab and the portal in a library in this workspace — a step
toward separating the workspaces for the factory, the convoys and so on; the UI libraries, the
control and the select, are what stays a general library"). `space-libs` keeps what any app may
use; `lab-shared` keeps what is a laboratory's, and goes with the lab apps when the workspaces split.

| Import | Folder | Was |
|---|---|---|
| `@lab-shared/models` | `projects/lab-shared/models` | the lab app's `lis.*`, parameter and reference-profile types (re-exported there) |
| `@lab-shared/catalogue` | `projects/lab-shared/catalogue` | `@space/core-lab-catalogue` |
| `@lab-shared/reports` | `projects/lab-shared/reports` | `@space/lab-reports` |
| `@lab-shared/results` | `projects/lab-shared/results` | the lab app's result entry modal, `result-sheet/`, culture entry (2026-11-18) |

- **The result entry form is `ResultEntryModal` from `@lab-shared/results`**, and what stands
  behind it is a `RESULT_ENTRY_BACKEND` each app provides, with no default, in the dialog's
  `providers` where it opens the form: the lab app's `provideLabResultEntry()`, the portal's over a
  sample patient. NOT in `app.config.ts` — a root provider pulls the form into the initial bundle
  (~230 kB) and `ng build lab` fails its 1.40 MB budget (raised from 1.30 on 2026-11-28, when the patient pages' and home visits' Tailwind classes — global CSS, counted in the first load — took it to 1.31; still well under what that mistake adds). The lab's model files RE-EXPORT the
  shared types, so one type has one declaration: change it in `lab-shared`, never by
  redeclaring it in the app.
- **The portal TRIES the form** (template tests → ▶ *Try entry*): a sample patient, then
  `ResultEntryModal` over `GET /catalogue-templates/tests/:id/entry-sheet` with a backend that has
  no `enter` — a trial, with no Save. The server builds that sheet with the lab API's own
  `effectiveParameters` / `resolveReference` / `entrySheet` (`libs/shared`); a rule changed in one
  copy only would make the trial show intervals no laboratory gets.

- **Read from SOURCE, never built**: `tsconfig.json`'s `paths` maps each entry to its
  `src/public-api.ts`, so the app compiles it — no watch, no `dist/`, no `prebundle.exclude`, no
  `file:` link. A change shows in `ng serve` at once.
- Import an entry by its name only, never a path into it — the same rule as `@space/*`.
- **Tailwind**: `@source "../../lab-shared"` in the lab's and the portal's `styles.scss`. Without
  it the designer and the report sheet render without their classes, and nothing errors.
- **Tests**: `ng test lab-shared` (every entry's specs).
- **A written report (`layout: 'custom'`) is cleaned by `report-html.ts` and bound TRUSTED**
  (2026-12-06): Angular's sanitizer keeps no `style` attribute, so a pasted form printed as bare
  text and `{{image}}` lost its height. That allow-list is the only guard — inline styles kept;
  scripts, handlers, `position`/`transform`, `url(` and classes refused — so change it with a
  case in `report-html.spec.ts`.
- **A report is previewed as its PAGES** (2026-12-11, the owner: the preview opens the pages as the PDF
  or the printout will be, each with its header and footer): `ReportPages` (`lab-report-pages`) on the
  visit report page and in every designer's `ReportPreview`. It lays a hidden `ReportSheet` out `paged`
  at the content box's width, cuts it with `planReportPages` — `pdf` by the export's own `planPdfPages`,
  `print` by Chromium's rules (an analysis moves whole, a table repeats its head, page numbers, the
  signatures at the foot of a one-page printout) — and draws each page as windows onto plain-DOM copies
  (`drawReportPages`). Checked page for page against Chromium's printout and the exported PDF. A sheet
  laid out WIDER than its box (a letterhead or patient block that cannot shrink to a narrow page) is
  scaled onto the page as the PDF scales its capture — drawn 1:1 it ran off the page's edge and its last
  rows went under the footer. Change
  how the sheet breaks (a `break-inside`, `REPORT_PDF_BREAK_AT`) and the planner with it, or the
  preview and the paper disagree.
- A new entry: a folder with `src/public-api.ts`, and a line in `tsconfig.json`'s `paths`.
- Its translation keys live in the lab's and the portal's own bundles, like the apps' own.

## The API contract

**`D:\Back-End\space-sass\docs\FRONTEND-API.md` is the source of truth for the two API-backed apps.**
It is written from the backend's controllers and Zod schemas. Read it before touching anything
API-facing, and when it changes, bring the frontend in line with it: enums, permission keys,
payload shapes, new modules.

`D:\Back-End\space-sass\docs\BACKEND_ARCHITECTURE.md` covers the server-side layering.

The doc occasionally runs ahead of the code. Verify a claim against the controllers in
`D:\Back-End\space-sass\apps\` before building a screen on it. Known divergence: §4 documents
`page` / `limit` / `search` / `sort` on every list, but `BaseCrudService.paginate()` drops all
four — lists come back as page 1, limit 20, unsorted. The frontend sends the documented query
anyway; do not work around it client-side.

## Gotchas

- **`sa-datepicker` defaults to RANGE mode, and a single-date picker breaks silently
  without `[range]="false"`.** `range = input<boolean>(this._cfg?.range ?? true)` — the default
  is `true`. In range mode `writeValue` reads `obj[start_date_key()]`, so a plain string value
  names neither end and the picker shows EMPTY — the date silently not there. (Until 2026-11-10
  it was an **Invalid Date** that threw `NG02100: InvalidPipeArgument` and killed the whole modal;
  and a half-picked range written back, `{ from, to: null }`, read its missing end as 1 January
  1970, so a page binding `[ngModel]` to the value it was given — the lab's reports — could never
  finish a custom range. `writeValue` now takes an empty end as empty and `yyyy-MM-dd` as a local
  day; `datepicker.spec.ts` in space-libs and the reports' smoke spec pin both.) It compiles and
  `ng build` passes either way.

  A single-value picker needs all of this:

  ```html
  <sa-datepicker
    formControlName="startedAt"
    [range]="false"
    format="yyyy-MM-dd'T'HH:mm:ss"
    [show_time]="true"
    [can_clear]="true"
  ></sa-datepicker>
  ```

  **`format` is the second half of the trap, and it is quieter.** It defaults to `yyyy-MM-dd`
  and `onChange` emits THROUGH it, so without an explicit datetime format the picker discards the
  time — `[show_time]` only adds the clock to the popup. On a stoppage or an attendance punch that
  is the entire measurement: an eleven-minute break and an eleven-hour one become the same row, and
  nothing errors.

  Seed a value in the SAME shape the picker emits (local `yyyy-MM-dd'T'HH:mm:ss`), never
  `toISOString()` — a form must be able to load what it would itself save.

- **`formControlName` takes ONE control name, never a path.** `formControlName="name.ar"` compiles,
  passes `ng build`, and then throws `Cannot find control with name: 'name.ar'` **while rendering** —
  which kills the whole modal: no form, no error text, an empty dialog. A nested group needs its own
  wrapper, `<div formGroupName="name">` around `formControlName="ar"`. Every `LocalizedText` field
  in this app is a nested group, so this is the shape to copy:

  ```html
  <div formGroupName="name" class="grid gap-4 sm:col-span-2 sm:grid-cols-2">
    <sa-control formControlName="ar" [required]="true" [label]="…"></sa-control>
    <sa-control formControlName="en" [required]="true" [label]="…"></sa-control>
  </div>
  ```

  All seven manufacturing modals shipped with the dotted form and **not one of them could open**.
  Nothing in the toolchain saw it: the template type-checks, the icon and translation checkers pass,
  and a unit test over pure helpers never instantiates a component. **The only check that catches
  this class of bug is rendering the component** — so every screen and modal gets a
  `TestBed.createComponent` + `detectChanges()` smoke test that asserts it did not throw. See
  `modules/manufacturing/manufacturing-modals.smoke.spec.ts`, which covers all seven and was proved
  sensitive by reintroducing the bug. Write those for a whole phase at once, not one representative:
  a mistake made while writing seven similar templates is usually made in all seven.

- **A filter field must be a control that can REPORT a value, and `sa-datepicker` is not one.**
  `[filterColumn]` connects a field to the list store three ways: a control providing
  `FILTER_CONTROL`, an `sa-select` through its value accessor, or — failing both — a native
  `(change)` listener reading `event.target.value`. A datepicker is none of these, so it lands in
  that last branch and **nothing is ever written to the store**: the calendar opens, a date is
  picked, Apply is clicked, and the list does not move. Nothing errors, and `ng build` passes.

  The control that works is `<app-date-range-filter filterColumn [presets]="false">`, which
  provides `FILTER_CONTROL` and emits `{ from, to }` as ISO instants. It had been copied wrong onto
  **thirteen screens** across factory, lab and convoys before anybody reported it — the inert
  field looks exactly like a working one. Pinned by `modules/filter-controls.spec.ts`, which scans
  every template.

  **`[presets]="false"` is the house style**, and not only taste: off, the field is the picker
  alone, and `sa-datepicker` in range mode already carries the same quick picks (today, yesterday,
  last 7/30, this month) in its own popup — with bilingual `{ ar, en }` labels rendered through
  `| lang`, so they are localized everywhere. The pill row the flag turns off reads transloco keys
  under `table.dateRange.*` instead, which must exist in that app's own bundle or the buttons render
  as raw key names. They were missing from `factory` and `convoys` entirely.

  And a list that opens on a period declares it with `store.setFilterDefault(...)` plus a commit on
  a clean open — never by adding the range inside `fetch()`. A range added there reaches the server
  but not the store, so the field renders empty while the list is filtered, clearing it does
  nothing, and `hasAnyFilter()` stays false so an empty period shows "nothing here yet, add one"
  instead of "nothing matches". Use the SAME `presetRange()` value the pill emits, or the two
  disagree while looking identical.
- **Printing needs `@media print` rules in the APP's own stylesheet, or the dialog prints the
  whole page.** `PrintService` renders a job into a `#print-root` it appends to `<body>` and
  flips `body.printing` — that is only half the mechanism. The other half is three rules in
  `projects/<app>/src/styles.scss`: `#print-root { display: none }`, and inside `@media print`,
  `body.printing > *:not(#print-root) { display: none !important }` plus
  `body.printing #print-root { display: block; color: #000; background: #fff }`. Hide every
  SIBLING rather than showing the container alone — the CDK overlay container is a body-level
  element too, so a sheet printed from a screen with an open popup takes the popup with it.

  The portal shipped without them and printed the rail, the header and the designer form around
  the sheet. Nothing errors, `ng build` passes, and no unit test sees it: jsdom has no print
  media, and the Angular test builder returns `''` for a `.scss` imported with `?raw`, so the
  file cannot even be scanned. Copy the block from another app when adding one that prints.

- **Route params do NOT reach `input()`.** `provideRouter(routes)` in `app.config.ts` has no
  `withComponentInputBinding()`, so a screen opened by URL must read `ActivatedRoute` — every
  existing one does. Declaring the param as `input.required` compiles, renders nothing, and throws
  NG0950 with no request and no error banner: a blank page, which is the hardest kind of failure to
  diagnose from a screenshot. Prefer the `paramMap` / `queryParamMap` observables over `snapshot`
  wherever a screen can navigate to itself (a picker that changes the id, an applied date range) —
  the router reuses the component, and a snapshot keeps showing the first id while the URL says
  another. Pinned by `modules/accounting/route-params.spec.ts`.

- **A row type that renames a server field fails silently, in three places at once.** The payroll
  screen declared `periodStatus` where the ERP sends `payrollStatus`. TypeScript cannot see it —
  the HTTP boundary is `any` — so it compiled, and the field simply read `undefined` forever: the
  status badge rendered a missing translation key, every `can*` guard compared against `undefined`
  and returned false so *Process* / *Approve* / *Pay* never appeared, and the status filter sent a
  key the server's `allowed_filter_fields` does not list, which it **drops** — returning every row
  as though no filter were set. Three symptoms, one typo, none of them an error message.

  Take the field names from the module's own `FRONTEND.md`, and be especially careful with the
  status columns: the ERP deliberately never calls one `status` (that is soft-delete), so they are
  `payrollStatus`, `employmentStatus`, `attendanceStatus`, `requestStatus`, `entryStatus`,
  `yearStatus` — each easy to "tidy up" into something shorter and wrong.

- **Check a spaceui component's actual inputs and outputs before binding one.**
  The names are not the Angular-conventional ones, and a wrong binding fails in
  three different ways depending on which kind it is:

  | You want | It is NOT | It IS |
  |---|---|---|
  | react to a `sa-select` choice | `(valueChange)` | `(chosed)` — also `(get_value)`, `(fetch_failed)` |
  | disable a `sa-control` | `[disabled]` | `[readonly]` — `sa-select` and `sa-datepicker` *do* have `[disabled]` |
  | the save bar | `<sa-form-save-bar>` | `<app-form-save-bar>` |

  An unknown **output** is the dangerous one: `(valueChange)` on a component
  that has no such output is a valid DOM event listener for an event nothing
  emits, so it compiles, renders, and simply never fires. That is the same class
  of bug as `(changed)` on `sa-selection`, which was already a dead listener
  once in this app. An unknown **input** or element at least fails the build
  (NG8002 / NG8001).

  And when a picker's `(chosed)` handler is what populates a dependent control,
  remember it fires on a USER pick and not on a programmatic `patchValue` — so
  an edit form that loads an existing record needs the same work done explicitly
  from the loaded row. The stock movement modal does this in `primeLines()`;
  without it the lot column rendered as a dash on every existing draft.

- **`<ng-template tabContent>` renders only where `TabContent` is IMPORTED.** `sa-tabs` draws a
  tab's pane from the `tabContent` directive; a component that imports `Tabs` and `Tab` but not
  `TabContent` compiles, shows the tab headers, and leaves every pane EMPTY — no request, no error.
  The merge screens shipped that way in server 1.1.16 (2026-12-01): «المكرر المحتمل» showed nothing on
  a laboratory with thousands of duplicates. A smoke test must assert something INSIDE the active tab,
  not only the component around the tabs.

- **A `<form (ngSubmit)>` must bind `[formGroup]`.** `(ngSubmit)` belongs to `FormGroupDirective`;
  with only ReactiveFormsModule a bare `<form>` has no directive, so its submit button makes the
  BROWSER submit it — the page reloads and nothing is sent. Wrap the field's `FormControl` in a
  `FormGroup` for the form. Shipped five times (the patient sign-in; the portal's WhatsApp test,
  pairing code and Send; the desktop setup's activation retry, which lost the once-only recovery
  sheet) because their smoke tests called the handler directly. `portal/…/modules/form-submit.spec.ts`
  scans every app; a smoke test submits the real form and asserts `defaultPrevented`.

- **`FormStore` exposes the form, not the record behind it.** There is no
  `data` signal. A screen that needs the loaded row — to know it is immutable, to
  show a stamped figure the form cannot produce — should carry it out of the
  `load` factory on the same injected holder that the lines `FormArray` uses,
  and publish it with an `effect` on `store.status()`. A `queueMicrotask` fires
  before the request returns and reads `null` forever.

- **The shared deleted-records screen requires a `name` on every row.** Entities
  whose identity is a code and a description — a stock movement, a lot — have
  none, so `deleted()` is overridden in their API client to supply the label,
  **and the return type widened** (`Labelled<T>`). Mapping the value without
  widening the type leaves the route's `api:` assignment failing to compile,
  which is how it presents.

- **`DataTableConfig` has no `defaultSort`.** Sort order belongs to the server
  repository's `default_sort`, which every list already honours. Declaring it in
  both places is one more pair that can disagree.

- **The modal footer projects on `[modalFooter]`, camelCase.** `<sa-modal-shell>` declares
  `<ng-content select="[modalFooter]">`, so `modal-footer` is a plain attribute nothing
  selects — the save bar renders in the modal BODY instead, below the form, and nothing errors.
  It shipped that way on two stock modals. The full incantation is
  `<app-form-save-bar modalFooter mode="embedded" />`.

- **A scoped picker is a REGISTERED NAME, not a filter passed per screen.** Register the scope
  on the url — `supplier: 'partners/lookup?isSupplier=true'` — and bind `api="supplier"`.
  Passing the scope matters: it is what stops a picker offering a choice the save would reject,
  and `partner`/`supplier`/`customer` exist precisely because a sales order that offers a
  supplier is a pick the server then refuses.

  This used not to work, and the reason is worth knowing because it was invisible. `<sa-select>`
  builds its query as `extra_url + first_init_filter + search` and each fragment is written
  starting with `?`, so a scoped-and-searched picker asked for
  `partners/lookup?isSupplier=true?search=x`. Nothing rejects that: a server reads it as ONE
  parameter named `isSupplier` whose value is `true?search=x`, so the scope is silently dropped
  and every row comes back. `CacheService.joinQuery` now splits the fragments and rejoins them
  with `&`, which is the one place all three meet.

  A scope the SERVER does not allow is dropped just as quietly — check
  `allowed_filter_fields` on the repository before registering one, and verify against the live
  endpoint rather than the type.

  Fetching a lookup in the component is still right when the scope is **dynamic** — machines
  narrowed to one production line, lots narrowed to one item — because a registered url is
  static. That is what the run screen and the item form's unit pickers do.

- **Derive a percentage by multiplying first.** `Math.round((11500 / 20000) * 100)` is **57**,
  not 58: `0.575 * 100` is `57.49999999999999` in binary floating point, so every exact
  half-way mark rounds the wrong way. `Math.round((received * 100) / ordered)` is correct. A
  spec caught this one; nothing on screen would have.

- **Mirror a server tolerance, never invent one.** The goods-receipt form warns when the lines
  disagree with the weighbridge by more than `WEIGHT_TOLERANCE_KG`, and that constant is
  exported from the models file with a note saying it mirrors the server. A stricter client
  threshold warns about saves that succeed; a looser one stays silent about saves that fail, and
  the second is what makes people stop trusting the screen.

## Conventions

- **Libraries come from `@space/*` packages, never from a path.** Import from the package name and
  only what its entry point exports — see **The shared libraries**. A library cannot import from an
  app; it lives in another workspace.
- **Pages are declared, not wired.** A list page is `provideDataTable({ fetch, headerKeys, … })`
  plus `<app-data-table>` with a `#rowTpl`; a form is `provideFormStore({ form, load, submit })`
  plus `<form appForm>`. See `@space/ui-entity` and `@space/ui-form` (sources in
  `space-libs/projects/space-ui-entity` and `…/space-ui-form`).
- **One id per write on the admin API.** It has no `/bulk` endpoints, so the portal uses row
  actions rather than bulk menus. The lab API does have them for users and roles.
- **The portal's word is CUSTOMER, not laboratory.** The platform hosts labs today and pharmacies
  and radiology centres next, so a tenant carries a `type`
  (`lab` · `radiology_center` · `clinic` · `hospital` · `pharmacy` · `other`, defaulting to `lab`)
  and every screen says "customer". The API is still `/tenants` and the code still says `tenant`:
  only the copy was renamed, deliberately, so the contract and the vocabulary stay independent.
  The sidebar follows the same idea — customers, packages and subscription invoices are ONE
  entry, and the **Library** section is split by customer kind (`Laboratories` holds the whole
  catalogue: categories, tests, parameters, profiles, report designs, letterheads), so a
  pharmacy's library sits beside it later without any of it moving. The catalogue's own copy
  still says "laboratory", because that branch IS the laboratory library.
- **A letterhead is a record, not a corner of a report design.**
  `/catalogue-templates/letterheads` is the platform's header-and-footer library; a design POINTS
  at one (`letterheadId`) and may override it (`overrideLetterhead` + its own `letterhead`). The
  resolution rule lives once on the server — `resolveDesignLetterhead()` — and the portal's
  preview mirrors it exactly, because a preview that draws the design's block while the
  laboratory would be given the library's is worse than no preview. A laboratory imports a
  letterhead on its own with `POST /report-templates/letterhead-library/:id/import`, which
  REPLACES its letterhead for every template it has, so the screen warns first.
  **The signatures and the stamp can be letterhead elements** (`signatures`, `stamp`): placed in
  the footer they print on every page, and `ReportSheet` then leaves them out of the block after
  the last analysis (`endSignatures` / `endStamp`) — unless that footer is not drawn (letterhead
  paper), and never where the template's `showSignatures` / `showStamp` is off.
  **A block may be ONE ready picture** (`block.image`, 2026-12-12 — a header designed elsewhere): drawn
  across the width at its own proportions INSTEAD of the rows, background, padding, height and line; the
  rows stay stored for when it is removed, and what they place (signatures, a stamp) does not print.
  Letterhead paper keeps the picture's own height blank (an invisible copy), not `minHeight`.
- **The portal previews with a SAMPLE laboratory, because it has none.** Any portal screen
  drawing something a lab owns feeds `PLATFORM_SAMPLE_LAB` to `sampleReport()` and
  `PLATFORM_SAMPLE_CUSTOM_FIELDS` to `<lab-letterhead-designer [customFields]>` (both from
  `@lab-shared/reports`, with the pictures drawn as inline SVG data URLs so a preview needs no
  network). Leaving them out fails quietly in two ways: a `logo` element prints nothing at all
  without a `lab.logo`, and the designer **drops the `customField` element type entirely** when
  it is handed no fields — so a platform letterhead could not place a QR code at all.

  A designer previews over the ANALYSES the operator picks (`previewTest()` per pick, then
  `sampleReport(lab, null, tests)`), and prints through **`ReportOutput.printPreview(report,
  chrome, letterhead)`** — never `print()`, which reads the paper off the report's own tests. A
  preview's analyses belong to no template, so `print()` there silently uses the default A4 and
  none of the page settings the designer is being used to choose.
- **A parameter's `code` and its `reportKey` are different things.** The code is upper-cased,
  unique, and what formulas and imports read; `reportKey` is the abbreviation the REPORT prints
  in place of the name (`PLT`), kept exactly as typed and not unique. Both apps' parameter forms
  offer both. A new parameter's code is SUGGESTED from its name by `suggestParameterCode()` in
  `@lab-shared/catalogue` (a table of the analytes labs abbreviate by convention, then
  initials, then three letters), and "create a parameter from this test" uses the same rule —
  it used to take the test's code, which is how a laboratory's catalogue filled with readings
  called `TD-00001`.
- **A test's `shortName` is what its TUBE LABEL prints** (2026-12-03, the owner: CBC, CR, FBS — a name
  is too long for 50 mm and many labs' codes are an old system's numbers). On both test forms (lab and
  portal), at most 16 characters, kept as typed; the label falls back to a code that reads, then the name
  (`labelTestName` in `modules/visits/labels/sample-labels.ts`). The import copies the platform's and
  fills an empty one (`shortNamesFilled`); the platform library's come from
  `scripts/lab-catalogue/short-names.cjs` + `apply-short-names.cjs` (space-sass).
- **Server-fed selects go through the cache.** Register the endpoint under `api_urls` in the
  app's `provideCache(…)` call, then drive the dropdown with `<sa-select api="name">` and
  render from its own `data()` signal — never fetch a list into the page and loop it into
  options. Static enum/status lists stay literal `<sa-option>` elements.

  **When it fetches:** on open, and immediately when the control is written a value that no
  loaded option can name — so an edit form shows "مدير الموارد البشرية" rather than a blank
  trigger, without the caller arranging anything. `auto_fetch` remains for the other case:
  load the list up front even with nothing selected. A screen that sets `[auto_fetch]="true"`
  only to make an edit modal work can drop it. One limit stands: a `/lookup` is capped at 50
  rows server-side, so a value outside that window still cannot be named — narrow the query
  with `first_init_filter` when that matters.
- **A document page keeps itself current with `liveDocument()`.** Any page showing ONE document with a
  lifecycle (`/<module>/<documents>/:id`) calls it as a field —
  `protected readonly live = liveDocument({ type: 'erp_<module>', reload: () => this.store.reload(), dirty: () => this.form.dirty })`
  — and renders `<app-live-document-banner [live]="live" />`. It reloads the page when someone else changes
  the document, never over unsaved edits, and ignores the tab's own echo by `x-client-id`. A new document page
  that skips it compiles, works, and silently shows stale data to the second person looking at it. The
  document type must also be in the server's `WATCHABLE_DOCUMENTS`, or the watch is refused and nothing
  errors. See `apps/erp/FRONTEND-CHANGES.md` item 58.
- **The lab's reports are DECLARED, at `/analytics`.** `modules/analytics/analytics-catalog.ts` lists
  every report — permissions, headline figures, chart, and its table column by column per grouping
  — and one page (`analytics-report-page`) draws them all; the routes and the sidebar are generated
  from the same list. Add or change a report there, beside its endpoint
  (`apps/lab/src/modules/analytics`). Not `/reports`: that path and `lis.reports.*` are the
  patient's printed result report. `analytics-catalog.spec.ts` holds every key it names to both
  bundles and its groupings to the server's. A report may narrow beyond the period and branch
  (`filters` — *Test volume*'s one test, `?test=` sent as `testId`), and a cell may DRILL into the
  same report with other params (`here(...)`: a test → the patients who had it, a day → that day's
  list, 2026-12-11) — so the page FOLLOWS its query string (`readUrl`), never only the snapshot.
- **The lab's sidebar is short; screens live on MENU PAGES.** Daily work (patients, visits, results…)
  has its own entries; everything else is one entry per menu page — Reports (`/analytics`), Accounting,
  Catalogue — whose page shows its screens as cards (`shared/menu-page`). **Settings is the exception**
  (the owner, 2026-11-24): each of its SECTIONS is a sidebar entry with a submenu of its screens —
  «الإعدادات» (lab profile, branches, users, roles), «الربط», «البيانات» — built by
  `menuSectionEntries()` from the same menu (a section's `entryName` and `icon`); its page stays, as
  the first crumb. A new screen goes into `core/navigation/menus.ts` (with its gates and a line of
  description), not into `sidebar.config.ts`: the card, the sidebar entry or submenu line, its
  visibility and highlight, and the menu crumb first in the screen's trail (`withMenuCrumbs`) all
  follow from that one entry. `core/navigation/menus.spec.ts` holds every card to a real route.
- **Every app provides `provideChunkErrorRecovery()` (`@space/ui`) beside `provideRouter`.** A deploy
  swaps the hashed build, so a tab opened before it fails to load any screen it had not opened yet
  — the click did nothing. This catches that failure, says so, and reloads onto the page asked for
  after 5 s (once: a second failure within 30 s shows an error instead of looping). A new app that
  skips it silently brings the dead click back.
- **The lab app and the portal report their screens' errors with `provideErrorReporting()`**
  (`@space/ui`), to their own API's `POST /client-errors`, and they surface in the portal's *Error reports*
  (`/errors`) beside the servers' own 500s, laboratories' own servers and the desktop app — one row
  per error, counted in the sidebar. It replaces Angular's `ErrorHandler` (still logging to the
  console) and skips HTTP answers and chunk failures, so a screen never needs to report anything by
  hand. Never put a form value into an error message: the server scrubs ids, e-mails and numbers,
  but a message is still the thing an operator reads.
- **Permissions gate the UI only.** `PERM.*` constants in each app's `core/permissions/perm-keys.ts`
  are the only place raw permission strings appear; the server re-checks every call.
- **Bilingual by default.** Names are `{ ar, en }` objects rendered with `| localized`; screen
  copy is a transloco key in `public/i18n/{ar,en}.json`. Arabic is the default language and the
  layout is RTL-first.
- **A referring doctor's name is SHOWN through `doctorTitle()`** (`@lab-shared/models`; the lab app's
  `doctorTitle` pipe) — «ا.د» in front where the name has no title (the owner, 2026-12-11: display only,
  never saved). It leaves «د/», «د.», «ا.د», «ا د», «ا.م.د», «دكتور», «Dr.» alone, and a referrer that is
  not a person («مستشفى…», «معمل…» — labs type those) or a phone number; a Latin name takes «Prof. Dr.».
  On the report, the job order, the visit, the patient's visits, the doctors list and page, home and the
  doctors report. Never bind it into a field that saves, nor into merge (it compares the names as typed).
- **A field that only ever holds Latin types Latin on an Arabic keyboard** (the owner, 2026-12-11:
  reception types the patient's name in Arabic, then «ؤلاؤ» for CBC). `saLatinKeys` (`@space/ui`) on
  the field or its `sa-control`, or `search: { placeholder, latinKeys: true }` on a list: each key
  pressed types its US character, by `KeyboardEvent.code`; paste, phones and shortcuts are untouched.
  On today: the visit's test picker and the analyses list. NEVER on a field where Arabic is a value
  someone may mean (a name, a note, an address — "always Arabic" is not "never English").
- **Icons** come from one shared sprite, rendered with `<sa-icon icon="…">`. Its source is
  `space-libs/projects/space-ui/assets/icons/icons.svg`; it ships inside `@space/ui`, and every app
  copies it from `node_modules/@space/ui/assets` through `angular.json` assets, so an icon added
  once is available to all of them — after the libraries are rebuilt, which the running watch
  does. Use the `add-icon` skill to add one.
