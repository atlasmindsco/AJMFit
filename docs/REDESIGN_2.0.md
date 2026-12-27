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

---

## Correction to the Phase 1 audit

Phase 1 recorded that **no hydration table exists**. That was wrong, and the
mistake was in how I looked: I searched for a *table* named hydration or
water, and it is a **column** — `daily_logs.water_oz`, with `setWater()` and
`fetchDailyLog()` already written against it.

The practical position is similar but not the same. The backend is there; it
has simply never been used — `daily_logs` holds **1 row, 0 of them with
water**. So a hydration ring is a dormant feature to switch on, not new
infrastructure to build. It stays out of Phase 2 because nothing would fill
it, but it is a smaller job than I said.

The other four gaps stand: body fat and lean mass have no column, no progress
photo has been uploaded, and six weigh-ins exist in total.

---

## Phase 2 — Today dashboard and workout overview

### A counting bug, found while reading

`fetchWorkoutsThisWeek` — the **"2 of 7 workouts"** line on the client's own
home screen — still counted `workouts` rows with no filter. Opening a session
creates the row, so that counts sessions nobody trained. The leaderboard and
the week streak were fixed on 24 December; **this third call site was
missed**, and it was wrong in production that same week:

| client | screen said | actually trained |
|---|---|---|
| ca3d | 4 | 4 |
| **aa00** | **2** | **1** |
| d489 | 1 | 1 |

Now requires a finished session with at least one logged set, the same bar
the other two use. The counting verifier was extended to cover it, so there
is no fourth call site waiting.

### Section 4 — the label the brief names

`3X / Rest` is gone. Worth saying exactly what was wrong with it: **"Rest"
was a literal word with no value after it.** The rest duration was never
interpolated, so the row promised a number it did not carry — and
`rest_seconds` has been in the database the whole time.

Both places now read the prescription out properly:

- collapsed row in a session: **3 sets · 6–8 reps** / **120s rest**
- pre-start overview: **3 sets · 6–8 reps · 120s rest**

Rest matters on the overview specifically because it is what turns "4
exercises" into "about 45 minutes", which is the question someone is actually
asking before they start.

### Section 3 — what Today now answers

Two of these were **already computed and thrown away**:

- **Block progress — "Week 5 of 8".** `weekOfBlock` was being handed to the
  AI assistant and never shown to the client it describes. It sits in the
  session card header, where it costs no vertical space.
- **Weekly consistency.** The trained-days list was already fetched, purely
  to work out which session was next. It is now seven cells, MON–SUN,
  Monday-first to match the rest of the app.

  **Three states, not two.** Trained is a fact, scheduled is a plan, and
  everything else is a rest day. Drawing only trained-or-not would make a
  rest day look like a missed one — the same quiet accusation the rest-day
  copy on the session card was written to avoid.

  Single letters were tried first and rejected: `M T W T F S S` has two Ts
  and two Ss, which is a puzzle on a strip meant to be read at a glance.
  Three letters fit in a 42px cell at 375px with room to spare.
- **Nutrition summary** — new. Calories consumed against target, a progress
  bar, and protein, linking to Food.
- **Sets** now appear beside the exercise count.

### What I deliberately did not do

**Calories did not come back as a dashboard.** They were removed from this
screen in a deliberate clear-out — eleven things competed for the first five
seconds and the session sat fourth — so the brief's "nutrition summary" is
**one line that links to Food**, not the four tiles, weekly chart and macro
breakdown that were taken off. The verifier asserts the chart and the full
macro breakdown stay away, because "add a nutrition summary" is exactly the
instruction that rebuilds a dashboard by accident.

**Everything added sits below the session card.** Section 3 requires the
primary action to be reachable without scrolling, and anything added above it
pushes Start Workout down a phone screen. There is a check on the document
order so it cannot drift.

**Per-exercise muscle group was not built.** Section 4 asks for it; the day
carries a muscle summary but no exercise does, and inventing one is the
fabrication section 11 forbids. Exercise thumbnails already existed.

### Verified

- 138 verifiers pass, local and UTC; `tsc` exit 0
- Rendered at 375px: nothing overflows, no label wraps, day labels 20–31px in
  42px cells, document width within 375
- 9/9 valid mutations caught, including restoring `3X / Rest` verbatim,
  restoring the row-counting bug, flattening the week strip to two states,
  and moving the fuel line above Start Workout

### Still open

Phases 4–7. The 32px week cells are display-only; if they ever become
tappable they need to reach 44px.

---

## Phase 3 — the active workout screen

Brief section 5. Thirteen things it asks for; eleven were already there.

### What was already right, and was left alone

- **The rest timer survives a sleeping phone.** It stores when the rest
  *ends* and subtracts from the clock on each tick, rather than counting a
  number down. A backgrounded tab's intervals are throttled or suspended on
  iOS, so a counting timer comes back wrong by most of the rest; this one is
  correct the instant the screen wakes, because it was never counting. The
  code says so in a comment and the comment is accurate.
- **Logged sets survive a refresh.** On load the screen finds the open
  workout, reads its sets back, rebuilds every row, and lands on the first
  exercise with work left rather than at the top. Nothing is kept in
  localStorage, and nothing needs to be.
- Large demonstration, set-of-total, previous performance, the recommended
  next weight, Log Set, the rest countdown, next-exercise preview, swap, gold
  PR styling with a celebration, and reduced-motion support were all present.

A number typed into a box but not yet ticked is lost on refresh. That is
correct: an un-ticked row is a plan, not a fact, and the screen has already
been through one round of fixing writes that fired on every keystroke.

### What was missing

**Increment and decrement controls.** The boxes were type-only. The most
common edit in the product is last week's weight plus five, and it needed a
keypad, with a wet thumb, between heavy sets.

Added as a row of four buttons under the set being worked on — `−5 lb`,
`+5 lb`, `−1 rep`, `+1 rep` — in `lib/set-stepper.ts`:

- Weight moves on a five-pound grid, because that is how plates and dumbbells
  come. Stepping from a number that is *not* on the grid lands on the next
  grid point rather than adding five to it: **112 up is 115, not 117**.
  Without that rule the grid drifts the first time anyone types an odd number.
- Neither value goes below zero.
- A tap always goes through `handleLogChange`, which un-ticks the set, so a
  stepper can never change a confirmed set quietly. The row only renders on
  an active, unticked set anyway.
- A timed hold gets no rep stepper; the preset row below it is the control
  for that.

**It is a row of four full-width buttons, not columns aligned to the boxes
above.** Measured at 375px, the rep box is 77px wide, so half of it is 35px —
under the 44px the brief asks for. The four buttons come out 66 × 44 each.
Each one also names its own step, so a button means something without
depending on which column it sits under.

**Live workout completion progress.** The pinned bar said `Training` and the
elapsed time. Elapsed time does not answer *how much is left*, and a pulsing
green dot beside a running clock already says "training" — the word was
spending the one line there on nothing.

It now reads `7 of 17 sets`, with a hairline fill across the bottom of the
bar that is visible during rest as well. The count comes from
**`tallySession()`, the same function the end-of-session prompt uses** — two
counts written separately drift the first time the rules change, and skipped
exercises and timed work are already special cases in there. On a day with
nothing countable it falls back to `Training` rather than reading `0 of 0`.

### Verified

- 139 verifiers pass, local and UTC; `tsc` exit 0
- `tools/verify-set-stepper.ts`: 50 checks, and the stepping rules are *run*,
  not grepped
- 20/20 mutations caught, including `112 + 5 = 117`, a dropped zero clamp, a
  stepper shown on a logged set, a button shrunk to 40px, `0 of 0 sets` on a
  cardio day, and a second count written beside `tallySession`
- Rendered at 375px: four buttons at 66 × 44, no label wraps, the bar fill
  reads 41% for 7 of 17, document width within 375
- `verify-set-entry-layout` caught the first attempt, which introduced a third
  column template in the set row. The guard was right and the row changed.

### Still open for phase 3

`lib/set-queue.ts` still sends a replaced set to the back of the queue, the
behaviour the food queue was built to avoid. Sets are not duplicated by it —
the row id is chosen before the write — but a correction can land after the
set it corrects. Left for the pass that touches offline sync.

---

## Phase 4 — the nutrition dashboard

Brief section 6. The six sections it asks to be organised into (Today, My
plan, Meal ideas, Portions, plus Eating out and AJM recommends) already
existed, so this phase is about what was on the Today screen and in what
order.

**Read from production first, 24 December 2026:**

| | |
|---|---|
| Active clients | 16 |
| Never asked what they cannot eat | **14 of 16** |
| Still on the factory targets (2000/150/250/70) | 7 of 16 |
| Meal plans ever saved | **0** |
| Days of water ever logged, by anyone | **0** |
| Clients who logged food in the last 14 days | 2 |

