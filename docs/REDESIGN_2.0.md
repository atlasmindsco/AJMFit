# AJM Fit 2.0 — redesign log

Rollback point: **`pre-redesign-2.0`** (tagged and pushed).
`git reset --hard pre-redesign-2.0` returns everything to the state before
this work started.

---

## Audit, before touching anything

**The design system largely already exists.** Section 2 asks for consistent
spacing, card padding, button sizing, corner radius and typography. The app
already has a named type scale, a named spacing scale with 44px and 48px tap
targets, semantic surface tokens and semantic font families, each with the
reasoning written next to it. Phase 1 therefore changed *what the tokens
resolve to*, not the screens — 60-odd files updated at once, with no component
edits and no chance of the dark-mode inherit trap.

**Navigation already matches the brief.** Section 10 asks to preserve Today,
Food, Coach, Progress. That is exactly what ships, guarded by
`tools/verify-nav.ts`. The three design concepts show *five* tabs and three
different sets between them; the brief says to follow the written spec where
they disagree, and Anthony set four as the ceiling himself on 23 December. No
change.

### What the database can and cannot support

The concepts show several metrics the app has no way to produce. Section 7
says never to fabricate them, so these are **not** being built:

| Shown in the concepts | Reality |
|---|---|
| Body fat 16.8% (↓1.9%) | **No such column exists** in `body_metrics` |
| Lean mass 152.8 lbs (↑3.7) | **No such column exists** |
| Hydration 72/100 oz | **No hydration table exists** — new backend work |
| Progress photo comparison | **0 photos** have ever been uploaded |
| Weight trend chart | Only **6 weigh-ins exist in total**, across all clients |

`body_metrics` holds weight, waist, hips, chest, arm and thigh. Body
composition is not measured anywhere, and inferring it from weight would be
exactly the fabrication section 7 forbids.

Well supported, by contrast: **122 personal records** and **2,514 completed
sets**, so strength progress, training volume and PR history can all be built
from real data.

### The plank record, as section 8 asks

Three plank PRs exist and all three are nonsense as weights:

| client | stored as |
|---|---|
| d489 | weight **130**, reps **20** |
| 3629 | weight **45**, reps **60** |
| aa00 | weight **1**, reps **60** |

A plank is a **timed hold**. Those "reps" are almost certainly seconds, and
the weights are meaningless. The cause is a data-model mismatch:
`workout_sets` **does** carry `duration_seconds` and `distance_mi`, but
`exercise_prs` has only `weight` and `reps`, so a timed hold has nowhere
correct to land. Fixing this needs a migration and is scheduled for the
achievements phase — section 8 also says not to overwrite history without a
safe one.

---

## Phase 1 — design system, typography, navigation

### Palette

Remapped the semantic tokens to the 2.0 values. Contrast is now **computed in
CI** by `tools/verify-design-system.ts` rather than asserted by hand — the 1.0
palette shipped `text-brand-blue` failing AA on dark and nobody noticed for
months.

| token | 1.0 | 2.0 | on a card |
|---|---|---|---|
| page | `#111111` | `#0B0D10` | — |
| card | `#1C1C1C` | `#171B22` | — |
| elevated | `#1A1A1A` | `#20252D` | — |
| blue | `#1A7BFF` | `#3478F6` | buttons only |
| orange | `#F76B16` | `#FF7825` | 6.55:1 |
| gold | `#D4AF37` | `#F5C451` | 10.60:1 |
| green | `#22C55E` | `#32D583` | 9.03:1 |

**One accessibility correction to the proposed palette.** `#3478F6` as *text*
on a card is 4.25:1 — it fails AA, the same trap the 1.0 palette already had.
As a *button fill* with a white label it is 4.07:1, which clears AA Large and
is slightly better than the 3.95:1 that ships today. So blue stays for
actions, and blue text keeps using `blueink` (`#4D9AFF`, 6.07:1). The verifier
asserts both, including that blue-on-card still fails — so nobody "fixes" it
by using the wrong token.

**A 1.0 bug fixed in passing:** `overlay` was *darker* than `raised`, so a
sheet opened on a card sank into it rather than lifting off it. The elevated
surface is now genuinely lighter, and the verifier checks the three surfaces
ascend.

Surface separation is 1.13:1, within a hair of the 1.11:1 that shipped before
— cards are still told apart by their border. This is a change of temperature,
not of structure.

### Typography

Body copy moves from **Barlow** to **Inter**. Barlow is a narrow grotesque
that reads well in a headline and costs legibility at 13–15px in a data-dense
card, which is most of this app. **Barlow Condensed is kept** for athletic
headings, as section 2 asks.

### Consistency

23 hard-coded 1.0 hexes across 9 app files (SVG fills, chart colour maps)
were realigned, so there is one blue and one orange in the app rather than
two. The verifier now fails if any app file hard-codes a 1.0 colour again.

**The public marketing pages deliberately keep the 1.0 brand.** `--blue` and
`--orange` in `globals.css` are read only by the public homepage. Changing
what a visitor sees before they buy is Anthony's decision, not a side effect
of an in-app redesign.

### Verified

- 137 verifiers pass, local and UTC; `tsc` exit 0
- Rendered at 375px and read back from the browser: page `rgb(11,13,16)`, card
  `rgb(23,27,34)`, gold `rgb(245,196,81)`, blue text `rgb(77,154,255)`, body
  font Inter, headings Barlow Condensed, primary button `#3478F6` with a white
  label at **48px** tall
- 10/10 mutations caught, including restoring the 1.0 palette wholesale and
  adding a fifth nav tab

### Still open

Phases 2–7. The weight-trend and body-composition sections of the Progress
phase are blocked on data that does not exist, not on code.
