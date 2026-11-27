# site/ — spacea.dev, the product landing

**Not an Angular project.** A static page (Vite + TypeScript + three.js) with its own
`package.json` and `node_modules`, like `desktop/`. The owner's plan (2026-11-25):

1. **The landing** (this folder) — what Space Lab is, its strengths, the editions, the latest
   work, the services, and a demo request. No prices: a demo request and WhatsApp.
2. **A laboratory's own page** at `<serviceCode>.spacea.dev` — BUILT 2026-11-25: the lab app's
   *Lab website* (`/lab-site`, Settings → «الإعدادات»), the lab API's `/lab-site` (FRONTEND.md
   there), rendered to static HTML by `libs/shared/src/lab-site` and written to `SITES_DIR` — by
   the lab API in the cloud, by the platform (`POST /activation/site`) for an offline laboratory.
   Demo requests: `POST /site/leads` → the portal's *Demo requests* (`/leads`).
3. **The server**: `tools/deploy-site.sh` (`npm run site:upload`, `site:wildcard`, `site:switch`, `site:verify`).
   Needs, at Porkbun, an `A * 45.240.11.86` record and an API key (typed on the server by `--wildcard`).
   NOT run yet: the cloud deploy of 2026-11-25 was refused while the owner was away.

```
npm install
npm run dev        # http://localhost:4320 (and the LAN: host is on)
npm run build      # → dist/ (tsc first)
```

## What is where

| | |
|---|---|
| `index.html` | ALL the copy, in HTML — what Google and a share preview read. Arabic, RTL. |
| `src/main.ts` | Scroll reveal, the journey's sticky screens, the light/dark showcase, the demo form, then the 3D scene on idle. |
| `src/hero/scene.ts` | The hero: a glass sample tube, a helix of light, the product's moments orbiting as cards with beams. Procedural — no model, no HDR. |
| `src/hero/cards.ts` | The cards and the tube's barcode label, drawn on canvas in the app's font and icons. |
| `src/config.ts` | `whatsapp` (empty → every WhatsApp button stays hidden) and `leadsEndpoint`. |
| `public/shots/*.webp` | App screenshots on «معامل رُواء»'s FICTIONAL data. |
| `public/icons.svg` | The icons the page uses, cut from the app's sprite by `tools/extract-icons.mjs`. |
| `public/og.jpg` | The share image (1200×630), a still of the hero. |

## Rules this page keeps

- **The 3D never blocks the page.** Text, CSS and 3 kB of JS render first; three.js (≈140 kB
  gzipped) is a separate chunk loaded on idle. No WebGL → `html.no-webgl` and a tilted screenshot.
  A weak device (a phone, ≤4 cores, ≤4 GB, Save-Data) gets a lighter glass, half the particles and
  a lower pixel ratio; the loop stops while the hero is off screen; reduced motion → one still frame.
- **No `backdrop-filter` on page elements below the nav.** On the ghost buttons it painted grey
  bands across the feature cards in Chromium; the 3D tilt is applied on hover only for the same
  reason (a 3D transform held at rest is a compositing layer each).
- **Screenshots come from the demo tooling, never from a real laboratory.**
  `C:\Users\BETA\space-lab-demo\capture\shots\landing.js` takes clean stills (no filming cursor,
  2×) of the lab build on the dev API; crop and convert with ffmpeg to `public/shots/*.webp`.
  The dashboard is shot on «اليوم» after `seed/today.mjs` (the 30 fictional days net negative), and
  the HbA1c report needs `seed/report-reel.mjs restore` first (and `undo` after).
- **A demo request that fails says so** and offers WhatsApp — it never pretends it went through.
  `POST /api/site/leads` is the platform's route to come (phase 2).