### Target admin moved into a menu

The screen opened with a full-width gradient **Recalculate Macros** button,
and beside the heading sat **Edit** and a red **Delete** that wipes every
nutrition goal. Three admin controls in front of the one number a client
opens this screen to read, one of them destructive and a thumb's width from
it.

All three are now behind a single gear in the card header. Nothing was
removed and deleting still asks for confirmation. Each menu row is a full tap
target; the destructive one uses `state-dangerlight`, measured at 5.57:1 on
the overlay surface.

### Hydration moved to the top

It was the **last** block on a 1,650-line screen, below the weekly chart, and
it has never been used once. Section 6 puts it at the top with calories and
macros, which is also the only honest explanation anyone has offered for the
zero. Its buttons were 32px; they are 44px now.

With hydration gone from the right-hand column, the meal list and the weekly
chart take the full width instead of two thirds.

### An empty log is not a small appetite

Section 6: *"Do not interpret incomplete food logging as confirmed low
calorie consumption."*

The headline read **1,180 left**, which sounds like a fact. For a client who
logged breakfast and nothing else it is not one — it is what is left of what
they remembered to type in. The card now carries **"2 of 4 meals logged"**
beside the percentage and, while any meal is outstanding, one line: *"This
counts only what you have logged so far today."* It disappears once
everything is in, so a client who logs properly is not nagged.

The count is `mealsLogged`, derived once and used by both the headline and
the meal-list header.

The weekly average was already honest — it excludes days with no log and says
"across N logged days". Left alone.

### The meal plan generator, on the screen people open

It has produced **zero plans** since it shipped. It was never broken: it is a
tab you have to know to press, and for most clients it then refuses, because
nobody has asked them what they cannot eat.

Today now carries a card that says which of the two situations the client is
in — and it says it in **`blockersFor`'s own words**, the same function the My
plan tab and the API use. Importing the refusal rather than rewording it
means a card inviting a client to build a plan the builder will turn down is
impossible. For 14 of 16 clients today it reads *"We have not asked what you
cannot eat yet"* and routes to the one-minute form; for the rest it offers
the plan.

It costs no extra request: the four preference columns ride along on the
setup query that already runs.

### A light-theme ring left on a dark card

`MacroRing` was being passed `bgStroke="#E5E7EB"` from when this page had a
white background, drawing a near-white circle behind every macro ring on a
near-black card. The component's own default is the dark-theme track; the
override is gone.

### Verified

- 140 verifiers pass; `tsc` exit 0
- `tools/verify-nutrition-dashboard.ts`: 54 checks, running `blockersFor`
  rather than grepping for it
- 24/24 mutations caught, including inverting the never-asked rule, dropping
  **each of the four** conjuncts in the placeholder-target rule separately,
  rewording the refusal instead of printing it, putting Delete back on the
  screen, sinking hydration below the meal list again, and restoring the
  light ring track
- Measured at 375px: menu 240px wide and inside the viewport, all three menu
  rows 238 x 44, water buttons 44 x 44, document width within 375

### Still open

**Three of the six nutrition tabs are white cards inside a dark app.**
`FoodGuide.tsx` (Meal ideas, Portions, Eating out) and `Recommends.tsx` still
use `bg-white` with `brand-navy` text — internally readable, but bright white
panels in a near-black product. Converting them is ~55 and ~24 token
references and is exactly the kind of change the dark-mode inherit trap
punishes, so it is its own piece of work rather than a tail on this one.

The Fats macro ring uses `#64748B`, the 1.0 slate, rather than a 2.0 token.
The palette has no fourth macro colour and changing a client-visible hue
without a reason in the brief would be a guess.

---

## The nutrition tabs are dark

Follow-up to phase 4. Meal ideas, Portions and Eating out (`FoodGuide.tsx`)
and AJM recommends (`Recommends.tsx`) were white cards with navy text inside
a near-black app. Internally readable, so nothing errored and no test failed
— they just looked like someone had left the lights on in four rooms.

### How it was done

Not by sweeping. Every light utility was put in a **translation table** and
the converter **stops on any token it does not recognise**, so a class cannot
be half-converted or quietly skipped. 110 tokens across the two files, 27
distinct ones, 0 unmapped, 0 left behind.

The interesting mappings:

| Was | Is | Why |
|---|---|---|
| `bg-brand-navy` (filled button) | `bg-brand-bluefill` | a solid navy button on a near-black card is a button-shaped hole |
| `bg-brand-navy/40` (scrim) | `bg-black/60` | a navy wash is for dimming a white page |
| `bg-white` (card) | `bg-surface-raised` | |
| `bg-white` (sheet) | `bg-surface-overlay` | a sheet sits above the cards; raised would match the page behind it |
| `text-brand-slate` | `text-ink-3` | |

### The three things a token table cannot do

**The `<select>` needed an opaque surface.** Converted to `bg-white/[0.04]`
it would have been translucent, and a native option list takes its colours
from the control — on Windows that draws a white list. It sits on
`bg-surface-base` now, like every other select in the app. Confirmed live:
option text resolves to `rgba(255,255,255,0.95)`.

**The three inputs needed placeholder colours.** Stated outright rather than
left to the browser's own grey, because this app has been bitten once by a
colour nobody wrote down.

**The product tiles in AJM recommends** are supplement shots photographed on
white. A transparent PNG reads correctly on a dark tile; a JPEG carries its
own white box and no tile colour fixes that. The tile is light enough not to
fight either.

### Read back in the browser, not from the diff

This is the one change in this app that fails silently: `globals.css` sets
`body { color: var(--navy) }` and Tailwind's preflight gives form controls
`color: inherit`, so a control that loses its text colour renders navy on
near-black and the diff looks finished.

The real components were rendered on the dark base surface at 375px and
every text node's **computed** colour was read:

| | Text nodes | Navy | Solid light backgrounds |
|---|---|---|---|
| Meal ideas (incl. the preferences form) | 281 | **0** | **0** |
| Portions | 26 | **0** | **0** |
| Eating out | 69 | **0** | **0** |

All four form controls resolve to `rgba(255,255,255,0.95)`; the select sits
on `rgb(11,13,16)`. The ink scale on the raised surface measures 15.67,
10.85, 7.26 and 5.19 to one — all well past AA.

Not covered live: the supplement detail **sheet**, which needs a product to
open. Its surfaces were resolved from the class strings instead —
`rgb(32,37,45)` for the sheet and `rgba(0,0,0,0.6)` for the scrim.

### Verified

- 141 verifiers pass, local and UTC; `tsc` exit 0
- `tools/verify-dark-nutrition-tabs.ts`: 30 checks
- 15/15 mutations caught

One of those mutations exposed a hole in the check that mattered most. The
"does this control name a text colour" test was a substring match, so
`placeholder:text-ink-4` satisfied it — an input stripped of its own colour
read as fine. It is a **token** test now, ignoring anything with a variant
prefix, and all three variants of that mutation are caught.

### Still light, and now written down

`FoodSearchSheet.tsx`, `UnitPickerSheet.tsx` and `ResumeSession.tsx` are
still white. The first is a **full-screen** white sheet that opens whenever a
client searches for a food, which makes it the one worth doing next. The
verifier asserts all three are still light, so the list cannot go stale
without a test failing.

---

## The food logging sheets are dark

The last two white screens in the food flow. `FoodSearchSheet.tsx` was the
worst thing left in the app: a **full-screen** white sheet that opened every
time a client looked up a food, and `UnitPickerSheet.tsx` opened on top of it
to choose the serving unit. Darkening one without the other would have been a
dark screen that opens a white one.

### What a token table could not see

The guide tabs converted cleanly from a table of light utilities. This pair
did not, because the 1.0 off-white here was written as a **raw hex**:

| Hidden as | Count | Now |
|---|---|---|
| `bg-[#FAFBFD]` | 4 | `bg-white/[0.04]` |
| `hover:bg-[#FAFBFD]` | 7 | `hover:bg-white/[0.06]` |
| `placeholder:text-[#94A3B8]` | 1 | `placeholder:text-ink-4` |

A sweep over `brand-*` tokens would have reported both files clean and left
twelve light surfaces in place. The converter now fails on a raw light hex as
well as on an unmapped token, and the verifier checks for both.

Three `bg-white` were decided one at a time rather than mapped:

- Both **sheets** take `bg-surface-overlay`. They sit above everything.
- The **unselected serving chip** takes `bg-white/[0.05]`. Given the sheet's
  own colour it would have vanished into the sheet.

### The chip border

Converted straight across, the unselected chip's border measured **1.46:1**
against the sheet. Better than the 1.13:1 it had on white, but a chip is a
**control**, and its boundary is the only thing saying so — WCAG asks 3:1
there. Raised to `border-white/[0.35]`, which measures **3.15:1**. It is the
one place in these files that does not use the 0.06–0.12 hairline, and the
verifier pins the value with the reason written next to it.

