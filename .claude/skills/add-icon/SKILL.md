---
name: add-icon
description: Find or add an icon in the shared SVG sprite (source in the libraries workspace, D:/Front-End/space-libs/projects/space-ui/assets/icons/icons.svg), which every app serves from the @space/ui package. Use whenever a component needs an icon, an `<sa-icon icon="...">` name has to be chosen, an icon renders blank, or an icon is missing and must be pulled from Hugeicons stroke-rounded — covers picking the `cat` and deciding whether the icon needs `dir="ltr"` so it does not mirror in Arabic.
---

# Adding an icon

All UI icons live in one sprite, and it is a LIBRARY asset: its source is
[icons.svg](../../../../space-libs/projects/space-ui/assets/icons/icons.svg) in the libraries
workspace beside this one (`D:\Front-End\space-libs`), never anything under `node_modules`.
It ships inside the `@space/ui` package, and every app's `angular.json` copies
`node_modules/@space/ui/assets` into its build, so an icon added there reaches every app at once
— once the libraries are rebuilt: `npm run watch` running in `space-libs` does it on save,
otherwise `npm run build` there. `<sa-icon>` renders `<use href="icons/icons.svg#<id>">`, so an
icon exists for the apps only once it is an entry in that file.

```html
<sa-icon icon="save" [size]="20"></sa-icon>
```

Helper script for every step below:

```bash
node .claude/skills/add-icon/scripts/icon-sprite.mjs        # usage
```

## 1. Reuse before adding

Never add an icon that is already there under another name — search the sprite first,
by concept as well as by literal name (`delete` vs `trash`, `plus` vs `add`).

```bash
node .claude/skills/add-icon/scripts/icon-sprite.mjs search cart   # id or cat substring
node .claude/skills/add-icon/scripts/icon-sprite.mjs list          # categories + counts
node .claude/skills/add-icon/scripts/icon-sprite.mjs list commerce # ids in one category
```

If something fits, use its id and stop here.

## 2. Pull it from Hugeicons

New icons come from the Hugeicons **stroke-rounded** set
(<https://hugeicons.com/icons/stroke-rounded>) — that variant is what the sprite is drawn
in, so anything else will look off next to its neighbours. Find the name, then let the
script fetch and normalise it:

```bash
node .claude/skills/add-icon/scripts/icon-sprite.mjs remote-search truck
node .claude/skills/add-icon/scripts/icon-sprite.mjs fetch delivery-truck-01 \
  --id shipping --cat commerce --ltr
```

`fetch` prints a ready-to-paste entry: hoisted `currentColor` stroke attributes, no
`width`/`height`/`xmlns`, 2-space indentation. It refuses ids that already exist.

Copying markup by hand off the website works too — then normalise it yourself to match
the neighbouring entries: `<svg id cat viewBox color fill stroke stroke-width …>`, every
colour `currentColor`, no `width`, `height`, `xmlns`, or `class`.

## 3. Insert it

Paste the entry **next to its category peers**, not at the end of the file — the sprite is
grouped by `cat`, and a few groups carry `<!-- comment -->` headers. Keep one entry per
icon, `<svg>` rather than `<symbol>` (both render, `<svg>` is the house style).

- **id** — kebab-case, semantic, unique across the file. This is the string components pass
  to `[icon]`, so name it for the concept (`shipping`), not the drawing (`truck-with-box`).
- **cat** — required on every entry. Reuse an existing category; only invent one when the
  icon genuinely belongs to no current group:
  `actions`, `alerts`, `arrows`, `buildings`, `clothes`, `commerce`, `date-time`, `devices`,
  `files`, `finance`, `logos`, `menu`, `security`, `settings`, `shapes`, `status`, `tools`,
  `ui`, `users`.

## 4. Decide `dir="ltr"` — the RTL rule

**The sprite mirrors by default.** `IconSpriteService` collects every entry marked
`dir="ltr"`; everything else gets the `reflect` class, which applies
`transform: rotateY(180deg)` under `:lang(ar)`. So `dir="ltr"` is the *opt out*: it means
"this icon must look the same in RTL and LTR".

Add `dir="ltr"` when mirroring would make the icon wrong or unreadable:

- Latin lettering or numerals in the artwork — `csv`, `xls`, `pdf`
- brand logos — `whatsapp`
- checkmarks, which read as broken when flipped — `check-mark`, `circle-check`, `badge-check-solid`
- currency and other fixed symbols — `dollar`
- artwork whose flipped form is a *different* symbol — `shopping-cart-in` vs `shopping-cart-out`

Leave it off when the icon points somewhere or carries reading-direction meaning, so it
follows the layout in Arabic: arrows and chevrons (`arrow-right`, `down`, `left-double`),
`undo`/`redo`, `logout`, `trending-up`, `reversed-arrow`.

Symmetric artwork (`bell`, `sun`, circles) is unaffected either way; the sprite leaves it
unmarked.

## 5. Verify

```bash
node .claude/skills/add-icon/scripts/icon-sprite.mjs check
```

Reports duplicate ids, missing `cat`/`viewBox`, stray `width`/`height`, and hardcoded hex
colours. Two duplicate ids (`circle-info`, `triangle-info`) predate this skill — don't add
more; if you touch them, keep the first occurrence and delete the later one.

Then render it: an icon that fetches but shows nothing is almost always a `viewBox`
mismatch or a hardcoded `fill`/`stroke` colour instead of `currentColor` — or a sprite that
was never rebuilt. The app serves the BUILT copy, `node_modules/@space/ui/assets/icons/icons.svg`
(factory's `icon-names.spec.ts` reads that one too), so an id present in the source but absent
there means the libraries need `npm run build` in `space-libs`.

## Notes

- `space-libs/projects/space-ui/assets/icons/components/components.svg` is a *separate* sprite for
  full-page illustrations (`error`, `permissions`), reached via `<sa-icon path="…">`. It has
  no `cat`/`dir` convention — don't put UI icons there.
- The icon viewer at `projects/lab/src/app/modules/icon/test.ts` holds a stale
  hardcoded list, not a registry. Adding an icon does not require updating it.
