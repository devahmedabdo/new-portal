# لياقتي — Fitness

A personal nutrition and exercise app for one person on their phone. It has no backend and no
login: meals, your own foods and the profile are stored on the device, and the whole app —
including the 1,324-exercise library — works offline once installed.

- **Today** — one day in three tabs, earlier days one tap away:
  - *Meals*: calories as a ring, protein/carbs/fat as bars, and alerts — a stop sign when a limit is
    reached ("stop carbs for today"), a warning near one, and the protein still needed.
  - *Exercises*: the day's exercises from the library, weight × reps per set and, optionally, its
    RIR (reps in reserve — how many more it had in it; 0 is to failure), pre-filled from last
    time, with the day's sets and volume.
  - *Measurements*: weight, body fat and body measurements; the change since last time and over 30
    days, a trend line and the history. The latest weight is the one the targets use.
- **Weekly plan** (`/exercises/plan`, linked from the library and from Today) — for each weekday, the
  exercises and their sets, weight × reps each; a day can be copied onto another. On the day, Today's
  exercises tab lists the plan with **Done** per exercise (and one to log the rest): it writes EXACTLY
  the planned sets into the day's log, where a set that went differently is then corrected. An
  exercise counts as done once the day has a log of it, even one added by hand, so it is never logged
  twice; an entry with a set missing its reps cannot be marked done. Each set can carry a target
  RIR, which "done" logs with it.

  **Share plan** sends the week as a link: the plan is packed into the link's `#share=` fragment
  (deflated, base64url — a week is a kilobyte or two), so nothing is uploaded and no server is
  needed; opening it shows the plan day by day and offers to use it, which REPLACES the plan (what
  was logged stays). **Import plan** takes the same link pasted. The share sheet also downloads an
  `.ics` file — one weekly all-day event per training day — for the phone's own calendar.
- **Add meal** — search the food list (Arabic or English), tap a food, set the quantity; calories and
  macros follow the quantity, and the form shows what the meal will do to the rest of the day before
  it is saved. A food not in the list can be typed in by hand, or estimated with AI.
- **Foods** — the built-in table (65 foods, per 100 g or per piece) plus your own.
- **Exercises** — search and filter by body part, target muscle and equipment; each exercise has
  its animation and step-by-step instructions (English, Spanish, Italian, Turkish, Russian — the
  dataset has no Arabic).
- **Report** — the last 7 days, last 30, this month or the last 6 months (drawn week by week):
  headline figures against the period before, how often each target held, and line charts of
  calories against the limit, protein/carbs/fat, weight and training volume. A finger along a line
  reads each point. Averages cover logged days only — a blank day is left out, not counted as zero.
- **Profile** — weight, height, age, sex, activity and goal give the daily targets (Mifflin–St Jeor
  BMR × activity ± goal; protein per kg; fat 25% of calories; carbs the rest), with the working shown
  and a manual override for each.

## Running it

```bash
npm run fitness:dataset        # once per machine: link the exercise dataset (see below)
ng serve fitness               # http://localhost:4304 — no service worker in dev
npm run preview:fitness        # production build + a static server, service worker included
```

The dev server works from a phone on the LAN (`ng serve fitness --host=0.0.0.0`); nothing needs a
secure context. The service worker, and therefore offline use and installing, needs a production
build served over HTTPS or on localhost.

## The exercise dataset

It is its own download (`exercises-dataset-main`: `data/exercises.json`, `images/`, `videos/`) and
is not copied into this repository. `npm run fitness:dataset` makes `projects/fitness/exercise-db` a
junction to it — by default `D:\Back-End\exercises-dataset-main\exercises-dataset-main`, or pass
another folder: `npm run fitness:dataset -- <path>`. The path is gitignored; the build serves the
three folders under `/exercises/`.

The dataset's media and base data come from ExerciseDB and are licensed for educational,
non-commercial use only — see its README before publishing the app anywhere.

## Offline

The service worker prefetches the app, the translations and the whole `/exercises/` tree
(~150 MB) on the first visit, in the background. A banner says so until it has finished and the
page is controlled by the worker; after that the app, the library and every GIF work with no
network at all.

The first visit must therefore be online, and it downloads the whole ~150 MB — worth doing on Wi-Fi.
On an HTTPS origin the app also asks the browser to keep its storage when the device runs low
(`navigator.storage.persist()`); an installed app is usually granted it.

## Your data

Meals, exercise logs, measurements, the plan, the day logs and your own foods are in IndexedDB
(database `fitness`, one `rows` store keyed `[collection, id]`), which has room for years of them;
the profile and the AI key are small single values and stay in `localStorage` under `fitness.v1.*`.
An older version kept everything in `localStorage`, which a few years of logging would fill — and a
full one refuses writes silently. The first start of this version moves those collections into
IndexedDB and then removes them from `localStorage`. Where IndexedDB cannot open (some
private-browsing modes) the app keeps working on `localStorage`, and the move happens the next time
it can.

**Export / import** (Profile → *Your data*) saves all of it to one `fitness-backup-<date>.json` and
brings it back, on this phone or another. Importing ADDS: nothing on the device is deleted, a row
the file also has is replaced by the file's copy, and measurements and water/walk days — one per
day — are matched by date rather than id. The AI key is never written to the file.

## Deploying

The exercise library is not in git, so a host that builds from the repository (Vercel's Git
integration, for one) produces an app with no library: build locally, where the junction is, and
upload `dist/fitness/browser`. That folder is ~148 MB, 126 MB of it the exercise GIFs — over the
100 MB a Vercel Hobby CLI upload accepts (Pro: 1 GB). It needs HTTPS (the service worker requires it)
and a rewrite of every path to `/index.html`, so that opening `/report` directly works.

## Estimate with AI

The one online feature: the button in the add-food form and on a hand-typed meal line. The first
time, it asks for your own Gemini API key (free from <https://aistudio.google.com/apikey>) right
there; it can also be managed in the profile. The key is stored only on this device and sent only to
Google when you ask for an estimate. The app asks `gemini-2.5-flash-lite` for calories, protein, carbs and fat in
JSON mode and accepts only four non-negative numbers.