### Read back in the browser

Both sheets were rendered on the dark base at 375px with the search API
stubbed in the harness, so the results list and the serving screen actually
painted. **That serving screen is the one reported in the gym as "dark blue
on black and hard to read."**

| | Text nodes | Navy | Solid light backgrounds |
|---|---|---|---|
| Both sheets, empty | 9 | **0** | **0** |
| Search results | 30 | **0** | **0** |
| Serving size + quantity | 30 | **0** | **0** |

Both dialogs resolve to `rgb(32,37,45)`. The search input is
`rgba(255,255,255,0.95)` on `rgba(255,255,255,0.04)`. Chip text 8.68:1
unselected, 5.62:1 on the blue fill. Document width 375 — nothing overflows.

### Verified

- 141 verifiers pass, local and UTC; `tsc` exit 0
- `tools/verify-dark-nutrition-tabs.ts` renamed to
  `tools/verify-dark-studio-surfaces.ts` and widened to all four components:
  53 checks
- 17/17 mutations caught

Two of those mutations were my own test's fault before they were the code's.
A `<select>` match came from **prose** — the unit picker's doc comment opens
by explaining why a native select is wrong on a phone — so the scan read a
comment as JSX, found no className and failed the file. Comments are stripped
before the scan now. And a mutation that darkened *one of four* inputs in a
still-light file was reported as a miss when the verifier was right: a
part-darkened file is still light. Re-run darkening the file completely, it
is caught.

### Not changed, on purpose

Five touch targets in these two files are under the 44px the design system
asks for: the quantity steppers are **40 × 40**, the sheet close buttons 36
and 32. Real, and worth a pass of its own — but sizing is not a colour change
and mixing the two would make this diff hard to check. The Add button
measures 44 and the search input 48.

### Still light

`components/studio/ResumeSession.tsx`, and a fourth found by scanning all 64
studio form controls for ones with no colour of their own:
`components/studio/CoachNutritionOverride.tsx`, the coach's macro override
form — four inputs on `bg-white` with `border-gray-300`. Both are asserted
still-light, so the list cannot go stale.

---

## Nothing in the food flow is smaller than a thumb

The design system has said 44px since phase 1 — `tap: '44px'` sits in the
spacing scale — and the food flow quietly ignored it. Anthony uses this app
mid-set, one-handed, with wet hands.

### Measured, not estimated

A first pass guessed heights from class names and found 87 candidates across
19 files. Those guesses were wrong often enough to be useless: a `py-2`
button is 36px with a 14px label and 40px with a 16px one, and no regex adds
that up. So every `<button>` and `<a href>` class string in the studio was
rendered standalone and **measured** — a button's height comes from its own
padding and font, so rendering it on its own measures what it measures in
place.

**96 of 166 came back under 44.**

Two things that first sweep got wrong, both found by checking rather than
assuming:

- **Template-literal classes were invisible to it.** Nine buttons build
  their class with `${...}` colour branches. The `${}` only swaps colours —
  every padding class sits in the static part — but the scan skipped them
  entirely, hiding eight small targets including a 30px chip.
- **Content-sized buttons were measured wrong.** A meal row wrapping a photo
  renders 24px with the word "Add" in it and far taller in place. One false
  positive, excluded by name.

### What changed, in the food flow

**37 targets**, across FoodSearchSheet, UnitPickerSheet, BarcodeScanner,
FoodGuide, MyPlan and Recommends:

| Kind | Was | Now |
|---|---|---|
| Close buttons | 32, 36 | `w-tap h-tap` |
| Clear-search X | 24 | `w-tap h-tap` |
| Serving steppers | 40 | `w-tap h-tap` |
| Recommends arrow | 32 | `w-tap h-tap` |
| Padding-driven buttons | 30–42 | `min-h-tap` + centring |
| Text links | 20, 24 | `min-h-tap inline-flex` |
| Already ≥44 on padding alone | 44–52 | `min-h-tap` anyway |

That last row matters. Five buttons already cleared 44 because of their
padding, with nothing stating a floor — one font change from 36 again, and
nothing would have said so.

### Two places the rule needed a hand

**The clear-search X sits inside the search box.** At 24px it cleared the
text. At 44px it would have sat on top of it. The box's right padding grew
with it (`pr-tap`) and the button moved flush to the edge. Measured: input
343 × 48 with 44px of right padding, button 44 × 44 at x 315–359 — inside
the reserved space, clear of what is typed.

**One button says `text-left` and means it.** The rule centres a label in
its taller box; that one got the height and kept its alignment.

### Measured again afterwards

37 of 38 now render at 44 or more — 33 at exactly 44, the rest 48 to 56. The
one still under is the photo card, which is tall in place.

On the serving screen at 375px every control is now 44 or more: back button,
both steppers, all three serving chips, and the Add button. **The three
chips now fit on one row** — "2 servings" used to be cut off at the edge.
Document width 375, nothing overflows.

### Verified

- 142 verifiers pass, local and UTC; `tsc` exit 0
- `tools/verify-touch-targets.ts`: 19 checks
- 13/13 mutations correct, including a **negative control**: shrinking an
  `<svg>` icon must NOT be flagged, and is not

That negative control exists because the first version of the check scanned
whole files for `w-N h-N` and flagged every 16px icon and a 32px spinner. A
small icon inside a 44px button is right. The check reads the button's own
class now.

The verifier does not try to measure — it checks the thing that is static
and that actually regressed: whether each button names a **floor** at all.

### Not done

**71 small targets remain outside the food flow**, the largest groups in
`app/studio/programs/page.tsx` (the workout screens), `ProgramBuilder.tsx`
and the coach-only panels. The workout screens are the ones a client touches
mid-set, so they are the obvious next pass. The measurement method above
applies unchanged.

---

## The workout screens

The screens a client touches mid-set, with chalk on their hands. **75
targets changed**, and six that a class cannot fix, named.

### The worst one in the app

The exercise progress strip — the row of bars above an active workout that
says "3 of 6" and jumps between exercises when tapped — was **6 pixels
tall**.

Making it 44 would stop it being a progress strip, so the **reach** grew
instead of the box: an invisible 44px target drawn over the 6px bar with a
`before:` pseudo-element. It still looks like a hairline. It measures
**55 × 44** to a finger.

### The thing that nearly shipped a worse bug

The same trick was applied to six other small controls, and then **taken
back off five of them**.

In the program builder, **Move up and Move down sit two pixels apart**. Two
centred 44px reaches there overlap by eighteen pixels, and in an overlap the
*later* element wins — so the bottom of the visible **up** arrow would have
moved the exercise **down**. The intensity switch sits between a label and a
button row; the done-checkbox sits beside the weight input it would have
started stealing taps from.

A reach that overlaps a neighbour is worse than a small target. Only the
progress strip keeps one, because `inset-x-0` holds it inside its own width
— sibling bars cannot steal each other — and above it is padding, below it a
line of label text, neither of them a control. The verifier now asserts
there is exactly **one** reach in the codebase, so a second cannot appear
and overlap it.

### Measuring, again

`getBoundingClientRect` cannot see a hit area, so the reach was checked with
`elementFromPoint`, walking outward from the centre until the probe stops
hitting the element. That is what a finger does.

It also caught the first attempt being wrong. `before:-inset-y-[19px]`
arithmetic produced 43 and 30 where 44 and 48 were intended. An explicit
centred `before:w-tap before:h-tap` box cannot be off by a rounding error,
and measures right every time.

An earlier run of the same probe reported everything as unreachable. The
cause was the harness, not the code: the controls sat under the marketing
layout's sticky header, so every probe read the header. The harness now
offsets 320px.

### What changed

| | |
|---|---|
| Grown to a real 44px box | 36 |
| Given an explicit floor (already ≥44 on padding) | 39 |
| Reach grown, look unchanged | 1 |
| Height comes from content — left alone, named | 4 |
| **Still under 44, named** | **6** |

After: **98 of 99** ordinary targets measure 44 or more — 53 at exactly 44,
the rest 46 to 58. The 99th is the progress strip, which measures 6 by
rectangle and 44 by finger.

### Still under 44, and why a class cannot fix it

- `page.tsx:4767` intensity switch — 24px, between a label and a button row
- `page.tsx:4875` done checkbox — 24px, beside the weight input
- `ProgramBuilder.tsx:275, 283` Move up / Move down — 24px, stacked 2px apart
- `ProgramBuilder.tsx:292, 399` delete — 28px, in a dense row

Each needs a **layout** decision, not a size class: either the row gets
taller or the controls get rearranged. Pinned by count in the verifier so
the list can only shrink deliberately.

