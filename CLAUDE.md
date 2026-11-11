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

**`party` is a watch party** (`apps/party` on the backend; contract in its `FRONTEND.md`). No
accounts: a name and a `memberId` kept on the device. The ROOM is the truth and every player only
shows it — a click moves the room (optimistically) and the player is then brought to where the
room is, the same path a remote click takes (`party/room-session.ts`); "now" is worked out from
the room's one stored fact and the measured server clock (`party/sync.ts`). Both players (a
`<video>` with hls.js, YouTube's iframe) run without their own controls, so every action goes
through the room. A `blob:` address can never be a room's video — it exists only in the tab that
made it — and both entry points explain how to find the stream behind one (`party/blob-help.ts`).

**`desktop/` is not an Angular project.** It is the laboratory's Electron app: the lab dashboard in
a window (the lab's address online, or the bundled `dist/lab/browser` served on 127.0.0.1 offline)
plus the **analyser connector** in the main process — serial/TCP lines, ASTM E1381/E1394 and HL7
(MLLP) parsing, host queries, and a disk queue that sends to the lab API's `/instrument-gateway/*`
with a connector key. Its own `package.json` and `node_modules` (Electron and serialport stay out
of the workspace), its own tests (`npm test` in `desktop/`, plain `node --test`), and an analyser
simulator (`tools/simulate.js`). The connector only PARSES: barcode → visit, code → parameter and
unit conversion happen on the server, so a mapping fix needs no reinstall. Read `desktop/README.md`
and the lab backend's `apps/lab/src/modules/instruments/FRONTEND.md` before touching either side.
The desktop editions — online, standalone, LAN host and client — with their decisions, open
questions and phase plan are in `desktop/docs/ARCHITECTURE.md` (installing, licensing, updating,
restoring and moving a laboratory, step by step: `desktop/docs/OPERATIONS.md`); read it before changing the
shell's configuration, its security boundary (the lab window may show only its laboratory's
origin, and its ONE bridge — `window.spaceDesktop`, D21 — is answered only for that origin's main
frame and never returns a secret), or anything the offline server will run. The lab app's side of
that bridge is `core/desktop/desktop.ts` (`DesktopService`, `desktopGuard`) and the *This PC* screens
in `modules/this-pc` — connector, laboratory server, paired PCs, what this PC is — which exist only
where the bridge does: a menu entry flagged `desktop: true`, and `/this-pc` + `/auth/this-pc`. The
shell's settings window is the lab app as well (D22): `modules/setup` at `/setup` (first run,
installing the server, pairing), shown from the lab build BUNDLED with the desktop app on
`space-lab://app/` and reached through that window's own bridge, `window.desktop` (`SetupService`,
`setupGuard`). A change there ships with the desktop app: `ng build lab`, then `npm run bundle:lab`.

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
  factory's `library-translations.spec.ts` checks them against its bundles. It currently reports
  141 `reportDesign.*` keys, all from `@space/lab-reports`, which factory never renders: the check
  reads every installed package, not the ones an app uses.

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
- **The portal previews with a SAMPLE laboratory, because it has none.** Any portal screen
  drawing something a lab owns feeds `PLATFORM_SAMPLE_LAB` to `sampleReport()` and
  `PLATFORM_SAMPLE_CUSTOM_FIELDS` to `<lab-letterhead-designer [customFields]>` (both from
  `@space/lab-reports`, with the pictures drawn as inline SVG data URLs so a preview needs no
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
  `@space/core-lab-catalogue` (a table of the analytes labs abbreviate by convention, then
  initials, then three letters), and "create a parameter from this test" uses the same rule —
  it used to take the test's code, which is how a laboratory's catalogue filled with readings
  called `TD-00001`.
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
  bundles and its groupings to the server's.
- **The lab's sidebar is short; screens live on MENU PAGES.** Daily work (patients, visits, results…)
  has its own entries; everything else is one entry per menu page — Reports (`/analytics`), Accounting,
  Catalogue, Settings — whose page shows its screens as cards (`shared/menu-page`). A new screen goes
  into `core/navigation/menus.ts` (with its gates and a line of description), not into
  `sidebar.config.ts`: the card, the sidebar entry's visibility and highlight, and the menu crumb
  first in the screen's trail (`withMenuCrumbs`) all follow from that one entry.
  `core/navigation/menus.spec.ts` holds every card to a real route.
- **Permissions gate the UI only.** `PERM.*` constants in each app's `core/permissions/perm-keys.ts`
  are the only place raw permission strings appear; the server re-checks every call.
- **Bilingual by default.** Names are `{ ar, en }` objects rendered with `| localized`; screen
  copy is a transloco key in `public/i18n/{ar,en}.json`. Arabic is the default language and the
  layout is RTL-first.
- **Icons** come from one shared sprite, rendered with `<sa-icon icon="…">`. Its source is
  `space-libs/projects/space-ui/assets/icons/icons.svg`; it ships inside `@space/ui`, and every app
  copies it from `node_modules/@space/ui/assets` through `angular.json` assets, so an icon added
  once is available to all of them — after the libraries are rebuilt, which the running watch
  does. Use the `add-icon` skill to add one.
