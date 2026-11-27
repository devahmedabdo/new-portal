# lab-shared — what the laboratory app and the portal share

The laboratory DOMAIN code both API-backed lab-side apps use — `projects/lab` and
`projects/portal` — and nothing else in this workspace does. It lives HERE, beside
them, rather than in `space-libs`: that workspace keeps what every app may use
(`@space/ui`'s controls and selects, the entity and form machinery, HTTP, translation),
and this keeps what is a laboratory's. When the workspaces are split (the factory, the
convoys…), this folder goes with the lab apps and nothing in `space-libs` has to know
what a reference range is.

| Entry | Import | What |
|---|---|---|
| `models/` | `@lab-shared/models` | the domain types: record basics (`ObjectId`, `SoftDeletable`…), the enums of results and reference intervals, reference profiles, an analysis's parameters (`TestParameter`). Types and plain functions only |
| `catalogue/` | `@lab-shared/catalogue` | the catalogue's rules: import payloads and summaries, parameter codes, clinical questions, test sections, tubes, reference conditions (was `@space/core-lab-catalogue`) |
| `reports/` | `@lab-shared/reports` | the printed result report: its sheet, the letterhead designer, report settings, the sample laboratory and report used for previews (was `@space/lab-reports`) |
| `results/` | `@lab-shared/results` | the result entry form (`ResultEntryModal`), its live preview rules (`result-sheet/`, mirrors of the server's), a culture's result and its entry, the picture downscale |

**The lab app re-exports, it does not redeclare.** `core/models/lis.*`, the catalogue's,
the reference profiles', the results' and the microbiology models in `projects/lab`
re-export what moved here, so the lab's modules keep importing from where they always
did and every type has ONE declaration. Add a field to the shared type, never a second
copy beside it.

**The result entry form takes its data from a backend each app provides**
(`RESULT_ENTRY_BACKEND`, no default), in the dialog's `providers` where it opens the form:
the lab app's `provideLabResultEntry()` over its API, the portal's over a sample patient. Not
at the root: that would import this entry into the first download (~230 kB, past the lab's
initial budget) for a form reached only from lazy pages. A spec that renders the form
provides it to TestBed. What a backend
leaves out the form does not offer — no `enter`, no Save (a TRIAL, said so above the
sheet: the portal's); no `previous`, no earlier-results button; no `images`, no pictures;
no `printWithPrevious`, no print button. `result-entry-modal.backend.spec.ts` pins both.

The portal opens it from the template tests (▶ *Try entry*, also in an analysis's
parameters modal) over `GET /catalogue-templates/tests/:id/entry-sheet` for a sample
patient — the admin API composes and resolves that sheet with the lab API's own functions
(`effectiveParameters`, `resolveReference`, `entrySheet` in `libs/shared`), so the trial
shows what a laboratory gets.

**Its copy is the apps'.** The form reads `lis.results.*`, `lis.culture.*` and
`common.*` keys; an app that opens it needs them in its own bundles.

**Read from source, not built.** `tsconfig.json` maps each entry to its
`src/public-api.ts`, so `ng serve lab` / `ng serve portal` compile it with the app and
a change shows at once — no watch, no `dist/`, no `prebundle.exclude`. Import only an
entry's name, never a path into it.

**Tailwind**: each app's `styles.scss` has `@source "../../lab-shared"` — without it the
components here render without the classes they ask for, and nothing errors.

**Tests**: `ng test lab-shared` runs every entry's specs.