### Verified

- 142 verifiers pass, local and UTC; `tsc` exit 0
- `tools/verify-touch-targets.ts`: 47 checks
- 17/17 mutations correct, including a negative control

One real hole was found and closed. The 44px threshold was **vacuous**:
nothing in these files happens to use `h-10`, so loosening the rule from
44px to 40px changed no result and went unnoticed. The rule is now tested
directly against known inputs, and both the 40px and 36px versions of that
mutation are caught.

One mutation was discarded as invalid — it rewrote the assertion itself
rather than the code under test, which no test can catch.

---

## The sweep is finished

**Every button in the studio is now at least 44px**, and the rule that
keeps it that way covers the folder rather than a list of files, so a screen
added next month is checked without anyone remembering to add it.

### The last 76

33 of them already cleared 44 on padding alone and only lacked a stated
floor. **43 were genuinely too small.** The ones worth naming:

- **The Send button in Messages was 36px.** The only way a client replies
  to their coach.
- Four quick-add chips on the Food tab at 28px, and four text actions in
  the macro editor at 20px.
- Save / Cancel pairs at 32–38px in the feedback box, travel switch and
  training-days picker.

Three needed a judgement rather than the rule:

- **The profile chip in the header** measured 28px in the harness and is
  **44+ in place** — it wraps a 44px avatar. A false positive, named.
- **The notification toggles in Settings** are 24px by design. The rows sit
  ~60px apart, so a 44px vertical reach cannot touch the switch above or
  below, and `inset-x-0` keeps it at the switch's own width. Measured by
  finger: **44 × 44**. It is the second and last control in the codebase
  allowed a reach.
- **The Send button** grew its box; the input beside it is `flex-1` and
  gives up the 8px.

### Where it ends

| | |
|---|---|
| Ordinary buttons at 44px or more | **225 of 225** |
| Reach grown, look unchanged | 2 |
| Height from content — named | 6 |
| Still under 44 — named | 6 |
| **Total** | **239** |

141 sit at exactly 44; the rest run 46 to 58. Measured at 375px.

Both reach controls were checked with `elementFromPoint`, which is what a
finger does: the 6px progress strip reads **65 × 44**, the settings switch
**44 × 44**. The probe also confirms the progress bars **do not overlap** —
8px to the right of one bar is the next bar, not the first — so they cannot
steal each other's taps.

### The rule now

`tools/verify-touch-targets.ts` walks `app/studio` and `components/studio`
and requires every `<button>` and `<a href>` to name a height floor. Three
exception lists, each by file and line and each **pinned by count**:

- `CONTENT_TALL` (6) — height comes from a child
- `REACH` (2) — the look is the point, so the hit area grows instead
- `KNOWN_SMALL` (6) — genuinely small, needs a layout change

Nothing outside `REACH` may carry a reach, because two reaches near each
other steal one another's taps.

### Verified

- 142 verifiers pass, local and UTC; `tsc` exit 0
- 20 checks, **11/11 mutations correct**

The mutation that matters most: **a brand-new file is dropped into
`components/studio` carrying a 28px button, and the check fails.** That is
the whole reason the rule walks the folder, so it is tested directly rather
than assumed. Shrinking an `<svg>` icon is the negative control and stays
correctly ignored.

### What is left

Six controls, each needing a **layout** decision rather than a size class:
the intensity switch and done-checkbox in the workout logger (24px), Move
up / Move down in the builder (24px, stacked 2px apart) and its two delete
buttons (28px). Growing their boxes would reflow dense rows; growing their
reach would overlap the control beside them. They are listed in the
verifier and cannot be forgotten.

---

## The last six

The six controls that needed a layout decision rather than a size class.
**The exception list is now empty.**

### What each one was

| Control | Was | Now |
|---|---|---|
| Intensity switch | 24px toggle, dead label beside it | the **whole row** is the switch, 318 × 44 |
| Done checkbox | 24px box in a 40px column | 44 × 44 target, box still looks 24 |
| Move up / Move down | 28 × 24, stacked 2px apart | 44 × 44, **side by side** |
| Remove exercise | 28px × wedged between them | its own labelled row in the config sheet |
| Remove day | 28px × | 44 × 44 in place |

### The intensity switch

The label said "Intensity Technique" and did nothing. Only the 24px toggle
responded, so a thumb landing on the words looked like a broken app. The row
is now one button: label, toggle, 44px tall, 318px wide. The toggle is
decoration.

### The reorder arrows, and a comment that was wrong

The comment above them read "Move buttons as well as the obvious drag."
**There is no drag-and-drop in this builder** — no drag handlers of any kind.
These two arrows are the only way to reorder an exercise, which makes them
the feature, not a convenience.

They sat stacked two pixels apart. Side by side at 44 × 44 each, they cannot
overlap, and the measured gap between them is 4px.

**The new row is exactly as tall as the old one: 99.6px either way.** The
stacked arrows plus the delete × already forced that height, so the
side-by-side layout costs no density at all. A short exercise name gives a
73.6px row.

### Removing an exercise moved

Three 44px controls do not fit beside an exercise name on a 375px phone —
that is geometry, not preference. Something had to leave the row, and
delete was the right one: it is the rarest of the three and the most
destructive, and it had been sitting between the arrows and the card edge,
where a thumb aiming for "down" could delete the exercise instead.

It is now a full-width **Remove from this day** in the sheet that already
governs that exercise, in `state-dangerlight` rather than `state-danger`,
which fails AA on a tinted panel.

**This is the one real risk created today**, so both ends are pinned by the
verifier: the sheet must take an `onRemove`, must wire a button to it, must
still carry the label, and the builder must still pass one in. If any of
those goes, a client could build a day and never take anything out of it —
worse than the bug being fixed.

### The exemption list was a guess

Six buttons were exempt as "height comes from a child". **Nobody had
measured them.** Two were under 44:

- the collapsed-row status — one line of text and a 16px chevron when
  nothing has been logged, about **36px**
- the builder's day row — **42px**

All six were given a floor instead and re-measured: status 44, day name 44,
profile chip 48, exercise name 74, meal card and workout name taller still.
`CONTENT_TALL` and `KNOWN_SMALL` are both **deleted**. The only exception
left in the guard is the two controls whose hit area was measured by hand.

### Verified

- 142 verifiers pass, local and UTC; `tsc` exit 0
- `tools/verify-touch-targets.ts`: 25 checks, **14/14 mutations correct**

Every control measured inside a faithful reproduction of its real row —
same wrappers, padding and grid — because three of the six take their size
from the row around them and measure wrong standalone.

### What this turned up

**52 typing boxes in the studio state no height floor**, the largest groups
in `setup-nutrition` (9), `nutrition/page.tsx` (8), `check-in` (4) and
`CoachNutritionOverride` (4). One was fixed here because it sits in a row
that was being rebuilt: the intensity weight box, at 43.6px.

Inputs are not buttons and were never in this rule's scope. Counting them is
not the same as measuring them, so an unknown share already clear 44 on
padding. It is a pass of its own.

---

## Phase 5 — progress, charts and records

### The screen was fetching data it never drew

Every load of the progress screen fetched **122 personal records** and **300
workout rows**. The records were used to decide which milestone sentences to
print. The workouts were used for `.length`. Neither was ever shown.

That is the richest training data in the app — eight clients, one with 32
records and 83 finished sessions — and the screen showed bodyweight.

So the five sections the brief asks for are five sections whose data was
already in memory.

### The 130 lb plank

§8 asked me to investigate it. Here are all three plank records, exactly as
stored:

| weight | reps | set |
|---|---|---|
| 130 | 20 | 22 Dec 2026 |
| 45 | 60 | 30 Nov 2026 |
| 1 | 60 | 21 Oct 2026 |

**The weight is noise and the rep count is seconds.** A client typed
something into the weight box so the set would save — 1, 45, whatever —
and `exercise_prs` stored it as if a plank were a lift.

**The fix had already been half-applied, and that is the real finding.** The
logger knew: there is a comment saying a held exercise has no record here,
and `hit` is set to null for one. But `dbUpsertPR` was called *outside* that
guard, on a weight comparison. **The banner was suppressed and the row was
written anyway** — which is how a 130 lb plank record was created on 22
December, after the "fix". Suppressing a symptom is not fixing a cause.

### Records now know what they measure

`lib/record-measures.ts` answers one question: what is a record on this
movement measured in?

- **hold** — seconds. `force === 'static'` in the library: 104 movements.
- **bodyweight** — reps. `equipment === 'body only'`: 125 more.
- **load** — weight × reps, plus an estimated max. Everything else.

**No migration, and that is deliberate.** The brief warns against
overwriting historical data, and nothing here is overwritten: the measure is
derived from the library at read time, so all 122 rows stay exactly as
they were written. A hold *update* does not touch the weight column either —
it is noise, but it is recorded noise.

