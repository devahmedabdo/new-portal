# القوافل — Convoys

Registration, lab worklist and books for a lab's field convoys. Recreated from the standalone
`D:\Front-End\Projects\Convoys` app on the shared `@space/*` libraries.

It has **no backend and no login**. Everything lives in this browser's `localStorage`, through the
signal-backed collections in `src/app/core/data`, and the whole app is installable and works with
no signal at all. That is the point: a convoy runs in a tent.

## Running it

```bash
ng serve convoys          # development, http://localhost:4302
npm run preview:convoys   # production build + a static server, the ONLY way to test the PWA
npx ng test convoys       # 24 unit tests over the money, the query engine and legacy imports
```

### Why `ng serve` has no service worker

Two reasons, both deliberate:

- `serviceWorker: "projects/convoys/ngsw-config.json"` is on the **production** configuration
  only, so a development build never emits `ngsw-worker.js` or `ngsw.json`;
- `provideServiceWorker(…, { enabled: !isDevMode() })` never registers one in development.

A worker in front of a dev server caches the bundle and then serves it back after you have
changed the source, which costs an hour before anybody works out why. To exercise the offline
behaviour, build and serve for real:

```bash
npm run preview:convoys   # → http://localhost:4302
```

Then in DevTools → Application: **Service Workers** should show `ngsw-worker.js` as activated
(give it a second — registration waits for the app to settle), and **Cache Storage** should hold
`ngsw:1:assets:app:cache` and `…:assets:assets:cache`. Tick *Offline* and reload: the app,
its icons, its fonts and its translations all come from the cache.

A service worker only runs in a **secure context**. `localhost` counts; the same server reached
over the LAN as `http://192.168.x.x` does not, and nothing will register there. To try it on a
phone, put it behind https (a tunnel) or launch Chrome with
`--unsafely-treat-insecure-origin-as-secure=http://192.168.x.x:4302`.

### Why the first offline reload can still fail

Caching is not instant and it is **atomic**: the worker downloads the whole app
(~1.2 MB compressed — every route, the icon sprite, both translation bundles and the
fonts) and only then activates and takes the page over. Lose the network before that
finishes and nothing is stored, so the next reload goes to the origin and comes back as a
gateway error. Nothing about the page looks any different in the meantime, which is the
trap.

The connection chip in the header is the readout for this:

| Chip | Meaning |
|---|---|
| Grey dot, green | Cached and claimed — losing the network now is safe |
| Grey dot, amber, pulsing | Still downloading the offline copy; keep the page open |
| Amber "Offline" | No network, and the copy is in place |
| Red "Offline" | No network and the copy was never finished — reconnect and open the app once |

So: open the deployed app **online**, wait for the chip to settle, and only then disconnect.

### Updating an installed copy

The worker keeps serving the build it cached until a new one activates. The app watches for that
(`core/pwa/pwa.service.ts`) and offers an update bar at the bottom of the shell; taking it calls
`activateUpdate()` and reloads. While developing, DevTools → Application → Service Workers →
*Update* (or *Unregister* and reload) is faster.

## How it is put together

| Area | Where | Note |
|---|---|---|
| Storage | `core/data/local-db.ts` | Signal-backed collections over `localStorage`, synced across tabs by the `storage` event |
| Money | `core/data/money.ts` | Every figure on every screen and every printout is derived here. Nothing is stored |
| Lists | `core/data/local-list.ts` | Answers a `provideDataTable` query out of an array, so search / filters / sort / paging work as they do on a server-backed screen |
| Icons | `core/icons/inline-sprite.ts` | The sprite is inlined into the document; external `<use>` references do not survive being offline |
| Printing | `core/print/` | Real components rendered into the shared print host, not the page with things hidden |
| PWA | `core/pwa/`, `ngsw-config.json` | Install prompt, offline pill, update bar |

Two decisions worth knowing before changing anything:

- **A visit stores a copy of every test it charged for**, not a reference to the price list. That
  is what makes the price list safely editable — re-pricing a test next month must not rewrite
  what a patient was charged in a convoy that already closed.
- **Payments are a ledger.** The previous app kept one `pay` number, so a second payment
  overwrote the first and the books could not say when the money arrived.
