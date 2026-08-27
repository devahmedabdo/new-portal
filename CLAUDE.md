# Space SaaS — frontend workspace

Two Angular applications over two separate APIs, plus the shared libraries they are built from.

| Project | API | Dev server | Audience |
|---|---|---|---|
| `projects/dashboard` | Tenant API — `http://localhost:5000` | `ng serve dashboard` (4200) | Lab staff: patients, visits, results, billing |
| `projects/portal` | Admin API — `http://localhost:5001` | `ng serve portal` (4301) | Platform operators: create and manage labs |

A tenant token is invalid on the admin API and vice versa. The two apps keep separate auth
contexts, separate permission catalogues, and separate i18n bundles.

## The API contract

**`D:\Back-End\space-sass\docs\FRONTEND-API.md` is the source of truth for both apps.**
It is written from the backend's controllers and Zod schemas. Read it before touching anything
API-facing, and when it changes, bring the frontend in line with it: enums, permission keys,
payload shapes, new modules.

`D:\Back-End\space-sass\docs\BACKEND_ARCHITECTURE.md` covers the server-side layering.

The doc occasionally runs ahead of the code. Verify a claim against the controllers in
`D:\Back-End\space-sass\apps\` before building a screen on it. Known divergence: §4 documents
`page` / `limit` / `search` / `sort` on every list, but `BaseCrudService.paginate()` drops all
four — lists come back as page 1, limit 20, unsorted. The frontend sends the documented query
anyway; do not work around it client-side.

## Conventions

- **Libraries, not relative reaches.** Import through the `@space-*` path aliases in
  `tsconfig.json`. A lib must never import from `projects/*` — that coupling binds a shared
  component to one app's environment.
- **Pages are declared, not wired.** A list page is `provideDataTable({ fetch, headerKeys, … })`
  plus `<app-data-table>` with a `#rowTpl`; a form is `provideFormStore({ form, load, submit })`
  plus `<form appForm>`. See `libs/space-ui-entity` and `libs/space-ui-form`.
- **One id per write on the admin API.** It has no `/bulk` endpoints, so the portal uses row
  actions rather than bulk menus. The tenant API does have them for users and roles.
- **Server-fed selects go through the cache.** Register the endpoint under `api_urls` in the
  app's `provideCache(…)` call, then drive the dropdown with `<sa-select api="name">` and
  render from its own `data()` signal — never fetch a list into the page and loop it into
  options. Static enum/status lists stay literal `<sa-option>` elements.
- **Permissions gate the UI only.** `PERM.*` constants in each app's `core/permissions/perm-keys.ts`
  are the only place raw permission strings appear; the server re-checks every call.
- **Bilingual by default.** Names are `{ ar, en }` objects rendered with `| localized`; screen
  copy is a transloco key in `public/i18n/{ar,en}.json`. Arabic is the default language and the
  layout is RTL-first.
- **Icons** come from one shared sprite, `libs/space-ui/assets/icons/icons.svg`, rendered with
  `<sa-icon icon="…">`. Both apps copy it in through `angular.json` assets, so an icon added
  once is available to both. Use the `add-icon` skill to add one.