**The library already knew**, which is the same trick `lib/holds.ts` used:
`force` was sitting there unread. But `exercises.json` is 1.18 MB and the
progress screen has no other reason to download it, so the two lists are
generated into an 8 KB module, and `tools/verify-record-measures.ts`
re-derives both from the library on every run so the copy cannot drift.

**No distance record.** `workout_sets` has a `distance_mi` column and
nothing has ever written one. A record type with no data behind it is a
claim the app cannot keep.

### How they read now, measured on screen

| stored | reads as |
|---|---|
| Plank 130 × 20 | **20 sec** |
| Plank 45 × 60 | **1 min** |
| Decline Push-Up 170 × 40 | **40 reps** · 170 lb logged |
| Barbell Squat 225 × 8 | **225 lb × 8** · 285 lb estimated max |
| Calf Raise 60 × 30 | 60 lb × 30, **no estimate** |

A held record never shows pounds. A bodyweight record says "170 lb logged"
and **not** "bodyweight" — nobody can tell from the row whether 170 was the
client or a dip belt. A 30-rep set gets no estimated max rather than a bad
one, because Epley drifts badly past about 12.

The mid-workout celebration printed `{weight} lbs` whatever the record was.
It now prints the same phrase, so a minute-long plank reads as a minute.

### The five sections

**Overview · Strength · History · Body · Photos**, with 30 / 90 / all-time
filters. All chips measure exactly 44px at 375px and the strip scrolls
(463px of chips in a 375px window).

**Strength** is the new one: every record, most recent first, the figure in
gold — #F5C451 at 10.6:1 on the raised surface, and the only gold on the
screen.

**History** is the second: finished sessions with their set counts. It
filters `ended_at != null && set_count > 0`, because a workout row is created
the moment a session is *opened*. The old code passed the unfiltered
`hist.length` into the milestone engine, so abandoned sessions were being
counted as training.

### What is deliberately not here

`body_metrics` holds **six rows**. All six are bodyweight. **Not one waist,
chest, hip, arm or thigh measurement has ever been recorded by anybody**, and
one client has three weigh-ins while the rest have one.

So: no body-fat percentage, no lean mass, no percent-to-goal, no projection
of where the weight is heading. Each would have to be invented. The
measurement section says in words that nothing is recorded instead of drawing
an empty chart, a single weigh-in is called a single weigh-in, and the weight
line needs two points to exist at all.

The verifier scans the rendered markup for those words with **comments
blanked out first** — the page's own doc comment explains why there is no
lean-mass figure, and the first run failed on its own explanation.

### Verified

- 144 verifiers pass, local and UTC; `tsc` exit 0
- `verify-record-measures.ts`: 23 checks · `verify-progress-records.ts`: 74
- **25 of 25 valid mutations caught**, one negative control correctly ignored

One real hole found and closed: dropping a section from the switcher passed,
because the render block below still contained `section === 'History'`. The
check now reads the `SECTIONS` array itself, and additionally requires every
section in it to render something.

Two mutations were discarded as invalid — both changed code with no
observable effect, protected by a separately tested invariant (the two
measure lists are disjoint by construction, so the order they are checked in
cannot matter). The valid form of that mutation — making the exported lists
actually overlap — is caught.

---

## Phase 6 — Kid Striker, and the two things in the way

### What the floating chrome was costing

Two controls floated above every screen in the studio: Kid Striker at 86×100
pixels in the bottom-right, and a FEEDBACK pill at the bottom-left. Both were
always there, on every page, forever.

**Phase 1 "fixed" the obstruction by padding around them.** The bottom padding
on `<main>` went to **196px on a phone** so nothing scrolled underneath the
character. The arithmetic came out right and the point was missed: every
screen in the app now ended in a sixth of a phone of empty space, held open
for a cartoon.

### What the data said

| | since | exchanges / messages | people |
|---|---|---|---|
| Kid Striker | logging added **7 Dec 2026** | **0** | 0 |
| Feedback pill | **8 Aug 2026** | **1** | 1 |

**Kid Striker has no recorded conversation at all.** Eighteen days of logging,
sixteen clients, nothing. Before 7 December nothing was recorded either way,
so this is not "never used since launch" — it is "never used since we started
counting", which is as much as the data supports.

The feedback pill collected **one message in five months**.

So between them, the two permanent floaters produced one interaction, and cost
every screen 196px.

### What changed

**Kid Striker moved into the header**, next to the profile avatar: his own
artwork (`kid-striker-head.webp`), 44×44 like every other control in that bar,
with the artwork drawn at 32px. The character and the artwork are preserved
exactly as the brief requires — what is gone is the *oversized persistent
floater*, which is what §9 actually asked for.

**Feedback became a menu item.** `FeedbackButton` is now `FeedbackSheet`: no
pill, no fixed position, the same form, opened from the profile menu where
people already look for the things that are about them (§10).

**The chat window dropped 76px.** It used to open at 160px because it had to
clear a 100px character standing at 88px. It now sits at 84px, just above the
tab bar, where a sheet belongs.

**The padding came back down**: `196px → 148px` on a phone, `132px → 88px` on
a desktop. Every studio screen gets 48px of its bottom back.

### Measured at 375px

| | |
|---|---|
| Kid Striker header button | **44 × 44** (artwork at 32px) |
| Profile menu items | 46px each, "Send feedback" included |
| Active-workout bar | **61.6px**, standing at 76 → reaches **137.6px** |
| Tab bar | **62.8px** |
| Bottom padding | **148px** phone, **88px** desktop |

### The guard had gone quiet, and that is the real lesson

`verify-floating-chrome.ts` compares the padding against the tallest floater.
Kid Striker was the only floater that declared its own height in a class
(`h-[100px]`) — the nav and the resume bar are sized by their contents. So the
moment he left, **nothing declared a height, and the check compared 148px
against negative infinity and passed itself.**

It now carries two heights measured in a browser, keyed to the elements by
signature, and **fails if a persistent floater appears that neither declares a
height nor has one recorded**. The arithmetic is bounded from both sides: the
padding must clear the tallest floater, and must not exceed it by more than
48px, so the phase 1 mistake cannot be made again in either direction.

It also strips comments before reading anything, because the first run after
this change found no padding at all — it had matched the line
`which is why <main> carried 196px of bottom padding`, which is a **comment in
the layout explaining this very fix**. Third time this trap has been sprung
here.

### Verified

- 144 verifiers pass, local and UTC; `tsc` exit 0
- `verify-floating-chrome.ts`: 23 checks
- **14 of 14 mutations caught**, including "Kid Striker is deleted instead of
  moved", "the 86×100 floater comes back", "the feedback pill is welded back
  onto every screen", and "a new persistent floater arrives with no measured
  height" — plus two negative controls proving comments are not read as code

---

## Phase 7 — regression, accessibility, mobile

### Sentences were being set at label size

The type scale is named after the **job** a size does: body 17px, label 15px
for "secondary lines, nav", caption 13px for "units, timestamps". That is a
good scale, and it was being used to set **sentences**.

**Sixty-nine of them.** Including:

| | was | |
|---|---|---|
| "Anthony is a certified personal trainer, not a dietitian…" | **15px** | the medical disclaimer |
| "That looks like your bodyweight. Put ADDED weight here…" | **13px** | the warning that stops a bad PR |
| "Macro values are estimates. Photo recognition uses AI…" | **13px** | the accuracy disclaimer |
| "A full day built to your own numbers, from food you said you eat…" | 15px | the meal-plan explainer |

A label can be 15px because you *recognise* it. A sentence has to be *read*.
All 69 are now at body size; 4 more were uppercase tracked labels and were
correctly left alone.

### The typing boxes

The button sweep floored every button and never touched the boxes you type
into. A static count said 57 of 67 had no height floor. **Measured at 375px,
11 of the 39 distinct shapes were actually under 44px** — the shortest at
**29.6px** — and the rest were already fine, because an input's height is its
padding plus its line-height and no class states that.

Every visible box now carries an explicit floor: 13 that measured short, then
33 more that measured fine but had no floor to keep them that way, then 7
behind shared class constants. **Measured again afterwards: 0 of 38 shapes
under 44px, 0 below 16px type.**

**The checkbox was a false alarm.** `setup-nutrition` has a 16px checkbox, and
it is not a touch-target failure: it sits inside a `<label>` with `p-3.5` and
body text, so the row is the target at over 50px. Growing the box would draw a
giant tick. The guard exempts checkboxes and radios *and asserts the padded
label row around each one*.

### Two findings that were my own scanner being wrong

Worth recording, because the wrong answer was the plausible one.

**145 "animations with no reduced-motion escape" — already handled.**
`app/globals.css` has a global `prefers-reduced-motion` block covering
`animation-duration`, `iteration-count`, `transition-duration` and
`scroll-behavior`, plus `<MotionConfig reducedMotion="user">` for Framer, plus
a deliberate exception so `.animate-spin` keeps turning — *a stopped spinner
reads as broken*. `verify-reduced-motion.ts` already fails if either half goes
missing.

**9 "icon-only buttons with no accessible name" — all have visible text.**
Every one had a `<span>` or an expression beside the icon that my inner-text
test did not see.

Real result: **56 controls remove the default focus outline and all 56 put
something back.**

### A component nobody renders

`CoachNutritionOverride.tsx` is the last fully light-themed thing in a dark
app — four white inputs, grey borders. Three verifiers list it as a styling
holdout.

**Nothing renders it.** The only references in the repository are the file
itself and those three verifiers. It arrived in `7c70275` with the nutrition
goals system and was never wired to anything.

It is **not** deleted: a coach-facing override for a client's macro targets is
a real thing Anthony might want, and that call is his. It now says at the top
of the file that nothing renders it, so the next audit stops treating it as a
screen with a colour problem.

### The ten acceptance criteria

| § 13 | evidence |
|---|---|
| consistent design system | 53 dark-surface checks, type scale, contrast |
| discoverable primary actions | Start/Resume above the fold (phase 2) |
| **readable on small mobile** | **69 sentences raised; 0 of 38 boxes under 44px or 16px** |
| no floating obstruction | phase 6; 23 floating-chrome checks |
| logging still works | set and food queues, 145 verifiers |
| historical data intact | 122 PR rows untouched (phase 5, read-time measure) |
| charts reflect actual data | phase 5; no fabricated metrics |
| PRs use appropriate measurement types | phase 5; hold / bodyweight / load |
| **subscription permissions unchanged** | **see below** |
| existing tests pass | 145 verifiers, local and UTC; `tsc` 0 |

**On entitlements, checked rather than asserted.** Diffing every file the
whole redesign touched (phase 1 → here) against pricing, tier, entitlement,
subscription, Stripe, auth and middleware paths returns exactly one file:
`MembershipPaywall.tsx`. Every changed line in it is a class string. Across
all seven phases, **not one gate, tier, price or coupon changed**.

### Verified

- 145 verifiers pass, local and UTC; `tsc` exit 0
- `verify-readable-mobile.ts`: 6 checks, **12 of 12 mutations caught**,
  including both anti-vacuous cases and three negative controls
- `verify-input-contrast.ts` broke on this change and was right to: it pinned
  the two boxes Anthony named by requiring `text-ink` to be the **first**
  class, and a height floor in front of it read as a missing colour. Loosened
  in that one dimension only — re-tested, it still catches the colour actually
  being dropped.

---

# After the redesign — what a client actually downloads

The seven phases were about what you see. This one is about what gets sent,
which no visual audit can find.

## Three things sent at many times the size they are used at

### The favicon: 498,474 bytes, drawn at 16 pixels

`public/favicon.png` is the **1024 × 1024 master**, and `app/layout.tsx`
served it raw as *both* the browser tab icon and the iOS home-screen icon:

```ts
icons: { icon: '/favicon.png', apple: '/favicon.png' }
```

Every page load, every visitor, marketing site included — half a megabyte for
something a browser draws at 16 to 32 pixels.

`/favicon.png` and `/AJMfit.png` are **byte-identical on the live site**
(498,474 each). The favicon is a copy of the logo.

Now `icon-32.png` (**2,079 bytes**) and `icon-180.png` (**37,700 bytes**),
both resized from that same master, which is kept exactly as it was.
**Nothing about the logo changed** — it is no longer sent at fifty times the
size it is drawn at.

### The email logo: 498,474 bytes, drawn at 44 pixels

Six emails — the weekly digest among them — carried:

```html
<img src="https://ajmfit.com/AJMfit.png" width="44" height="44" />
```

Measured against the live site, the same logo through Next's own optimiser at
`w=96`:

| | bytes |
|---|---|
| `/AJMfit.png` | **498,474** |
| `_next/image?url=%2FAJMfit.png&w=96&q=75`, WebP | 5,128 |
| the same, no `Accept` header (plain PNG) | **4,644** |

All six now use the optimiser URL. No new asset, no change to the artwork —
**a 99.1% reduction** on every email AJM Fit sends.

### The exercise library: 1,157 KB on every workout screen

`app/studio/programs/page.tsx` fetched the whole of `exercises.json` on mount.
Where that weight actually is:

| field | | |
|---|---|---|
| **instructions** | **568 KB** | **49.1%** |
| images | 230 KB | 19.9% |
| everything else | 120 KB | 10% |

**Half the file is step-by-step text for 869 movements, shown one at a time
and only if you tap for it.** A client doing five exercises was downloading
the instructions for the other 864 before their first set, on a gym
connection.

Split, additively:

| file | size | when |
|---|---|---|
| `exercises.json` | 1,157 KB | **unchanged** — still what ops scripts and verifiers read from disk |
| `library-slim.json` | **443 KB** | every workout screen |
| `instructions.json` | 590 KB | only when a sheet showing steps is opened |

**62% off the screen clients open most.** Both the client and coach pages use
it. The steps merge into the library already in memory, so every sheet that
reads `.instructions` keeps working untouched; the coach page keeps its own
map because it holds the selected exercise as a snapshot.

## What was checked and was fine

**The in-app logos are not a problem.** `AJMfit.png` and `AJMfit-mark.png` are
large on disk but every in-app use goes through `next/image` with AVIF and
WebP enabled, so the browser never receives the original. Worth stating,
because the file sizes look alarming and the conclusion is wrong.

## Verified

- 146 verifiers pass; `tools/verify-payload.ts`: **25 checks**
- **11 of 11 mutations caught**, including "the screen goes back to the full
  1.1 MB library", "the steps move back onto the critical path", "the tab icon
  goes back to the 1024px master" and "the 1024px master is deleted" — plus a
  negative control proving a comment naming the file is not read as a fetch
- Both generated files are **re-derived from `exercises.json` on every run**,
  so the split cannot drift

---

# The reminder system was working by accident

Every scheduled run reported success. Both real defects were invisible
because nothing ever failed.

## The digest was emailed twice a day for 25 days

`vercel.json` and `.github/workflows/cron.yml` **both** scheduled
`/api/cron/digest` and `/api/cron/reminders`. `cron_runs` shows the pair every
single day, with identical summaries:

| day | digest ran at (UTC) |
|---|---|
| 12-25 | **12:00** and **18:35** |
| 12-24 | **12:00** and **18:34** |
| 12-23 | **12:00** and **18:52** |

The exact-on-the-hour run is Vercel, which is punctual to the minute. The late
one is GitHub Actions, which on this repo runs **5–10 hours behind schedule**,
measured across 95 runs.

This was a *deliberate* trade-off, and the workflow said so: *"If Vercel's own
crons ever start firing... a second digest email is noise rather than harm.
Having two schedules is a better failure than removing the one that might start
working."* At the time, Vercel's crons had never fired — `cron_runs` held one
row in the product's whole history.

It was **right** about the reminders and **wrong** about the digest. Being told
the same thing twice a day is how someone learns to stop reading it, and this
digest is the only way Anthony hears that a client has gone quiet.

## The punctual reminder run sent nothing. Not once.

Every Vercel reminders row reads the same:

```
0 at their hour, 0 sent
```

Because **22:00 UTC is 17:00 in New York**, `DEFAULT_PREFS.send_hour` is **18**,
and `notification_prefs` is **empty** — so all 18 clients are on that default.
`17 < 18` skipped every one of them, every day.

Clients were getting their nudges **only because GitHub Actions runs hours
late**, landing near 21:00 New York where `21 >= 18` passes.

> The reminder system has been working by accident. Had GitHub ever run on
> time, every client would have quietly stopped hearing from us — and every
> run would still have reported success.

## What changed

| | before | after |
|---|---|---|
| digest | Vercel **and** GitHub | Vercel only (punctual, 07:00 ET). GitHub keeps it for manual runs |
| reminders, punctual | 22:00 UTC = **17:00 ET**, reaches nobody | 23:00 UTC = **18:00 ET**, the promised hour |
| reminders, hourly | once a day | **every hour**, which is what the route was written for |
| close-workouts | GitHub only | unchanged |

Reminders keep **two** schedulers on purpose. A second run cannot send a second
message: `notifications_sent` has a unique index on
`(user_id, kind, occurrence_key)` and the route claims that key *before*
sending. Verified against the live database — Postgres refused a duplicate
insert with `23505 on notifications_sent_once`. And Vercel's crons have already
died silently once here, for five weeks; one scheduler for the only messages
clients receive is the failure this product already lived through.

## A correction to my own alarm

I first reported 4 duplicate notifications. That was a bad query on my part —
`occurrence_key` is just the date, scoped per user and kind, so two different
people on the same day legitimately share it. Checked properly on
`(user_id, kind, occurrence_key)`: **no client has ever received a duplicate.**

## Verified

- 147 verifiers pass local and UTC; `tools/verify-cron-schedules.ts`: **25 checks**
- **16 of 16 mutations caught**, 2 negative controls correct
- The hour check is computed from `DEFAULT_PREFS.send_hour` and
  `DEFAULT_TIMEZONE`, in January *and* July, so raising `send_hour` fails it
- It also catches a step keyed to a cron expression that no longer exists, a
  schedule no step answers, and a new `/api/cron/*` route with no scheduler
- One real hole found and closed: the at-or-after check originally grepped a
  **comment**, and an exact-hour mutation went straight through. It now reads
  the operator from comment-stripped source

---

# "0 sent" and "nothing to send" were the same sentence

Follow-on from the cron audit. That one found the reminder job reaching
nobody for 25 days. This one asks why nobody could tell.

## What the only readable line actually said

```
0 at their hour, 0 sent          ok: true
```

`sendReminder` returned a plain `false` for **three unrelated things**:

| returned false because | is it a problem? |
|---|---|
| the nudge already went out today | **no** — that is the dedupe working |
| the client has no email address | **yes** |
| the send threw | **yes** |

The route collapsed all three into one count of successes, so that line read
identically whether the system was healthy or completely broken — and `ok` was
a literal `true` either way.

> A summary that cannot tell "nothing needed doing" from "every send failed"
> is the reason nobody looked for 25 days.

## What it says now

`sendReminder` returns a word, not a boolean:
`'sent' | 'already_sent' | 'no_email' | 'failed'`. The route tallies them and
names every one:

```
16 at their hour, 12 sent, 3 already had one today, 1 FAILED to send
```

and `ok` is **earned**: false when anything failed or when a client had no
address on file. `close-workouts` already did this — it writes
`ok: closed === rows.length` rather than a flat `true` — so this is the rest of
the jobs catching up to the one that had it right.

## The wider sweep that found it

I classified all 221 `try`/`catch` pairs in `app`, `lib` and `components` by
pairing each `catch` with its own `try` block, rather than grepping nearby
lines:

| handler does | count |
|---|---|
| logs to console | 101 |
| signals the user or caller | 71 |
| **silent** | 47 |
| re-throws | 2 |

Of the 47 silent ones, **12 only touch `localStorage` or `JSON.parse`**, where
silence is correct — a blocked storage read in private browsing should not
raise anything. **7 sat on a database write**, and on inspection six of those
are deliberate and documented (releasing a notification claim, best-effort
session context, recording that a cron ran). The reminders summary was the
one that mattered.

**There is no error reporting service in this project at all** — no Sentry, no
Bugsnag, nothing. Server errors go to Vercel's function logs and client errors
to the user's own console. Adding one is a dependency and an account, so it is
Anthony's call, not mine; it is on his list.

## A guard that the anti-vacuous guard caught

Renaming those returns broke `verify-email-truth.ts`, which counted
`return false` to find failure exits. With the words in place it found **zero**
exits and failed rather than passing vacuously — which is exactly what that
check exists to do. It now counts the words too, and `return false`, so a
revert cannot slip past. Re-mutated afterwards: it still catches a claimed
notification slot that is never released.

## Verified

- 148 verifiers pass local and UTC; `tools/verify-cron-reporting.ts`: **24 checks**
- **15 of 15 mutations caught**, 3 negative controls correct
- The rule is per job: a literal `ok: true` is allowed only if some other
  insert for that same job can write a non-true `ok`
- One real hole found and closed: the tally could be computed and then
  **ignored**. A mutation that kept every `parts.push` but rebuilt the summary
  from successes alone passed every check. It now asserts the summary is built
  from those counts

---

# What the build trusts, and what the front door accepts

## 14 known vulnerabilities in production dependencies

`npm audit` had never been run against this project. Production surface:

| | before | after |
|---|---|---|
| **production** | **14** (2 moderate, 9 high, **3 critical**) | **4** (3 high, 1 critical) |

**Nine were patched with no declared version change at all** — only
`package-lock.json` moved, so nothing in `package.json` was touched.

**One critical came from a dependency the app never imports.** The chain:

```
pdfjs-dist  ->  canvas (optional)  ->  @mapbox/node-pre-gyp  ->  tar (critical)
```

`pdfjs-dist` was a **production** dependency used by exactly one thing —
`scripts/extract-docs.mjs`, a local one-off script. Moving it to
`devDependencies` removed `tar` (critical), `@mapbox/node-pre-gyp` (high) and
`pdfjs-dist` itself (high) from what ships, and the app cannot tell the
difference because it never referenced it.

### The four left all need major upgrades — Anthony's call, not mine

| package | severity | needs |
|---|---|---|
| `next` 14.2.21 | **critical** | next@16 — two majors, on a live app |
| `postcss` 8.4.31 *(nested under next)* | high | the same Next upgrade. Build-time only |
| `nodemailer` 9.1.1 | high | nodemailer@11. This sends every client email |
| `zod` 3.25.76 | high | zod@4 |

Top-level `postcss` is already 8.5.35 and fine; it is Next's own bundled copy
that is behind.

## Nothing capped a request body. Anywhere.

**24 of 25** JSON-accepting API routes had no ceiling of any kind, including
**six with no authentication at all**: `/api/apply`, `/api/newsletter`,
`/api/lookup-food`, `/api/lookup-barcode` and the two blueprint routes.

`/api/apply` is the sharp end — it is how all seventeen clients joined:

- `equipment: z.array(z.string()).min(1)` — a floor, **no ceiling**
- no string in the schema had a `.max()`
- the form has **no `maxLength` on any input** either
- installed zod carries **GHSA-mrhx-c7xc-m3w5**: memory exhaustion while
  validating oversized constrained collections

> The route does rate-limit. But the limiter counts rows in `applications`
> and needs the parsed email to do it — so it never saw an oversized request.
> The body was read first.

`lib/request-body.ts` now caps every public route at **64 KB**, and it refuses
at the door: the stream is read in chunks and abandoned the moment it goes
over, so an oversized body is never held in full. `content-length` is checked
first where given, but it is a claim by the caller, so the running total
decides. Every field in the apply schema now has a ceiling as a second layer.

The file deliberately **does not import `next/server`** — it returns a status
and a message and each route builds its own response. A cap is behaviour, and
a verifier cannot exercise a module that drags the framework in with it.

## Also

`deploy.yml` ran `npm install -g vercel@latest` — unpinned, installed with the
deploy token in scope. Pinned to `69.10.0`.

## Verified

- 149 verifiers pass local and UTC; tsc exit 0; lockfile in sync with
  `package.json`, so `npm ci` still works
- `tools/verify-request-limits.ts`: **37 checks**, which **exercise** the cap
  rather than reading it — oversized gets 413, malformed gets 400, a body that
  *understates* its `content-length` is still refused, and one exactly at the
  limit is accepted
- **15 of 15 mutations caught**, 3 negative controls correct
- One real hole found and closed: `z.array(z.string().max(80)).min(1)` passed a
  "has a ceiling" check because the **item** bound satisfied it. An unbounded
  list of short strings is still unbounded; the array's own bound is now read
  separately
- Smoke-tested against the running route with inputs that fail validation, so
  nothing was written: 413, 400, 422, and 422 from the new ceiling on an
  otherwise complete payload — which is what proves the body still parses
  intact

---

# One request, one email to Anthony

`/api/newsletter` takes no authentication and had no limit of any kind. When
Kit refused to start a welcome sequence, this ran:

```
sendMail({ to: 'anthony@ajmfit.com', ... })   // on every failing request
```

The failure it reports is almost always that **the Kit plan has lapsed**,
which disables sequences — the route's own comment says so, and calls it the
usual cause. That is a **global, persistent** condition, not a fact about one
signup.

So while Kit sits in that state, every POST to a public URL put another
identical message in his inbox, and **anyone could send as many as they
liked**. No password, no token, nothing.

> One email saying the plan has lapsed is worth reading. Five hundred are an
> attack on the person they are meant to help, and the surest way to teach him
> to ignore the next one.

## What changed

Every failure is now **recorded** in `ops_action_log` — that is new. Until
today nothing was written down at all, so **there is no way to tell how long
this has been failing**, or whether it ever has. The newsletter has sent one
issue since June, which is consistent with a lapsed plan but proves nothing.
From now on there will be a record.

The email goes out **at most once an hour**, and says how many signups it
covers rather than naming one.

Check-then-insert is not atomic, so a burst landing in the same instant could
still produce two or three. The race-free way needs a unique index, and the
table that has one (`notifications_sent`) is keyed to a `users` row — **which
the coach does not have**. Two emails an hour instead of thousands is the fix;
airtight needs a migration and is not worth one.

## Two mistakes of mine, both caught

**supabase-js returns its errors, it does not throw them.** My first version
wrapped the log reads in a `try/catch`, which would have caught nothing — a
failed read would have looked like a clean zero and silenced the alert
forever. That is the same class of bug as the audit two commits earlier. Every
result is now checked, and an unreadable history **sends** rather than going
quiet.

**The first guard was decorative.** It checked that strings like
`newsletter_kit_failed` and `alreadyAlerted` appeared somewhere in the route.
Five of ten mutations walked straight through it, because every one of those
strings appears in **two roles** — once in the insert that writes the row and
once in the query that counts it. Deleting the insert left the query, the word
was still there, and the check passed on nothing. It also failed a legitimate
change (an hour to two hours) because it matched the literal `3_600_000`.

Rewritten to read structure: `.insert(` bodies are parsed so a write can be
told from a read, the window is read as a **number** and judged for sanity, and
the early return has to be **inside** the `if (alreadyAlerted)` block rather
than merely existing somewhere in the file.

## Verified

- 150 verifiers pass local and UTC; tsc exit 0
- `tools/verify-alert-amplification.ts`: 19 checks; **15 of 15 mutations
  caught**, 4 negative controls correct
- An existing guard, `verify-service-role-exposure.ts`, **failed this change**
  — the newsletter now uses the service-role key on a public route. That is
  what it is for. The route is listed with its reason: it writes only its own
  `ops_action_log` rows
- Also checked: the Stripe webhook does verify its signature, and the two
  lookup endpoints make no external calls at all, so neither spends anything

---

# The Today screen, matched to the mockup

Anthony supplied two phone mockups and asked for the app to look like them.

Most of it already did. The design tokens, the blue primary button, the orange
accents and the four-tab bar were already exactly what the mockups show, and
**every element of the workout mockup — the progress bar, set tabs, weight and
rep steppers, the previous set, the inline PR, the rest ring, +30s and Up Next
— already exists** in `app/studio/programs/page.tsx`.

So this change is the Today screen only.

## Four of these reverse earlier decisions on purpose

Each had a comment in the code saying why it was the other way. The reasoning
is kept where it was, next to the new behaviour, rather than deleted:

| was | now | the old reason |
|---|---|---|
| calories + protein, one line | three rings | "not the Food dashboard again" |
| water on the Food screen | also on Today | it was the last block on a 1,650-line page |
| a PR as a sentence | a gold card | "a card invites study; this is read on the way past" |
| Kid Striker only a tab | also a card | one door per room |

The water one has a fact behind it worth repeating: **nobody has ever logged a
single ounce**, and the Food screen's own note blames that on where it sat.
Today puts it above the fold. Kid Striker is the same shape of problem — in
five months **not one client has started a conversation with him.**

## What did not come from the mockup

**The numbers.** The two mockups disagree with each other about the same lift
(245 × 4 on one, 245 × 8 on the other), and the real bench PR in the database
is 165. Nothing was seeded and nothing is rounded up. No PR in the last
fortnight means no gold card at all.

**A gym photo behind the hero.** There isn't one in `public/`, and inventing a
stock image is not a design decision an audit gets to make.

**"Workout Details" as a fourth destination.** This app has two addresses for
training — `?day=N` (the session) and `?view=preview` (the week). A third
button pointing at either would have been a door to a room already on offer,
so Details opens the rest of the lifts **in place** instead.

## Changes worth noting

- **Start Workout moved above the exercise list.** The old note said the
  primary action must be reachable without scrolling; moving the button up
  serves that better than keeping the list short did.
- **Fats is green.** It was `#64748B` — the last colour left from the 1.0
  palette, which is why it looked washed out beside the other two.
- The weekly count is **trained** days, not scheduled ones. "4 / 7" has to be
  something that happened.

## Two defects of mine, both caught

`verify-readable-mobile` failed the Kid Striker line: I set a **sentence** at
label size, which is the exact fault the 2.0 sweep fixed in 69 places.

And rebuilding the card as a grid **dropped the `kcal` unit**, leaving
"1,886 / 2,575" against nothing. `verify-today-and-overview` caught it.

## Verified

- 150 verifiers pass local and UTC; tsc exit 0
- `verify-today-and-overview` was **rewritten, not relaxed**. It used to assert
  Today showed *no* carbs or fats; it now asserts each of the three is drawn
  against its own target, that the shared `MacroRing` is used, that Today still
  cannot edit a meal or rebuild the weekly chart, and that **the water goal
  matches the Food screen's `WATER_GOAL_OZ`** — 72/100 on one screen and
  72/128 on the other would make a client trust neither
- **10 of 10 mutations caught**, 2 negative controls correct
- Rendered at 430px wide in a throwaway page and looked at, which found the
  `+ 8 oz` button sitting low in an over-tall box. Fixed, re-checked, page
  deleted

---

# Readiness and the weekly report

Steps 5 and 7 of the Intelligent Coaching Engine brief. The other eight steps
are largely already built — `progression.ts` (834 lines), `nutrition-goals.ts`
(831), `research.ts` (1,188, with PMIDs), `volume.ts`,
`nutrition-adjustment.ts`, `assistant-context.ts` — and the brief says not to
duplicate what exists. These two were the real gaps.

## What the record said before building

| | |
|---|---|
| `check_ins` rows, all time | **0** |
| `daily_logs` rows, all time | **1** |
| clients who trained in 14 days | 4 of 18 |
| clients who logged food in 14 days | **2** |
| weigh-ins, all time | **7** |

So the readiness check is **a bet**, and it is written down as one. A weekly
form with a richer set of questions has existed for months and has never been
completed once. The thing most likely to make this different is that it is
five taps, above the fold, on a screen clients already open. The honest way to
settle it is to count non-null columns in a month.

## Readiness

Stored on `daily_logs` — the row that already exists per client per day and
already holds water — not a new table, and not on `check_ins`, which is the
weekly coaching review. "Should I go heavy today" answered once a week is
useless.

Every column is nullable, because the brief asks for optional and quick, and
a `NOT NULL` would turn "I skipped it" into a number. A database check
constraint holds the scales to 1–5; it was proved to bite by trying to insert
50 and watching Postgres refuse with `23514`.

**All five scales run 1 (worst) to 5 (best) — including soreness and stress,
where the words run the other way.** A plain average of same-signed numbers is
something anyone can check by hand. The UI labels both ends.

**Pain is not a scale and is never averaged.** It is a flag, and it is checked
*before* the band, so four cheerful answers and a tick in the pain box cannot
produce "a fair day to add a little". The guard exercises this at every score
from 5 down to 1.

The score is never called a recovery measurement. The limitations sentence
names the inputs used and says it has not been validated against anything, and
it is shown with the score rather than behind a tooltip. `lib/readiness.ts`
imports nothing and touches no database, so it cannot change a program — the
brief forbids that without confirmation, and this enforces it structurally.

## The weekly report

Most of what it draws is refusals, and that is the design. A section is a
**finding** or **insufficient**, never a blend, and a refusal says what was
missing and what would change it, in the same type size as a finding.

> "1 weigh-in recorded. A trend needs 3 weigh-ins over at least 14 days. Fewer
> than that is mostly water."

That sentence is more useful to someone who has weighed in once than a trend
line through one dot.

**Nutrition reports logging, never intake.** The brief forbids treating an
incomplete log as confirmed calories, and the guard checks every output at 0,
2, 4 and 7 logged days for the words calorie, kcal, ate and eaten.

Thresholds are exported constants with the reason each is that number, and the
guard derives its cases from the constants — so raising a threshold is a
change the guard allows, while deleting a rule is not.

It sits at the top of **Overview** rather than behind a sixth tab. The one
thing this app has proved about tabs is that Kid Striker has one and has never
been opened.

## Known limitation

`workoutsScheduled` is passed as `null`, so the training section reads
"2 sessions" rather than "2 of 4". The target lives behind a program
assignment lookup the Progress screen does not do.

## Verified

- 151 verifiers pass local and UTC; tsc exit 0
- `tools/verify-readiness-and-report.ts`: **52 checks that call the real
  functions** with real numbers, not source greps
- **19 of 19 mutations caught**, 3 negative controls correct — including a
  sign-flip on one scale, pain losing to the band, and nutrition starting to
  report calories
- Rendered at phone width and looked at; no horizontal overflow
  (`scrollWidth === clientWidth`)
- **I set a sentence at label size again** — second time this session. The
  guard caught it both times
