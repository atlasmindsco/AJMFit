# Meal Plan Generator — what exists, what's missing, what I'd build

**Audit date:** 16 December 2026. Everything below was measured against the
live database and the current code, not assumed.

---

## The short version

**About two thirds of what you asked for already exists.** The macro engine is
good. The meal data is good. The allergy and diet filtering is real. A working
generator shipped yesterday — it just lives on *your* side of the app, not the
client's.

**The main job is not building a generator. It is giving clients the one that
exists, and fixing three gaps underneath it.**

And one number up front, because it changes the order of the work:

> **Seven of your sixteen clients have never had their calories worked out.**
> They are sitting on the blanks the database fills in: 2,000 calories,
> 150 / 250 / 70. A meal planner built on top of that produces a confident,
> photographed, personalised plan from a number nobody calculated.

Your spec says to flag questionable macro architecture before building on it.
**The architecture is sound — it was never run for those seven.**

---

## 1. What already exists

### The macro calculator — keep, do not touch

`lib/nutrition-goals.ts`. Mifflin-St Jeor for maintenance, then targets
anchored to a **rate of change** (percent of bodyweight per week) rather than a
percentage of maintenance — which is the right call, and the file explains why:
a flat 20% cut gives a big person a small deficit and a small person a
dangerous one.

Every target passes through clamps that cannot be configured away:

| Guard | What it does |
|---|---|
| Absolute floor | 1,200 / 1,500 kcal |
| BMR floor | never below resting metabolic rate |
| Max deficit | 25% |
| Max surplus | 15%, minimum 150 kcal |
| AMDR bands | flags macros outside accepted ranges |

It also reports **which** clamp bound, so the client can be told the truth. This
was rebuilt in September after an audit found the old version could prescribe
941 calories a day to a small, older, sedentary woman.

**This answers your Step 15 concern. There is no extreme-value risk in the
engine.** The risk is coverage, not maths.

### The meal data — keep and extend

`lib/meal-library.ts` — **56 meals**, each with:

- slot (breakfast / lunch / dinner / snack)
- calories, protein, carbs, fat
- prep time in minutes
- what it contains (red meat, poultry, pork, fish, shellfish, dairy, eggs, honey)
- which of nine allergens it carries

`lib/meal-portions.ts` — **every meal has its ingredients in grams**: "270g Greek
yoghurt, 110g mixed berries, 1 tbsp honey". A verifier adds them up against a
reference table and fails if a meal drifts more than 12% from its stated
numbers. That check is how the first draft of the portions file was corrected
rather than shipped.

### Diet and allergy filtering — already a hard constraint

`fitsPattern` derives suitability from ingredient tags rather than hand-listing
it per meal, which is the right way round — hand-listing means every new meal is
a chance to forget the anchovies in a Caesar dressing. Vegan, vegetarian,
pescatarian, halal and kosher are all implemented, kosher including the
meat-with-dairy rule.

`isSafe` excludes any meal carrying a declared allergen. `swapsFor` offers up to
three alternatives at similar calorie and protein cost. Dislikes are a **soft**
filter — hidden, not forbidden — which matches what you asked for in Step 6.

### Food preferences — the vocabulary is already fixed

Nine allergens (dairy, eggs, fish, shellfish, tree nuts, peanuts, wheat/gluten,
soy, sesame) and six eating patterns. Fixed vocabularies on purpose, because
they are matched against meal tags.

### Food logging — better than I expected

`lib/food-recognition.ts` is a real pipeline, not a guess:

1. **Photo** → GPT-4o identifies the dish and its components → **USDA FoodData
   Central lookup per component** → summed
2. **Typed** → GPT-4o-mini parses into components → USDA per component
3. **Barcode** → Open Food Facts

And it records **where the numbers came from** — `usda`, `mixed`, `gpt` or `off`
— with a badge shown to the client. A December migration explains what not
recording that cost: reconciling 214 logged rows, model-composed dishes were
**26.1% off** on average against their own macros, everything else 6.9%.

**This is your "reliable structured nutrition data". It already works and both
API keys are configured.**

### The generator itself — shipped yesterday, coach-side

`lib/meal-plan.ts` and `/luffy/meal-plan` already do:

- assemble a day from structured meals against the client's own targets
- rank **complete days**, so "give me another" means next best
- hold calories and protein inside a tenth, or say it could not
- refuse on placeholder targets and on unasked allergies
- attach swaps to every meal, with a shopping list and copy-as-text

76 checks, sixteen deliberate regressions caught.

### Meal photos

**44 of 56 meals have a photo**, uploaded to a `meal-images` bucket, replaceable
from `/luffy/meals` with no deploy.

### Where it would live

`/studio/nutrition` already has tabs: **Today · Meal ideas · Portions · Eating
out · AJM recommends**. "My plan" becomes a sixth tab. **No new navigation.**

---

## 2. What is genuinely missing

| Missing | Size |
|---|---|
| Client-facing planner screen | the bulk of the work |
| How many meals a day (3 / 3+1 / 3+2 / 4 / 5) | small |
| Foods they **like** (only dislikes exist today) | small |
| Saving a plan — there is no table for it | small |
| "Log this meal" / "Log today's plan" | medium |
| Changing a serving size and recalculating | **blocked, see risk 2** |
| Swapping one **ingredient** rather than a meal | **blocked, see risk 2** |
| "Your targets changed — update your plan?" | small |
| Learning from repeated swaps and favourites | medium |

---

## 3. The risks, in the order they matter

### Risk 1 — seven clients have no real targets

Measured: 7 of 16 carry all four database defaults exactly. The planner
currently refuses for them and says why. **Do not remove that refusal to make
the feature look finished.** Those seven need twenty minutes in the calculator
each.

### Risk 2 — ~~there is no ingredient nutrition table the app can read~~ FIXED 16 Dec

This is the one that blocks two of your requirements. The per-100g values for
89 foods exist — **inside `tools/verify-meal-portions.ts`**, a test file. The
app itself only knows "270g Greek yoghurt", not what 100g of Greek yoghurt
contains.

So today the app **cannot** recalculate a meal when you change 270g to 200g, and
cannot swap one ingredient for another.

**Safest fix, and it is small:** move that table to `lib/food-table.ts` and have
the verifier import it from there. Same data, same check still guarding it, now
readable at runtime. Nothing is invented.

### Risk 3 — there is no fibre, sodium or sugar. Anywhere.

Your Step 4 asks to preserve them "where available". They are not available —
not in the meal library, not in the reference table. The USDA pipeline could
supply them per ingredient, but nothing stores them today.

**Recommendation: show them as unknown rather than zero.** A sodium figure of 0
on a halloumi dish is a lie; a blank is the truth.

### Risk 4 — vegan coverage is thin

Measured meals available per diet:

| Diet | Breakfast | Lunch | Dinner | Snack | Total |
|---|---|---|---|---|---|
| No restriction | 12 | 12 | 18 | 14 | **56** |
| Halal | 12 | 12 | 17 | 14 | 55 |
| Kosher | 12 | 10 | 17 | 13 | 52 |
| Pescatarian | 11 | 8 | 12 | 11 | 42 |
| Vegetarian | 10 | 6 | 9 | 11 | 36 |
| **Vegan** | **4** | 5 | 7 | 5 | **21** |

And vegan with one common allergy on top: **vegan + no soy leaves 3 breakfasts.**

Four vegan breakfasts cannot support "five meals a day, generate another,
generate another" without repeating. The spec is right that vegan plans must be
built from tofu, tempeh, seitan, lentils, beans, chickpeas, edamame and plant
protein rather than by deleting meat — the library does that correctly, there is
just **not enough of it**. Needs roughly 8–10 more vegan meals, weighted to
breakfast.

### Risk 5 — twelve meals have no photo

44 of 56. A planner that shows a photo per row will show twelve blanks.
Fixable without a deploy from the screen that already exists.

### Risk 6 — the library tops out around 2,700 calories

Already measured. A client on 3,200 cannot be fed from it without portion
scaling, which needs risk 2 fixed first.

### Risk 7 — two sources of nutrition truth

Logging resolves food through USDA. The meal library carries hand-entered
macros checked against a reference table. Both are defensible; **they must not
disagree about the same meal.** When a planned meal is logged it should write
the meal's own ingredient rows, not re-estimate them — with its own provenance
value so a planned meal is distinguishable from a photographed one.

### A note on "High protein" as a diet type

You listed it alongside vegetarian and vegan. Protein is already a number from
the calculator, and the generator already weights it heaviest of the four
macros. Making it a diet type would let a client set a protein goal that
contradicts their own target. **Recommend leaving it out** — it is already how
the engine behaves.

---

## 4. Proposed shape

### Where the client goes

```
Nutrition  ▸  Today · Meal ideas · My plan · Portions · Eating out · AJM recommends
                                   └── new tab, permanent home
```

Plus a **"Build my meal plan"** button on the macro results screen, so the
first-time path runs calculate → results → build without hunting for it.
Returning later never requires recalculating.

### The one screen

```
YOUR DAILY TARGET          2,200 cal · 190p · 220c · 62f

[ Build my meal plan ]

── once built ───────────────────────────────────────────
TODAY'S PLAN                              [ Another ] [ Save ]

 [photo]  BREAKFAST   Overnight oats with whey and chia
          419 cal · 36p · 46c · 10f                  [ Swap ]

 [photo]  LUNCH       Chicken, rice and broccoli
          531 cal · 49p · 58c · 11f                  [ Swap ]

 [photo]  DINNER      Salmon, potatoes and greens
          ...                                        [ Swap ]

 [photo]  SNACK       Apple with peanut butter
          ...                                        [ Swap ]

DAILY TOTAL
 calories  ████████████████████▏  2,185 / 2,200
 protein   ███████████████████▉     188 / 190
 carbs     ████████████████████     218 / 220
 fat        ███████████████████▉      61 / 62

[ Log today's plan ]
```

Tapping a meal opens ingredients, amounts, its own macros, and prep notes.

### Preferences — four questions, not a questionnaire

1. **How you eat** — already stored, pre-filled, not asked again
2. **Allergies** — already stored, pre-filled, not asked again
3. **How many meals a day** — 3 / 3+1 / 3+2 / 4 / 5
4. **Foods you love, foods you'd rather not** — searchable against the library

Quick / meal-prep / budget: prep time exists, so **"quick meals" is free**.
Budget and meal-prep-friendly are not in the data and would have to be invented
— leave them out until the meals are tagged.

---

## 5. Suggested phases

| Phase | What | Why this order |
|---|---|---|
| **1** ✅ | Move the food table into `lib/`, add optional fibre/sodium/sugar as nullable | **Done 16 Dec.** 89 foods moved, all 356 numbers diffed identical, 35 checks added. Servings and ingredient swaps can now be computed |
| **2** ✅ | `meal_plans` table + save / load / regenerate | **Done 16 Dec.** Applied to production, row security on and verified live, 48 checks. Stores meal ids to act on and a snapshot to read |
| **3** ✅ | The client screen, as a Nutrition tab, with photos and progress bars | **Done 16 Dec.** Sixth tab on Nutrition, no new navigation. 37 checks. The screen itself has not been looked at — it needs a client login |
| **4** ✅ | Meal count, likes, swap-a-meal | **Done 16 Dec.** Five shapes, likes as a capped ranking bonus, swaps checked twice server-side. 64 checks |
| **5** ✅ | Log this meal / log today's plan, sharing one source of truth | **Done 16 Dec.** Writes the library's own numbers under a new `plan` provenance; the browser sends the date because the server is UTC. 71 checks |
| **6** ✅ | "Targets changed — update your plan?" | **Done 17 Dec.** The banner now acts, lists every macro that moved, and names the plan it replaces. Earlier plans are listed and reusable. 52 checks |
| **7** ◐ | Serving adjustment + ingredient swap | **Serving sizes done 17 Dec.** Six sizes, recosted server-side, flowing through to the saved plan and the food log. **Ingredient swap NOT built** — the food table has no allergen data, so it cannot be made safe. See below |
| **8** ✅ | Learning from swaps and favourites | **Done 17 Dec.** More / Not for me per meal, swaps weighted at a third, capped at 0.3 against an out-of-band penalty of 1. Never filters, never an allergy, always shown with an undo. 78 checks |

Alongside, not in order: **more vegan meals**, **twelve missing photos**, and
**seven clients' calories worked out**. Those three are content and coaching
work, not code, and phases 3 onward look much worse without them.

---

## 6. What I will not do

- Let a model be the source of truth for a calorie or a macro. Totals are
  summed from ingredient records, always.
- Show a number the data does not support — no zeroes standing in for unknowns,
  no precision the reference table cannot carry.
- Override an allergy or a hard dietary exclusion to hit a macro target.
- Call the feature finished because the screen renders.

---

## Ingredient swap: not built, and why — 17 December 2026

Phase 7 was scoped as **serving adjustment + ingredient swap**. Serving
adjustment shipped. **Ingredient swap did not, and should not until one piece of
data exists.**

### The problem

`lib/food-table.ts` holds 89 foods with calories, protein, carbs and fat per
100g. **It holds no allergen information at all.** Allergens are declared
per *meal*, by hand, in `lib/meal-library.ts`:

```
contains: ['dairy', 'honey'], allergens: ['dairy']
```

So the app knows "Greek yoghurt with berries and honey contains dairy." It does
**not** know that the *yoghurt* is the dairy. Swap an ingredient and the meal's
hand-written allergen list is no longer a description of what is in the bowl —
and that list is the only thing standing between a client and an allergen.

### Could it be inferred? Measured, and no

If a food appeared only in meals flagged with an allergen, it could be inferred
to carry it. Measured across all 56 meals and all 89 foods:

| Allergen | Foods in meals flagged with it | Also appear in meals flagged with **nothing** |
|---|---|---|
| dairy | 35 | **8** |
| wheat/gluten | 38 | **8** |
| fish | 21 | **6** |
| eggs | 16 | **5** |
| soy | 17 | **4** |
| peanuts | 7 | **3** |
| shellfish | 4 | **2** |
| sesame | 8 | **1** |
| tree nuts | 4 | 0 |

The middle column is inflated by co-occurrence — 35 foods appear in dairy meals
because they sit *beside* the dairy, not because they are dairy. And the right
column shows the inference is directly contradicted for eight of them. **The
data cannot say which food carries which allergen.**

### What it would take

Allergen tags on each of the 89 foods. That is a few hours of data entry, and it
is **safety-critical hand-curation**: a client with a sesame allergy relies on
it being right. I am not going to guess which of 89 foods contain sesame and
ship the guesses as an allergy filter — that is exactly the fabricated data the
brief forbids, and the failure mode is an allergic reaction.

### The narrower version is also unsafe

Restricting swaps to foods that appear in meals with *identical* allergen sets
sounds safe and is not, for the same reason: co-occurrence is not composition.
Swapping yoghurt for almond milk inside a dairy-flagged meal produces a meal
containing tree nuts with nothing anywhere recording that.

### What a client gets instead, today

- **Swap the whole meal** — shipped in phase 4, and safe because every
  alternative is drawn from the already-filtered library and re-checked against
  the client's allergies on the way in.
- **Change the size** — shipped in phase 7, and safe by construction: the same
  food in a different amount cannot introduce an allergen.

Between them these cover most of what ingredient swapping was for. What is
genuinely lost is "I like this meal but not the broccoli", and that stays
unavailable until the foods are tagged.

### Recommendation

Add an `allergens` field to each row of `FOOD_TABLE`, filled in by someone who
can read labels, then derive each meal's allergen list from its ingredients and
**assert the derived list matches the hand-written one**. Where they disagree,
one of them is wrong, and finding that out is worth the exercise on its own.
Until then, ingredient swap stays out.

---

## The refusal was talking to the wrong person — 17 December 2026

Anthony read this off the app and reported it:

> *It says client has never been asked what they cannot eat*

**Nothing was wrong with the logic.** The refusal fired correctly, for the right
reason, for **14 of 16 active clients** — none of whom has ever been asked what
they cannot eat. Refusing is the designed behaviour: an empty allergy list means
nobody asked, not that there is nothing to avoid, and the planner will not guess.

What was wrong is **who it was addressed to**. `blockersFor` had one wording,
written for the coach portal, and the client's own My plan screen rendered it
verbatim. So a client opening their plan was told:

> This client has never been asked what they cannot eat.
> Get the food preferences form answered first.

Spoken about in the third person, and instructed to go and get a form answered
as though they were the coach — with no indication that *they* are the one who
can answer it.

### Fixed

`blockersFor` now takes an audience, defaulting to `'coach'` so the coach
portal's wording — which was correct since it shipped — does not move. The client
route passes `'client'` at every callsite.

| | Coach portal | Client's own screen |
|---|---|---|
| Never asked | This client has never been asked what they cannot eat. | We have not asked what you cannot eat yet. |
| Placeholder targets | These are the app's placeholder numbers, not this client's… | Your calorie and protein numbers have not been set yet. |

Both still say an empty allergy list means **nobody asked**. The client is told
the form is on the **Meal ideas** tab — verified, it is inside `tab === 'meals'`
— because they can answer it themselves. For targets they cannot set alone, they
are pointed at their coach.

### Fourteen regressions, one passed — and it was the reported bug

Reverting the client route's audience argument **passed every check**. All of
them tested `blockersFor` in isolation, and the defect was never in the
function: it was that the route called it without saying who was asking. The
suite now reads both route files and asserts every callsite and every `buildDay`
carries an audience, that the client route never asks for coach wording, and
that the coach route passes none.

**Third file in this project where a check tested a function and not the wiring
that reaches it.** A correct function reached wrongly is still a bug on
somebody's screen.

### The thing this does not fix

The message is now addressed correctly. **It is still shown to 14 of 16
clients**, because the question has genuinely not been asked. Of those 14, seven
need only the allergy question answered; the other seven also have placeholder
calorie targets. **Nobody's allergies have been recorded by the coach either —
`food_prefs_recorded_by` is null on every active client.**

---

## Who is blocked, in one place — 18 December 2026

The per-client refusal has been right since it shipped and was **useless as a
worklist**. Finding out a client is blocked meant picking that client; finding
all fourteen meant fourteen clicks and remembering which. Now the coach's meal
plan screen opens with the whole picture.

**What it says against live data today:**

> 2 of 16 can have a plan built right now. **7 are one question away.**

| Group | Count |
|---|---|
| One question away (allergies only) | **7** |
| Needs numbers *and* the question | 7 |
| Needs numbers only | 0 |
| Ready | 2 |

Each blocked client is a name you can click to open them, with what to ask
underneath. The ones a single conversation fixes are sorted to the top, because
sorting by name would bury the only group clearable today. The client dropdown
is marked from the same data, so the two can never disagree.

### It cannot drift from what Build actually does

The worklist answers both questions with **the refusal's own predicates** —
`onPlaceholderTargets` and `allergiesNeverAsked` — rather than its own copies. A
second definition of "ready" that agreed today and diverged in March would be
worse than no list: he would clear it and still be refused. Checked both ways:
by construction (it holds no numbers of its own) and behaviourally (across all
four input combinations, "not ready" matches "would refuse").

It differs from the single refusal in one deliberate way: **it reports both
problems, not the first.** `blockersFor` names placeholder targets and stops,
which is right for one sentence on one client's screen and wrong for a worklist
— fix the targets of someone who has both and they are still blocked.

### The endpoint carries almost nothing

An id and two booleans per client. **No names, no emails, no allergens, no
targets, no notes.** The page already has names from the client list it loads
anyway and joins them locally. This repository was public with nine client names
and six real email addresses readable in it until 10 December; a new endpoint
carrying the least it can is the habit worth keeping, and here it costs nothing.

### Twenty-one regressions, two passed

**One was an authentication hole.** Changing `!user || role !== 'trainer'` to
`&&` passed the entire suite. That single character opens the endpoint to **any
signed-in client** — a logged-in non-trainer satisfies `!user === false`, so the
guard stops rejecting them and the service-key read runs. The check that missed
it was looking for the text `role !== 'trainer'`, which was still sitting right
there in the file.

**A string match cannot tell a working guard from a broken one.** The guard is
now a function, `mayReadAllClients`, called with all six cases: nobody signed
in, missing user, signed-in client, signed-in with no role, a near-miss role
spelling, and a real trainer. Re-broken six ways afterwards and all six caught.
*The other admin routes still use the inline form — the same substitution would
be just as silent in any of them.*

The second was the order-of-operations check, which failed on first run because
`indexOf('createAdminClient')` found the **import** at the top of the file
rather than the call in the handler. Scoped to the handler. That is the fifth
time in this work a check has been pointed at the wrong region of a file, and
the first time one caught itself rather than needing a regression to expose it.

### A pre-existing verifier caught me too

`text-brand-blue` on a dark surface fails AA contrast, and I used it twice in
the new panel. `verify-contrast.ts` flagged both lines by file and number.
Switched to `text-brand-blueink`. **110 verifiers green in both timezones.**

### Still not verified

The panel has not been seen on screen by anyone. Its numbers are confirmed
against production by direct query; the rendering is not.

---

## One guard for eighteen routes — 18 December 2026

Hardening the pattern the readiness regression exposed. Eighteen routes asked
"is this caller the trainer?" in **six different spellings**:

| Spelling | Routes |
|---|---|
| `!user \|\| role !== 'trainer'` | 12 |
| `role !== 'trainer'` *(no user check)* | exercises/videos, twice |
| `role === 'trainer' ? user : null` | nutrition-adjustment |
| `Boolean(user) && role === 'trainer'` | zoom/meeting |
| `return role === 'trainer'` *(no user check)* | nutrition/override |
| `const isTrainer = role === 'trainer'` | chat *(a capability flag, not a gate)* |

**All six were correct.** That is precisely why nothing had ever caught them —
and why one of them could be silently broken. Now all eighteen call
`isTrainer(user, role)` from `lib/api-auth.ts`, which has no framework imports
so a verifier can try every case without Next, Supabase or a request.

Two routes were **strengthened**: `exercises/videos` and `nutrition/override`
had no signed-in check at all, safe only because a missing user implies a
missing role. They now say so. Nothing else changed — every route keeps its
access, its status code and its response shape. The whole diff across 18 files
is guard lines and imports.

`chat` keeps its local flag name, now sourced from the shared reader, so if the
role claim ever moves the whole app moves with it.

### Twenty regressions, two passed — both my own check's fault

**The service-key ordering check approved a route that took the key before
guarding.** I had made it derive wrapper function names from the file rather
than guessing them — right idea — with a pattern that also matched
`export async function POST`. POST's own body calls the guard, so POST joined
the list of guard names, `indexOf('POST(')` found the handler's own signature at
position 22, and a route guarding at 231 after taking the key at 63 was reported
as correctly ordered. **Deriving the indirections is right; deriving them with a
pattern that also matches the thing being checked is how a check comes to
approve exactly what it was written to catch.**

**The 403 check counted files instead of gates.** It asserted at least thirteen
routes contained a 403, so turning one route's refusal into `{ ok: true }`
passed — there were more than thirteen others. A floor on a count cannot notice
*which* one went missing. It now finds every gate and checks each one refuses.

Both rewritten and re-broken five ways; all five caught.

### Two mistakes of my own during the sweep

A `git checkout` to undo a mutation **reverted a route to the old inline guard**,
because my hardening was not yet committed. Caught by the suite, repaired. And
one mutation's anchor matched twice, so nothing was applied and the "pass" meant
nothing — redone with a unique anchor.

### Four stale checks elsewhere

`verify-checkout-tracking`, `verify-cron-health` and `verify-meal-plan` (twice)
all grepped for `role !== 'trainer'` — **the exact mistake this work exists to
stop.** All four now assert the route calls the shared guard, with the behaviour
proved by calling it in `verify-api-auth.ts`.

**111 verifiers green in both timezones. Typecheck clean.**

### Not verified

No endpoint was called. The guard is proved by direct invocation across twelve
cases and by a sweep of the route files; it has not been exercised over HTTP
with a real non-trainer session.

## Vegan meals, and a safety bug found on the way

**19 December 2026.**

### A vegan client could not be fed above 135g of protein

Not a ranking problem. Picking the best meal in every slot, the most protein a
vegan day could contain was **158g**, and the builder reached **135g**, because
the calorie band stopped it taking all five bests at once. A vegan client with a
190g protein target was going to miss it at every serving size, on every swap,
forever. The screen would have shown an honest "off target" and no amount of
using the app would have fixed it.

Measured before:

| target | vegan day produced | |
|---|---|---|
| 1,800 cal / 130p | 1,704 cal 130p | in band |
| 2,200 cal / 190p | 1,983 cal **135p** | off |
| 2,600 cal / 200p | 2,026 cal **135p** | off |

### It was never the ingredients

The food table already held **seitan at 25g of protein per 141 calories**, firm
tofu at 17g per 144, tempeh at 20g, and pea protein at 80g. The gap was that
almost no vegan *meal* used them in quantity — the vegan dinners leaned on
lentils and beans, which are good food carrying about a third of the protein per
calorie.

Ten meals were added, designed around plant protein rather than built by taking
meat out of something. Every calorie and gram was **computed from
`lib/food-table.ts` by weight**; nothing was typed by hand, and
`verify-meal-portions.ts` independently agrees with all ten.

After:

| target | vegan day produced | |
|---|---|---|
| 2,200 cal / 190p | 2,097 cal **189p** | in band |
| 2,600 cal / 200p | 2,362 cal **205p** | in band |

The protein ceiling went **158g → 220g**. The vegan pool went 21 meals → 31.

One honest limit, pinned by a check so it stays visible: a 3,200 calorie day
still needs five meals rather than three-plus-two. At five meals a vegan day
reaches 2,888 cal / 207p and lands in band. **That is not a vegan problem** —
the same target misses on a normal diet too (2,395 cal at three-plus-two), and
the planner already says `limitedBy: 'shape'` rather than pretending.

### The bug that mattered more

The new checks derive each meal's allergens **from its portion list** rather than
reading the declared list. That found **four wrong declarations that had nothing
to do with vegan meals** and had survived every previous pass:

| meal | contains | declared | missing |
|---|---|---|---|
| `d4` Turkey meatballs | 15g parmesan | eggs, wheat gluten | **dairy** |
| `d8` Chicken fajitas | 20g soured cream | wheat gluten | **dairy** |
| `v1` Chia pudding | 190ml soy milk | *nothing at all* | **soy** |
| `v2` PB & banana smoothie | 190ml soy milk | peanuts | **soy** |

A client who said "no dairy" could have been served parmesan. `v1` declared no
allergens whatsoever while containing soy milk — and the comment above it in the
library claimed that several of those meals "deliberately carry no allergens at
all, so that a vegan client with allergies still has something to eat." That
sentence was false of the two meals it was describing, and the client it claimed
to protect was being served both of them.

All four are corrected. The derivation check now runs over the **whole library**,
not just the new rows, because a rule that only watches today's additions stops
working tomorrow.

Correcting them had a consequence worth recording: vegan-and-soy-free breakfast
dropped from an apparent 4 to **2**, which is what it had always really been —
the earlier count was built on the bug. Two more breakfasts were added carrying
**no allergen at all**, so that the client the old comment described now actually
has somewhere to eat.

### Seitan is gluten

Seitan is wheat protein. A vegan avoiding gluten who is served a seitan steak has
been failed in the worst way this part of the app can fail anyone. Every seitan
meal is flagged `wheat_gluten`, there is a check that says so, and it is
guarded against passing vacuously if seitan ever leaves the library.

### Checks

`tools/verify-vegan-coverage.ts`, 28 checks. Broken on purpose 14 ways — v1
losing its soy again, a seitan meal dropping gluten, a vegan meal quietly gaining
chicken, a meal claiming protein its portions do not have, the new meals being
reverted away, a vegan meal given honey. All 14 caught.

One pin in `verify-meal-feedback.ts` had to become a floor: it asserted there
were *exactly* four vegan breakfasts, which was the size of its fixture rather
than a fact about the library, and it broke the moment the library improved.

### Still not verified

Nobody has eaten any of this. **No vegan client exists** — of 16 active clients,
14 have never been asked about food at all, one says "none" and one is
vegetarian. The vegetarian pool grew from 36 meals to 44 as a side effect, which
is the part with a real person attached to it. Every number here is from the
planner's own arithmetic, not from a plan anyone has followed.

## Checking the rest of the library the same way

**19 December 2026.** The allergen bug was found by *deriving* a field instead of
reading it. That method was then pointed at the whole library — the other
hand-typed fields, and the food table everything rests on.

### Four more wrong rows

**Three allergens were hidden inside a composite food.** `FOOD_TABLE` holds
granola, light mayonnaise and Caesar dressing as single rows, so deriving
allergens from ingredient *keys* — which is all the first check did — cannot see
the nuts in granola or the egg in mayonnaise.

| meal | contains | declared | missing |
|---|---|---|---|
| `b1` Greek yoghurt with berries | granola | dairy | **tree nuts** |
| `l2` Tuna salad with crackers | light mayonnaise | fish, wheat gluten | **eggs** |
| `d11` Shop-cooked chicken | light mayonnaise | wheat gluten | **eggs** |

These were not judgement calls about whether granola has nuts. **The library
already disagreed with itself**: `s11` declared tree nuts for the *same* granola
row, and `l9` declared eggs for the *same* mayonnaise row. One of each pair was
wrong, and the other said which.

**One food row contradicted itself.** Protein and carbs are 4 cal/g and fat is
9, so a row's own macros should reach its own calorie figure. Eleven of 89 rows
missed by more than 12% — but **ten of those are vegetables and fruit, and that
is the method's limit, not a bug**: the table deliberately carries no fibre
column, and standard tables count fibre inside carbs while it yields almost no
calories. Spinach reads 29% over for that reason and is correct.

`seitan` was the real outlier, at **23% over and not a fibrous food**. The
low-fibre controls confirm the method: chicken, cod, egg, whey and pea protein
all reconcile within 6%.

Published seitan values vary widely by brand (roughly 107–148 cal, 18–30g
protein, 5–14g carbs) and USDA FoodData Central carries only branded labels, so
no figure is authoritative. But the stated 141 cal and 25g protein sit mid-range
and match a commonly cited pair, while **14g carbs sits at the very top of the
range when most sources cluster near 6**. At 6g the row reconciles to 142 against
its stated 141 — the arithmetic and the modal published figures point the same
way, so the carbs figure was the outlier. Corrected to 6, with that reasoning
recorded next to the row.

**Calories and protein did not move**, so none of the vegan protein results
above changes. Carbs dropped on four meals — `v5` (84→73), `v14` (40→35), `v16`
(81→70), `v18` (78→64). `v5` predates this work.

### What came back clean

- **No missing ingredient tags.** Nothing animal is served to a vegetarian or
  vegan through an untagged meal — the gating is sound.
- No duplicate ids, no two meals with identical ingredients, every meal has a
  portion list, every ingredient exists in the food table.
- Slot sizes are sane: no snack over 400 cal, no main meal under 250.
- Every meal contains what its name promises.

### Over-declaring is deliberately allowed

`l5` names the eggs and fish in its Caesar dressing, `d4` the egg binder in its
meatballs, `s6` the whey in a protein bar — none of which appear as ingredient
keys. The checks accept this and only fail on a *missing* allergen. **Claiming
one a meal might contain costs somebody an option; missing one can hurt them.**

### Checks

`tools/verify-meal-library-integrity.ts`, 16 checks, broken on purpose 14 ways —
each of the four real bugs re-introduced, a chicken meal untagged, a vegan meal
given a chicken breast, a food pointed at a key that does not exist, two meals
made identical, and **seitan quietly added to the fibre exemption list**, which
would have re-hidden the whole finding. All 14 caught.

114 verifiers pass in local time and in UTC; `tsc` exit 0.

Sources consulted for seitan: [nutritionadvance.com](https://www.nutritionadvance.com/seitan-nutrition/),
[recipal.com](https://recipal.com/ingredients/8333-nutrition-facts-calories-protein-carbs-fat-seitan),
[fatsecret](https://fatsecret.com.au/calories-nutrition/generic/seitan),
[eatthismuch](https://www.eatthismuch.com/calories/seitan-1514741).

## The targets the whole planner sits on

**19 December 2026.** Step 15 of the brief asks that questionable macro
architecture be flagged *before* building the planner on top of it. That had
never actually been done. The same derivation method was pointed at it.

### The coach and the client could see different numbers

A client's targets live in two column sets: the calculated `daily_cal_target`,
`protein_target`, `carb_target`, `fat_target`, and `custom_*` overrides a coach
can set. An override wins when present. That rule was written out **by hand at
four call sites**, because `fetchTargets` in `lib/nutrition.ts` uses the browser
Supabase client and a server route cannot call it.

One of the four was wrong. **`app/api/meal-plan/route.ts` — the client's own
meal planner — read `daily_cal_target` and never looked at the override at
all.** The coach's planner honoured it.

Reproduced against production, inside a transaction that was rolled back:

```
  before override
    coach planner saw   2000 cal 150p 250c 70f
    client planner saw  2000 cal 150p 250c 70f

  after a coach sets an override
    coach planner saw   2400 cal 180p 250c 70f
    client planner SAW  2000 cal 150p 250c 70f   <-- 400 cal and 30g apart
```

And worse than different numbers: that client is on placeholder targets, so an
override would have let **the coach build a plan while the client's own screen
went on refusing**, for the same person on the same day.

Nobody had hit it. **No client in production has ever had an override set** — 0
of 18 — so it would have appeared the first time Anthony used a feature that
already ships at `/api/nutrition/override`.

Fixed by extracting `lib/macro-targets.ts`: one `resolveTargets(row)`, **no
framework imports**, so a server route, the browser client and a verifier can all
call it. All four call sites now go through it. Same shape as the
`lib/api-auth.ts` fix for the trainer guard.

### The factory placeholder does not add up, and must not be fixed

2,000 calories with 150p/250c/70f comes to **2,230** by 4/4/9 — 12% out. Eight
live clients sit on it.

**It is deliberately left wrong.** It is not a macro split anyone computed; it is
what every new account starts on, and `onPlaceholderTargets` matches those four
numbers *exactly* so the planner can recognise an unset client and refuse.
Correcting its arithmetic would stop those eight being recognised as unset and
would start building plans on figures nobody chose. There is now a check pinning
all four numbers and asserting the placeholder **fails** reconciliation, so the
next person to notice the discrepancy finds out why before changing it.

### What came back clean

- **The other ten clients' targets all reconcile within 5%.** The calculator
  itself is sound.
- Nothing implausible: no target under 1,200 calories, none over 4,500, no
  protein above half of calories, none below 60g.
- No null targets on any active client.

### Checks

`tools/verify-macro-targets.ts`, 30 checks. The ones that matter read the route
files, because testing `resolveTargets` in isolation would have passed against
the broken client route — exactly how the audience bug survived on 17 December.

Broken on purpose 14 ways: the client route reverted to ignoring the override,
the route calling the function but no longer selecting the columns, each other
call site hand-rolling the chain again, the override losing to the calculated
value, one override wiping the other three, an empty row producing NaN, the
placeholder "fixed" so its macros add up, the tolerance widened until nothing
fails, and the shared module growing a framework import. **All 14 caught.**

115 verifiers pass in local time and in UTC; `tsc` exit 0.

### Still not verified

The override path has never been exercised by a human, and now cannot be tested
further from here: it needs a coach to set one in the app and a client to open
their planner. The live reproduction above used a rolled-back transaction, not
the app's own screens.

## The prices, and a claim the data contradicts

**19 December 2026.** Same method, pointed at what the customer is told.

### "Most Popular" sat on the tier nobody buys

The public pricing page carried a **Most Popular** ribbon on The Accelerator.

```
  blueprint      18 subscriptions   18 active
  accelerator     1 subscription     0 active
  momentum        0
  full-experience 0
```

**The Blueprint has every single active subscription. The Accelerator has
none.** The brief is explicit: *do not label a membership as most popular unless
actual customer data supports that claim.*

The sharper part: it had **already been removed** from
`components/sections/Pricing.tsx` in an earlier pass, with a careful comment
explaining why — and **two more copies were left live**, on `/work-with-me` and
in the intake form. The same duplicated-claim shape as the target-override bug.
Removing a claim from the file you happen to be looking at does not remove the
claim.

Both are gone. The cards keep their visual emphasis, which is a design decision
rather than a factual one. The data would support a badge on The Blueprint, but
which tier to push is a marketing decision and not mine to make.

**This one was found by opening the page in a browser, not by reading code** —
the first time any screen in this project has actually been rendered and looked
at. The checks that existed could not have caught it.

### What the prices actually are, and they are right

Verified on the live page against the catalog and against the Stripe setup
script: **$19.97 / $154 / $249 / $697**, all matching. The brief's own figures
reconcile exactly — The Accelerator paid weekly averages **$273.00** a month and
The Full Experience **$758.33**, and weekly is dearer over a year on both, which
the page states rather than implies.

### The coach's pricing brief analyses prices that no longer exist

`/luffy/brief` is a benchmark report **prepared April 2026**, and it is honestly
dated. But its headline verdict is *"Your pricing is correct"* about
**$297 / $497 / $697** — and two of those have since changed. Its central
recommendation was *add a self-guided entry tier*; **that is what The Blueprint
became**, so the advice was taken and the report never updated.

Left exactly as prepared, deliberately. Swapping today's numbers into it would
produce a document claiming "$19.97 sits in the Standard 1:1 range" next to
competitors at $199 and $347 — which is not what the analysis found and is not
true. Instead there is now a banner above the report stating which prices
changed, **reading from the catalog so it cannot itself go stale**, and saying
plainly that nothing below has been recalculated.

### A stale comment about money

`lib/stripe/catalog.ts` claimed the weekly price *"must equal monthly / 4,
because the pricing page derives the weekly figure that way rather than reading
one."* Both halves were wrong: 249/4 is 62.25 and the price is 63, and
`Pricing.tsx` had already been changed to **read** the value for exactly this
reason. The next person to trust that comment would have "fixed" 63 to 62.25 and
put the site out of step with Stripe. Corrected.

### Checks

`tools/verify-marketing-claims.ts`, 25 checks, sweeping **every**
customer-facing file rather than the three that were wrong.

Broken on purpose 14 ways. **Three got through on the first run** and were real
weaknesses: a regex matching only a bare identifier sailed past
`Math.ceil(TIER_PRICES[id].monthly / 4)`; a check for the string `TIER_PRICES`
passed when the banner declared its own local one; and a check for `/297/`
anywhere passed when the pricing matrix was rewritten, because 297 still
appeared in the prose below. All three tightened, then **14 of 14 caught**.

116 verifiers pass in local time and in UTC; `tsc` exit 0.

## What the public pages promise

**20 December 2026.** Walked every public page in a browser, as §1 of the brief
asks, and checked each claim against the data behind it.

### A welcome call promised to everybody, delivered to two plans in four

The homepage closed with: *"Pick your path. Every program comes with a free
welcome call to build your custom plan from day one."*

`lib/scheduling-tiers.ts` gives **The Blueprint and The Momentum
`onboardingSlug: null`** — no call is booked for either, ever. And **every
active subscription in production is on The Blueprint.** So the promise was
false for 100% of actual customers, who bought expecting a call that was never
going to appear.

It was in three places, the same duplicated-claim shape as the "Most Popular"
badge:

| where | said | now |
|---|---|---|
| `components/sections/FinalCTA.tsx` | "Every program comes with a free welcome call" | names the two coached plans |
| `components/forms/IntakeForm.tsx` | "We'll be in touch within 24 hours to book your welcome call" — shown to everyone who applied, and the form offers Blueprint and Momentum | reads `TIER_SCHEDULING` and branches |
| `app/(site)/work-with-me/page.tsx` | FAQ "What does the welcome call cover?", implying all plans | "Which plans include a welcome call, and what does it cover?" |

The plans are **named** rather than softened to "some plans", because a buyer
needs to know which. If the intention is that Blueprint buyers get a call too,
that is a change to what the coach's time is committed to and belongs to
Anthony, not to a copy fix.

### Also fixed

- `components/forms/IntakeForm.tsx` hard-coded **$19.97 and $697** while reading
  the other two plans from the catalog — the same half-converted state that let
  the client meal planner miss the coach override. Both now read the catalog.
- `lib/scheduling-tiers.ts` described Accelerator as **$397**. It is $249.

### Verified true

- **The 7-day free trial is real.** `trial_period_days` is set in both
  `app/api/stripe/checkout/route.ts` and `checkout-blueprint/route.ts`.
- All four prices on the live page match the catalog and Stripe.
- The pages render correctly at a 375px phone viewport. An unstyled render
  during testing was a stale `.next` cache, not a bug — worth recording because
  it looked alarming and was not.

### Two things only Anthony can answer

Neither is being changed. Both need knowledge that is not in the repository.

1. **The testimonial on the homepage is attributed to "Rashad, AJMFit Client".**
   No client by that name exists in the database — 18 users, all named, and the
   probe was checked against a known-good match so it is not vacuous. That is
   **not evidence the testimonial is fabricated**: Anthony trained people in
   person long before the app existed, and they would have no row. But it cannot
   be verified from here, and the brief forbids invented testimonials, so it
   needs confirming that a real person said it.

2. **`/about` states "Most people train at about 60% of their actual capacity."**
   Nothing in `lib/research.ts` supports it. The library has proximity-to-failure
   and reps-in-reserve research (RES-001, RES-007), which is a different claim.
   A precise-sounding statistic on a public page needs a source or softer
   wording.

### Checks

`tools/verify-marketing-claims.ts` grew to 36 checks, now reading
`TIER_SCHEDULING` so a promise about calls cannot drift from what is booked.

Broken on purpose 10 ways. The first run exposed a real gap: the hard-coded
price check required a dollar sign, so `monthlyPrice: 19.97` sailed past it —
tightened to catch a bare number assigned to a price field. **9 of 10 caught**;
the tenth (giving Blueprint a call slug) makes the product more generous rather
than the claim false, and belongs to a scheduling check rather than this one.
The vacuity guard was proved separately by giving *every* plan a call, which
fires two checks.

116 verifiers pass in local time and in UTC; `tsc` exit 0.

### Rashad: confirmed

Anthony confirmed on 20 December 2026 that Rashad is a real client who said
that. The missing database row is exactly what a client trained before the app
existed looks like, so the quote stays.

The confirmation is now recorded in `components/sections/Testimonial.tsx` itself,
with the reasoning, so the next audit finds the answer instead of re-opening the
question and a future reader does not delete a real client's words on suspicion.

A rule came out of it. Nothing automated can tell a real client from a
plausible-sounding name, so the check is **provenance, not verification**: a
quote attributed to a client must carry a note saying who confirmed it and
when. That costs one comment and is the only thing standing between the site
and an invented testimonial, which the brief forbids outright.

Narrowing it took two tries, both worth recording:

- the first version matched every `<blockquote>` and flagged the **Luke 12:48
  scripture** on `/about` and in `Scripture.tsx`, which needs confirming from
  nobody;
- the second matched `client` case-insensitively and flagged them again,
  because every one of those files opens with the Next directive `'use client'`.

It now matches the capitalised attribution a reader actually sees. Broken five
ways including **an invented testimonial pasted into another page**, which is
the case the rule exists for: 5 of 5 caught, and the scripture verified to still
pass untouched.

### The 60% claim: there is a source, and it says a different number

Anthony confirmed on 20 December 2026 that the "60% of capacity" line on
`/about` has a source. The literature was then searched and the source found.
It does not say 60%.

| | what it found |
|---|---|
| **Steele et al. 2022** (Sports Med, PMID 35790622) | 18 studies, 368 participants: people self-select an average of **53% of 1RM**, 95% CI 49–58% |
| **Glass & Stanton 2004** (JSCR, PMID 15142014) | novices picked **42–57%**, described as *all below 60% 1RM* |

**60–70% of 1RM is the ACSM recommendation** — the benchmark those loads fall
short of. The page has taken the number from the *target* side of the
comparison and reported it as the *behaviour*.

Note which way the error runs: **the real gap is bigger than the page claims.**
People pick about half of what they can lift, not 60%. The honest number is the
stronger number — and the heading would be nearer "The Other Half" than "The
40% Gap".

**Not changed here.** "The 40% Gap" is a named phrase that may be used in
branding elsewhere, so rewording it is a marketing decision rather than a copy
fix. The contradiction is recorded in the `ALIGNMENT` table as `contradicted`,
which is what that table is for.

Two cautions attached to both findings, if the line is ever reworked:

- The authors of the 2022 review are explicit that a 53% load taken **near
  failure** can still drive hypertrophy. This must never be presented as proof
  a client is wasting their training — proximity to failure (RES-007) is what
  governs the outcome.
- Load as a percentage of 1RM is **not** "capacity" in the everyday sense. Any
  wording should describe what people *lift*, not what they are worth.

Both papers were fetched through the NCBI E-utilities API and the citations
taken from the returned metadata, following the method documented at the top of
`lib/research.ts` — not recalled. The pooled sample is **368**, not the 359 that
secondary coverage reports; checking the primary source was what caught that.

### The 40% Gap is now The Other Half

Anthony approved the rewording on 20 December 2026.

| | before | after |
|---|---|---|
| heading | The **40%** Gap | The Other **Half** |
| body | "Most people train at about 60% of their actual capacity" | "Most people lift about half of what they're capable of" |

Swept first for other copies of the claim — the lesson from "Most Popular" and
the welcome call. **This one was only in one place.**

**"About half" rather than "53%" on purpose.** The credible interval runs
49–58%, so a two-digit figure on a marketing page would be false precision,
which the brief names directly. A check now rejects any two-digit percentage in
that sentence.

The `ALIGNMENT` entry moved from `contradicted` to `supported`, keeping the
history of what it used to say and why it changed.

**Six new checks, which read `lib/research.ts` rather than restating it** — so
the copy and the evidence cannot drift apart. They assert the alignment entry
exists and is `supported`, that both findings still exist, that RES-019 still
carries the 53% figure the copy rests on, that the old 60% and 40% figures stay
gone, that no two-digit percentage appears, that the supported wording is
present, and **that the near-failure caution survives in the file**.

That last one matters most. This claim is one careless edit away from telling
clients their training is worthless, which the authors of RES-019 explicitly
contradict: a 53% load taken near failure still builds muscle. The caution is
now load-bearing rather than a comment someone can tidy away.

Broken nine ways. **8 of 9 caught first time**, and the miss was a real hole:
the heading check looked for `40%` followed by whitespace, but the markup reads
`40%</span> Gap`, so the old heading could have come back unnoticed. Widened to
allow tags between, then both the markup and plain-text forms were caught.

## The newsletter promised weekly and has sent one issue

**20 December 2026.** Checked the live Kit archive at ajmfit.com/blog.

**One issue. Dated 21 June 2026.** That is a single send in about 26 weeks. A
weekly newsletter would have run roughly 26 in that time.

Three places claimed weekly:

| where | said |
|---|---|
| `/blog` "what you get" | "**Weekly** training insights & programming tips" |
| signup banner | "**Weekly** training, nutrition, and mindset…" |
| signup form | "Get insight like this in your inbox **every week**, free." |

The last two appear on `/blog` **and under every post**.

This one is worse than ordinary marketing drift because **it sits on a form
asking for an email address.** People handed over an address for a cadence that
has never once been met.

### Fixed by making the cadence a declared fact

`NEWSLETTER_CADENCE` in `lib/newsletter-cadence.ts` is now the single place
that decides whether a frequency may be claimed. It is `null`, so the copy
states none. Set it to `'weekly'` **when the sending is weekly** — not in order
to say so — and the copy follows automatically.

**It expires.** A cadence is a claim about ongoing behaviour, so it goes stale
in a way a price does not: true in March, false by June, with nobody editing a
line. No verifier can call Kit — CI has no API key — so the substitute is the
testimonial rule again: record when it was last checked, and let the claim die.
A stated cadence needs `CADENCE_VERIFIED` within 90 days or the build fails.

### Two things found on the way

**A security one.** The obvious home for the constant was `lib/blog.ts` — but
that module is server-only, it carries `KIT_API_KEY`, and its own header
forbids importing it into a client component. `NewsletterSignup` is exactly
that. Putting the cadence there would have risked pulling the key into a
browser bundle. Hence a separate, secret-free module, and a check that the
signup form never imports the server module.

**A rendering one, and this is the lesson.** Dropping "Weekly" also dropped the
capital letter it was carrying. The live page read "**t**raining insights &
programming tips". **Every check passed** — none of them reads capitals — and
it was caught only by loading the page. Fixed at the source with a helper that
cases the sentence, and there are now checks that assert the rendered capital
in both states of the constant.

### Checks

Broken 8 ways for the cadence (7 caught; the eighth was the designed escape
hatch, which is what prompted the expiry rule), then 5 ways for the expiry gate
— all 5 behaved correctly, including accepting the one legitimate path — and
once more for the capital.

### Checked and left alone

"Supplement recommendations backed by science" **is** defensible: RES-016
endorses creatine monohydrate and caffeine and rejects micronutrient complexes.
Verified rather than assumed.

## The last three public pages

**20 December 2026.** `/apply`, `/find-my-plan` and `/blueprint/welcome`.

### Two of them were already right

`/apply` is a thin wrapper around the intake form already fixed earlier.

**`/find-my-plan` is the best-built page on the site.** Every label and price
comes from the catalog, it hard-codes nothing, and it decides nothing — the
rules live in `lib/assessment.ts` with their own verifier. Checked and left
alone.

One thing there looked like a bug and is not. The reason shown to a customer is
chosen by what they **wanted**, while the plan recommended is the cheaper of
wanted and affordable. So someone who asks for weekly calls on a £25 budget
reads "You wanted a coach who looks at your lifts and talks to you weekly" on a
page recommending The Blueprint. The budget note directly above handles it
honestly — it names the plan they described, the real gap against what they said
they'd spend, and says what they're getting instead. **Verified before
reporting, rather than filed as a finding.**

### A coverage gap, not a bug

The sweep walks `app/(site)` and `components/*`. The words `/find-my-plan`
actually shows a customer live in **`lib/assessment.ts`**, which nothing was
checking.

Two of those sentences promise calls. Both are **true today**: `video` maps to
The Accelerator and `live` to The Full Experience, exactly the two plans that
book calls. But nothing held that mapping in place. Point `video` at Momentum
and the quiz promises a weekly call on a plan that books none — the same bug as
the homepage, in a file no sweep opens.

Nine checks now assert the mapping rather than the words, including that the
plan behind *"talks to you weekly"* has a **recurring** slot and not merely an
onboarding call. Broken seven ways, **7 of 7 caught first time**.

The anti-vacuous guard earned its place again: it failed on the first run
because the question field is `id`, not `key`. It was reporting that my own
assumption was wrong, which is the entire point of writing it.

### One factual correction

`blueprint/welcome/page.tsx` recorded that of the first thirteen Blueprint
buyers, one never opened the account **"and is still paying for it"**. Every
subscription carries a 100%-off-forever coupon, so nobody is paying anything.
The phrase overstated the harm in money terms while understating it in every
other way: somebody bought, never got in, and has had nothing from the product
since. Corrected rather than deleted — the UX failure it records is real and is
why that page sets the password in place.

Not re-checked against Stripe: the live key is still in `.env.local` beside the
test one, and confirming a code comment is not worth a live API call.

## The app screens

**20 December 2026.** Twelve member screens under `/studio`, thirteen coach
screens under `/luffy`.

### The limitation, stated plainly

**I have never seen an authenticated screen.** `/studio` and `/luffy` both
require a sign-in, and signing in as Anthony was declined. Everything below
comes from reading code and querying production, not from looking at a rendered
page. Nothing here should be read as "I checked how this looks."

That matters more than usual, because the last round proved the point: a
lowercase letter on the blog passed every check and was only caught by opening
the page.

### The community is a fully-built empty room

Measured against production:

| table | rows |
|---|---|
| `posts` | **0** |
| `post_comments` | **0** |
| `community_events` | **0** |

The page itself is real — posts, comments, categories, events, a leaderboard —
and all three empty states are handled properly ("No posts yet", "No events
scheduled"). It will not look broken. It will look abandoned, which for a
product selling accountability is its own kind of bad.

**The leaderboard, though, works.** Reproducing its exact query: of 18 users,
**4 logged a workout this month**, with counts of 16, 7, 5 and 3. The wider
picture is healthier than expected — **162 workouts from 10 distinct people,
the most recent logged today.** People are using this app to train.

### A privacy narrowing

The leaderboard route read **every row of `users`** — all eighteen names —
through the admin client, which **bypasses row-level security**, then discarded
all but eight.

The response was correct. The exposure was not: anything that saw that function
mid-flight — a log line, an error reporter, a later edit returning more of that
map — saw the whole client roster. For a repo that has already leaked nine
client names into public git history, that is not a theoretical concern.

Now it ranks on ids first and fetches **only the names it will actually
return**. Same output, blast radius matched to it. `verify-community-privacy.ts`
holds that property in twelve checks; broken six ways, **6 of 6 caught**.

### For Anthony, not automatable

**Were clients ever told they appear on a leaderboard?** It shows other members
their real name and how often they trained. Nothing in `TIER_EXPERIENCE`
mentions a community or a leaderboard, there is no opt-out, and four of
eighteen are on it right now. A leaderboard is a legitimate product choice —
an undisclosed one is a different question, and consent is not something a
verifier can read.

**The community needs a first post**, or it should be hidden until it has one.
An empty feed is worse than no feed.

## Security posture of the app screens

**20 December 2026.** Measured against production, not read off comments.

### Client media is properly private

| bucket | public? | objects | holds |
|---|---|---|---|
| `progress-photos` | **private** | 0 | photos of clients' bodies |
| `profile-photos` | **private** | 2 | avatars |
| `exercise-videos` | public | 20 | demonstration clips |
| `meal-images` | public | 44 | stock meal photos |

Both buckets holding client images are private, with four storage policies
each, and display goes through short-lived signed URLs against the **anon**
client — so the per-user folder policies actually apply. The two public buckets
hold no client data.

**There are no client video uploads anywhere in the product.** The brief asks
that form-check video be private and secure; the feature does not exist, and —
correctly — `TIER_EXPERIENCE` does not promise it. `Pricing.tsx` used to sell
"Form feedback via video review", which was caught and fixed in an earlier pass.
Recording this as *verified absent* rather than inventing a finding.

### RLS is on everywhere

- `storage.objects`: **RLS enabled**
- **39 tables in `public`, RLS disabled on 0**
- 36 have policies; the 3 without (`cron_runs`, `notifications_sent`,
  `nutrition_adjustments`) are backend-only and so are locked to the service
  role, which is correct rather than an oversight.

That is a clean result and worth stating plainly.

### One real gap: call booking is enforced only in the UI

`/studio/schedule` hides the booking widget from plans with no calls. That is
the **only** thing in the way. The slugs resolve to plain public Calendly URLs,
so a Blueprint client with the link — or anyone who guesses it — can book, and
the webhook files the session against them like any other booking.

**Not fixed, on purpose.** Rejecting the booking automatically is what the brief
rules out in terms: every member deserves a good experience, and the cheaper
plan is not to be made worse to drive upgrades. The real control is Calendly's
own invitee screening, an external service that is Anthony's to configure. And
flagging an off-plan booking for him to see needs a column on
`scheduled_sessions` — a production schema change that needs his say-so.

The gap is now recorded in the webhook itself so nobody later mistakes the
schedule page for enforcement.

### Still never seen

No authenticated screen has been viewed. All of the above is code and database.

## A typo is sitting in production as a personal record

Audited 23 December 2026, by querying production directly rather than reading
code.

`exercise_prs` holds a **Barbell Bench Press at 1006 lb × 6**. It is the
heaviest record in the whole app — above a 400 lb leg press, and above the raw
world record. Somebody typed an extra digit into 100 or 106.

Three things follow from that, all bad:

- That client can never beat their own bench again. The PR feature is dead for
  them on that lift.
- The gold styling reserved for records is celebrating a typo.
- Anything reading PRs — progression suggestions, the share card — is reading a
  number that is not real.

This had happened before. `MAX_CREDIBLE_REPS = 50` was added after a
"125 lb × 125 reps" bench press got in the same way, and its comment names that
row. Nobody added the equivalent for weight, so the same class of mistake
walked straight through.

**Fixed in code** (commit `eb30340`): a lift is refused as a record when it is
both more than 2.5× the previous best and more than 200 lb above it, or beyond
2000 lb outright. Enforced in `judgeSet` and again in `upsertPR`, which is the
only path to the table. The set itself is still always saved — that is the
client's training history, and losing it would be worse than a wrong record.

**DELETED 23 December 2026, on Anthony's instruction.** One row, in a
transaction with a row-count assertion. The heaviest record in the app is now a
400 lb leg press, which is real.

**What the deletion exposed.** The row carried `previous_weight = 125`, and that
client has logged 165 lb x 10 since. So the typo did not only invent a record, it
SUPPRESSED five months of genuine ones: every real bench PR from July onward was
measured against 1006 and silently lost. That is the larger damage, and it is not
recoverable -- those moments have passed.

The record re-seeds by itself. `upsertPR` is guarded by `!best || ...`, not by
whether a record was celebrated, so their next bench set writes a fresh row at the
real weight. Verified in the code before deleting.

**Still outstanding.** The 1006 lb SET remains in `workout_sets`. It is no longer
a record, but it still inflates that client's volume and progress figures. Left
alone: Anthony authorised deleting the record, not editing training history.

Two Plank rows also remain in `exercise_prs` with 60 "reps" -- a 60-second hold in
the rep field. Pre-existing and already described in the `commitSet` comment.

### Audited at the same time and found clean

| Checked | Result |
|---|---|
| Orphaned sets (no parent workout) | 0 |
| True duplicate sets | 0 — the 198 apparent ones were all legitimate normal+intensity pairs under the real unique key |
| Future-dated workouts | 0 |
| Offline set queue | Retries on `online` and on a 20s timer; correct |
| Workouts with zero sets | 17 of 168, not worsening (1 in December) — looks like people starting a session and logging nothing |

Two other odd rows, both minor and both user typos rather than code faults: a
125-rep set (already blocked from becoming a record by the existing rep
ceiling) and one intensity set with no weight and no reps.

### The bad set was corrected, 23 December 2026

Anthony authorised correcting it. The weight was evidenced, not guessed:

| Set | Was | Now |
|---|---|---|
| 1 | 100 lb × 5 | unchanged |
| 2 | 100 lb × 5 | unchanged |
| 3 | **1006 lb × 6** | **100 lb × 6** |

Both other sets of that exercise in that same session were 100.00 lb, so
"1006" is 100 with the rep count appended to the weight box. The update ran in
a transaction that re-proved the sibling weights before writing and would have
rolled back if they had not all been 100. Reps were left alone.

`workout_sets` now holds nothing over 1000 lb.

### One thing still open

**Their record was seeded, 23 December 2026, on Anthony's instruction.** It now
reads **165 lb x 10**, with a previous best of 155 lb, dated **12 October 2026**.

Every one of those figures comes from a set the client actually logged. The
weight, the reps, the workout and the date were read from the existing row rather
than chosen, and the previous best was computed from what they had lifted before
that set. Nothing was invented. The insert refused to run if a record already
existed, so a session logged in the meantime could not have been overwritten.

Final state: no set over 1000 lb, no record over 600 lb, no record dated in the
future, 122 records, the same count as before this began.

**One typo is NOT evidenced and was deliberately left alone.** The same client
has a bench set logged at 125 lb × **125 reps** — the weight typed into the rep
box. The true rep count cannot be recovered: set 2 that day was 12 reps and
their usual range is 8–12, but that is an inference, not a measurement, and
guessing it would be inventing training data. It is already barred from
becoming a record by `MAX_CREDIBLE_REPS`, but it still inflates that session's
volume. Anthony's call, or the client's memory.

### The food screen's text was unreadable for eleven days, 12–23 December 2026

Reported from use: *"when you actually type in into your food the lettering ends
up being dark blue and when it's dark blue behind the black it's very hard to
see the numbers."*

Measured, not estimated: **1.25:1**. AA body text requires 4.5:1.

| | |
|---|---|
| Born | 12 Dec 2026, commit `19228a7`, "the food screen finally went dark" |
| Cause | That commit swapped `bg-white` → `bg-surface-raised` on 19 elements |
| Why it was missed | The inputs' text colour was never written down. On white, the inherited navy was correct. A conversion cannot change a colour that does not exist, so the diff looked complete |
| Controls affected | 11, including the food search box and the serving-amount box |
| Fixed | 23 Dec 2026, commit `d914f8f` |

**Did it stop anyone logging food? No.** Worth stating plainly, because the
tempting story is that the bug suppressed usage, and the numbers do not support
it:

| | logs | people |
|---|---|---|
| 28 Nov – 11 Dec | 37 | 3 |
| 12 Dec – 23 Dec | 38 | 2 |

The week of 14 December was in fact the busiest in two months (34 logs). The box
was painful to read, not impossible, so it annoyed rather than blocked.

**Two things found while checking, neither a bug:**

- `source` is null on 214 of 270 food logs. That is historical: the column only
  began recording in December (56 of 62 December logs carry it). Not a write-path
  failure.
- The barcode scanner has been used **twice, ever** — 7 December and 22 December.
  The second is almost certainly the scan that prompted this report.

Food logging overall remains very small: 270 logs all time, 5 people who have
ever logged anything, and 3 logs by 1 person in the most recent week.

### The nudges stop at ten days, and the handoff after that goes nowhere

**The scheduled jobs are healthy.** All four have run with zero failures:
`digest` (51 runs since 14 Oct), `reminders` (51), `close-workouts` (24),
`nutrition-review` (6). Nothing is silently broken.

**The quiet ladder is deliberate, not neglect.** `QUIET_CEILING_DAYS = 10`:
a nudge on day 4, a fuller one on day 7, then the app stops. The code says why
— past that it is "an app shouting into an empty room" and the client becomes
the coach's conversation. That is a defensible design.

**But the conversation it hands off to has not happened.** Of the active
clients the app has gone silent on:

| | |
|---|---|
| Clients past the ceiling | 12 |
| Ever received any app email | 1 |
| Ever had a coach note recorded | **0** |

Gone for: five have never trained at all; the rest 126, 107, 79, 79, 45, 26
and 25 days.

**Why the handoff is being missed.** The daily digest is the handoff, and it
has been sending the identical subject line over and over:

| Subject | Times | Period |
|---|---|---|
| `3 clients are paying more than once (4 extra subscriptions) · 6 have never trained · 6 gone quiet` | **20** | 14–23 Dec |
| `…(4 extra subscriptions) · 12 gone quiet` | 9 | 9–13 Dec |
| `…(4 extra subscriptions) · 11 gone quiet` | 8 | 28 Nov–8 Dec |

Roughly fifty runs since 28 November produced four distinct messages, and the
duplicate-subscription clause has not changed in any of them. Twenty identical
subjects in an inbox are not twenty reports.

**What was changed (23 Dec 2026):** the subject now carries `no change in Nd ·`
when the headline repeats. Nothing is suppressed — the mail still goes every
run with the full body. Deciding on the coach's behalf which days are worth his
attention is how the one day that mattered gets lost.

**Checked and cleared, not bugs:**

- The notification dedupe keys are dated, so a client can be nudged again in a
  later quiet spell. Only `first_workout` is keyed once-ever, correctly.
- `get_started` has never fired. Correct: nobody has joined since 23 November,
  and no client is both never-trained and inside the 12-day window.

**Still the owner's call, not code:** whether ten days is the right ceiling, and
whether the twelve dormant clients get a human message. A coach note being
absent is not proof nobody was contacted — it only means the app has no record.

### "Unread" was standing in for "unanswered", and it hid a six-month wait

The digest's message query asked `.is('read_at', null)` — *has he opened it*.
The check-in query four lines below it asks `.is('coach_response', null)` —
*has he answered it*. Two queries side by side, asking different questions.

Measured 23 December 2026, every client message ever sent:

| | |
|---|---|
| Client messages, all time | 7, from 3 people |
| Marked read | **7 of 7** |
| What the digest reported as waiting | **0** |
| Actually with no reply after them | 1 |
| How long that one has waited | **186 days** (20 June 2026) |

Six of the seven did get a reply — this is one client's follow-up, not a wholly
ignored person. But the failure mode is the bad kind: *a read flag makes the
alert go quietest exactly when somebody has been ignored longest*, because
"ignored for six months" and "opened once in June" are the same state to it.

**Fixed 23 Dec 2026.** The digest now compares each client's latest message
against the latest reply from Anthony and ignores read state entirely. Run
against live data: old logic reported 0, new logic reports *1 client waiting on
a reply*, waiting since 20 June.

The two digest fixes compound — because the headline now changes, tomorrow's
email will not carry the `no change` prefix, so the one that finally says
something new is the one that looks new.

### What is actually used, versus what is built

From `screen_views` (770 views):

| Screen | Views | People | Last opened |
|---|---|---|---|
| `/studio` | 317 | 9 | 23 Dec |
| `/studio/programs` | 199 | 8 | 23 Dec |
| `/studio/nutrition` | 188 | 8 | 23 Dec |
| `/studio/messages` | 29 | 5 | 23 Dec |
| `/studio/setup-nutrition` | 15 | 5 | 15 Dec |
| `/studio/progress` | 14 | 6 | 15 Dec |
| `/studio/settings` | 6 | 4 | 12 Dec |
| `/studio/schedule` | **1** | 1 | 30 Nov |
| `/studio/check-in` | **1** | 1 | 29 Nov |

Three screens carry the product. Everything else is a rounding error.

**Ten built features have never been used once** — zero rows, ever:
`check_ins`, `scheduled_sessions`, `meal_plans`, `coach_notes`, `daily_logs`,
`nutrition_adjustments`, `notification_prefs`, `assistant_exchanges`,
`meal_feedback`, `product_clicks`, plus the three community tables.

Two of those are load-bearing elsewhere: the digest has a whole "check-ins to
review" section for a table with no rows, and the quiet ladder reads
`notification_prefs` where nobody has a row. Neither is broken — both fall back
correctly — but the digest section has never once had anything to show.

This is a decision for the owner, not a bug to fix: a feature nobody opens is
either not findable, not wanted, or not finished, and the three answers need
different work.

### The app has not heard how a single checkout ended, in ten days

**This one needs Anthony, and it is the most serious thing in this document.**

| Measured 23 December 2026 | |
|---|---|
| Buy-button clicks recorded since 16 Nov | 120 |
| From real browsers (79 desktop, 30 mobile) | 109 |
| Carrying a referer of ajmfit.com | 51 |
| Declared crawlers, correctly flagged | 11 |
| Sessions older than 48h still marked `open` | **113** |
| Created after `recordOutcome` shipped on 13 Dec | **63** |
| Rows where `outcome_at` has ever been written | **0** |
| New clients since 23 November | **0** |

A Stripe checkout session expires within 24 hours, and the webhook marks every
one `paid` or `expired`. A row still `open` two days later is not a customer
who hesitated — it is an outcome that never came back. Sixty-three sessions in
ten days, not one recorded, and `outcome_at` has never been written at all.

**What this does and does not prove.** It does *not* prove anyone was charged
and lost. An abandoned cart and a broken connection both leave an open row, and
only Stripe can tell them apart. What it proves is narrower and certain:

- the app has no idea how any checkout ended, and
- until today it had no way to notice that it had no idea.

It recorded a hundred clicks and never once asked why none of them resolved.

**The worrying reading**, which is unconfirmed and should be checked rather than
assumed: if `checkout.session.completed` is not arriving either, then somebody
who completes a purchase gets no account created and no invite email. Zero new
clients since 23 November is consistent with that — and equally consistent with
nobody having bought anything.

**What was changed here (23 Dec):** the digest now counts non-bot sessions still
open after 48 hours, puts them first in the subject line, and explains in plain
words what it means and where to look. It deliberately does not claim a lost
sale. `tools/verify-checkout-alarm.ts` pins the hedge so it cannot be rewritten
into "you lost N sales".

**What was NOT changed, on purpose:** nothing in Stripe. The fix lives in the
Stripe dashboard under Developers → Webhooks, it needs live credentials, and it
touches billing. That is the owner's, not mine.

**For Anthony, in order:**

1. Open Stripe → Developers → Webhooks. Is there an endpoint for
   `ajmfit.com/api/stripe/webhook`, and is it enabled?
2. If it is there, look at its recent deliveries — are they failing?
3. If it is missing, that is the whole explanation, and
   `node scripts/create-webhook.mjs --confirm` (already on the open list)
   creates it.
4. Either way, check Stripe → Payments for completed checkouts since 16
   November that have no matching client in the app.

Step 4 matters most. If anybody did buy and never got an account, they have
been waiting since then with nothing.

### Is the app actually easy to move around? Mostly yes — with one real gap

Asked 23 December 2026. Answered by reading the journeys and measuring what
clients open, not by guessing.

**What already works, and should not be rebuilt:**

| Journey | Taps |
|---|---|
| Open app → start today's session | **1** (Today → Start Workout) |
| Open app → log food | **1** (Food tab) |
| Open app → see the whole week and start any session | **2** (My Plan → tap a day) |
| Open app → progress | 2 (avatar → Progress) |

A workout overview already exists: the Today card shows muscles · exercise
count · duration, and "What's in it" expands the full exercise list with sets
and reps, collapsed by default and deliberately so. "Your week" lists every
day with thumbnails and "N of M done", and each day is tappable. The navigation
is three tabs with no More menu, and `lib/nav.ts` documents why — of the five
features once hidden behind More, **three had never been opened by a single
client**.

**The real gap: a client cannot easily see they are moving forward.**

`/studio/progress` has **14 views by 6 people, last opened 15 December**. It is
behind the avatar menu — the same shape of mistake the More button made, and
the file that removed More says so itself.

Two things that already existed were simply never shown:

1. **`improvements` — which lifts beat last session — was computed on every
   workout and buried two taps deep** under "Session details". The comment
   where it is built says it outright: *"the most reinforcing thing the app can
   show … it just never survived to the end of it."* Meanwhile the
   no-record case — which is **most** sessions — showed a canned encouragement
   line. The improvement now takes that slot: *"3 lifts up on last time"*,
   tappable to see which.

   Deliberately **not gold** and never called a record. Gold is the PR slot; an
   improvement is a smaller, truer thing, and dressing it as a record would
   devalue both. A session where nothing went up still gets the encouragement
   line, unchanged.

   It stays an honest comparison — heavier than last time, or the same weight
   for more reps. Never a rep or volume count, which rise whenever the program
   adds a set. The verifier pins that.

2. **The week picker was unsignposted.** Today's big button goes straight into
   *today's* session, so a client who wanted a different day — because the
   bench was busy, which is exactly what was reported from the gym — had no
   advertised route. The My Plan card named the program and nothing else. It
   now says "Your week · start any session".

Checked at 375px in a browser across all three finish states before committing.

**Still open, and the owner's call:** whether Progress deserves to leave the
avatar menu. A fourth tab was *not* added — `lib/nav.ts` argues three
destinations and no More button, and that reasoning still holds. Surfacing the
progress at the moment it is earned is the cheaper answer, and this is it.

### Progress became a tab, 23 December 2026

The owner's decision, after the measurement above. The case against a fourth
tab was real and is kept in `lib/nav.ts` rather than deleted — three
destinations and no More button was a considered position, not an accident.
What settled it was that **the avatar menu was doing to Progress exactly what
the More button had done to five features before it**: 14 views, 6 people, last
opened eight days earlier.

| Measured at 375px, in a browser | |
|---|---|
| Tabs | 4 |
| Width each | **94px** (minimum comfortable target is 44) |
| Height each | 66px |
| Widest label ("Progress") | 50px inside a 94px column |
| Labels clipped | **none** |

Three things were done rather than one:

1. **Progress left the avatar menu**, it was not added in both places. An
   avatar item that lights a tab breaks the one rule that makes the bar
   readable — where you are is where the bar says you are — and two routes to
   one screen is the Train-tab mistake that file already made once.
2. **The bar's column count is a literal** (`grid-cols-4`), because Tailwind
   cannot build a class from a variable: `grid-cols-${NAV_TABS.length}`
   compiles to nothing and the bar silently collapses to a single column. So
   the number lives in two places. `verify-nav.ts` now holds them equal —
   drift there is invisible in a diff and obvious on a phone.
3. **A ceiling at four.** Five labels do not fit a 375px phone, and the answer
   to "we need another" would be a More button wearing a new hat. The verifier
   fails at five.

The tab uses the same trending-up arrow as the new "3 lifts up on last time"
badge on the finish screen, deliberately: they are the same idea at two
moments, and a client should not have to learn two symbols for one thing.

### Anyone on the internet could set any user's password

**Found and closed 23 December 2026. This was the most serious defect in the
app, and it had been live for 142 days.**

`POST /api/admin/activate-user` took an email and a password from the request
body, called `createAdminClient()` — the service-role key, which bypasses every
row-level security policy — and ran `auth.admin.updateUserById()` to set that
password and confirm the email.

It had **no authentication of any kind.** Its own comment said "Admin-only
route". Nothing enforced it. `middleware.ts` matches only `/studio` and
`/luffy`, so `/api` was never covered.

Probed on the live site with an empty body, which fails validation *before* the
admin client is built, so nothing was read or changed:

```
POST https://ajmfit.com/api/admin/activate-user  {}
→ HTTP 400 {"error":"Invalid email"}
```

Not 404. Not 401. **Deployed, reachable and open**, since 3 August 2026.

**Why it was worse than it looks.** The repository is public, so the endpoint
was documented for anyone who looked. And client email addresses were committed
to that same public repo and remain in its git history. Endpoint and target
list, one place. Any of those accounts — or the coach's — could have been taken
over by one request.

`admin/send-password-reset-email` was the same shape: unauthenticated,
service-role, `generateLink`. It mails the link to the real address, so it is a
spam and phishing-assist vector rather than takeover.

**Both were deleted, not guarded.** Nothing in the app, scripts or docs called
either; the members page already offers a proper self-serve reset; and the
Supabase dashboard does this safely. An account-takeover primitive with no
caller is not a feature to secure.

**The lasting part** is `tools/verify-service-role-exposure.ts`: no route may
reach `createAdminClient()` unless it checks a caller, a cron secret or a
webhook signature, or sits in an allowlist with a written reason. The four
allowlisted routes were each read and justified:

| Route | Why it is safe |
|---|---|
| `apply` | public application form; only inserts |
| `blueprint/claim` | the Stripe session id is the bearer token, verified against Stripe |
| `blueprint/resend-invite` | requires a valid **paid** `cs_…` id; mails only that session's own customer |
| `calendly/webhook` | HMAC verified with `crypto.timingSafeEqual` |

Mutation-tested by restoring the actual vulnerable file (caught), adding a new
unguarded service-role route (caught), and replacing an allowlist reason with a
hand-wave (caught).

**For Anthony:** the hole is closed, but anything that may have been done
through it before today is not visible from here. Worth a look in Supabase →
Authentication for users whose password or email-confirmation changed
unexpectedly since 3 August.

### The barcode scanner was trusting one blurry frame

**Reported from the gym, 23 December 2026:** *"the bar code scanner isn't
scanning food accurately it's off by a few numbers."*

The scanner took the **first camera frame that decoded to anything** and handed
it straight to the lookup. Nothing checked it:

```js
const value = codes[0].rawValue
if (value) { stoppedRef.current = true; onDetect(value); return }
```

A phone camera on a curved, glossy or badly lit packet misreads digits. A
misread barcode does not look wrong — it is just a number. Open Food Facts then
answers for whatever product that number happens to belong to, and the client
logs somebody else's macros with no way to tell. "Off by a few numbers" is
exactly what a misread looks like from the outside.

**Every UPC and EAN already carries the answer.** The last digit is computed
from the others precisely so that a single wrong digit fails. Nothing was
checking it.

Two things now stand between a camera and a food log:

1. **The check digit.** Verified against four real products fetched from the
   live API. All four pass. Every one of the **432** possible single-digit
   misreads of those four codes is rejected.
2. **A second reading that agrees.** A check digit catches most single-digit
   misreads but not all of them, and a barcode genuinely on the packet reads
   the same way twice. This costs a fraction of a second on a good scan.

Both scan paths were fixed — the native detector and the iOS Safari fallback —
and the lookup route checks too, so a typed or replayed code cannot go round
the camera. A failed code now says *"That barcode didn't scan cleanly. Try
again."* rather than returning a confident wrong answer.

**A wrong first guess, recorded because it is plausible enough to be tried
again.** The obvious theory was that US 12-digit UPC-A codes needed padding to
13-digit EAN before lookup. Tested against the live API with four real
products: it resolves **both** forms itself. The padding theory was wrong and
would have been a pointless change masking the real one.

**A check that was also wrong.** The first version of the verifier asserted
that `stoppedRef.current = true` and `onDetect(...)` were not adjacent lines.
The fixed code still has them adjacent — inside an `if (accept)` guard — so the
check failed on correct code. Spacing was never the property; the guard is. It
now requires every hand-off to sit behind `confirmScan`, and was mutation-
tested by restoring the original bug verbatim.

**Still unknown and worth Anthony's eye:** the barcode path has been used twice
ever (7 and 22 December). If a wrong food was logged on either day it is still
in the log, and this fix does not go back and find it.

### Row-level security is sound. Five clients have never opened the app.

**23 December 2026.** After finding an unguarded admin endpoint, the
assumption underneath everything deserved checking: is row-level security
actually *enforcing*, or just switched on?

**It is enforcing.** This is the first area audited that came back clean:

| Check | Result |
|---|---|
| Tables in `public` | 39 |
| RLS switched off | **0** |
| Policies with `USING (true)` | **0** |
| Tables readable by an anonymous visitor | **0 of 39** |
| Auth users holding `role=trainer` | **1** |
| Holding it in client-writable `user_metadata` | **0** |
| `auth_id` mapped to more than one app user | **0** |

Probed with the public anon key that already ships in the browser bundle —
exactly what any visitor to ajmfit.com holds. Every one of the 39 tables
refused.

The two helper functions everything rests on are correctly built:

- `current_user_id()` — `SECURITY DEFINER`, `search_path` pinned to `public`,
  maps `auth.uid()` to the app's user id.
- `is_trainer()` — reads **`app_metadata`**, which a client cannot write, not
  `user_metadata`, which they can. That one word is the difference between
  this system and every client being able to promote themselves to coach. It
  also `coalesce`s to `false`, so a missing role fails closed.

**But the query that proved all this showed something else.**

Of the eight clients who have never logged a workout:

| | |
|---|---|
| Have **never opened a single screen** | **6** |
| Of those, with an **active subscription** | **5** |
| Longest, signed up 18 April 2026 | **250 days** |
| Cannot log in at all (no auth account) | 1 — *declined application, cancelled; explained* |

Five people were accepted, have a subscription, and **have never seen the
inside of the app once.**

**The digest could not tell.** Its row for a client who had signed in thirty
times and not trained was word for word the row for one who had never got in:
*"joined N days ago, never trained"*. It knew about workouts, signup dates and
assigned programs — nothing about whether the person ever reached the app.

Those need opposite responses. One is a conversation about what is in the way.
The other is somebody who never reached the door, and no coaching fixes it.

Fixed: `hasOpenedApp` now rides on the row, sourced from `screen_views`, and
replaces the sentence rather than lengthening it:

> `joined 250 days ago, never opened the app`

**This is the same mistake as counting unread messages instead of unanswered
ones, made twice.** Measuring the signal that is easy to collect rather than
the one that means something. Said out loud here rather than quietly fixed
again.

**For Anthony:** the nudge ladder fires on day 2 and day 6 after signup and
never again. Everyone above is months past that. The first question for each
is not motivation — it is whether their login ever worked.

### The email ledger could lie, but it is not why five clients never got in

**24 December 2026.** Having found five clients who have never opened the app,
the obvious suspect was the email meant to let them in. The sending path was
read rather than assumed. Two real defects turned up — and then the data said
neither of them caused what I was investigating.

**Defect one: an unsent email reported as sent.** `sendMail()` warned and
returned `false` when SMTP was not configured. **Thirteen of its fifteen call
sites never looked at the return value.** The two that did — the invite and
the decline — only catch *throws*, so for the one failure mode that raises no
exception they reported success. The invite route would answer `{ sent: true }`
having sent nothing. Missing SMTP config is a broken deployment, not a quiet
outcome; it throws now. Every caller was read first.

**Defect two: a failed nudge consumed forever.** The reminder path claims a
slot in `notifications_sent` *before* sending, which is right — it is what
stops two cron runs sending the same nudge twice. But two paths returned false
**after** claiming: a client with no email address, and a send that threw. The
row stayed, and because `occurrence_key` is unique that nudge could never be
retried. **One failed send meant a client silently never heard from us again.**
The claim is now released on both paths.

A ledger that records emails which do not exist is worse than no ledger — it
is evidence that argues against going to look.

**And then the data disproved the theory.**

| Client, never opened the app | Joined | Nudges the ledger claims |
|---|---|---|
| S… | 18 Apr 2026 | **0** |
| R… | 14 Jul 2026 | **0** |
| L… | 30 Jul 2026 | **0** |
| T… | 4 Aug 2026 | **0** |
| A… | 12 Oct 2026 | **0** |

Not "recorded but never sent". **No record at all.** The earliest notification
of any kind in the entire table is **26 November 2026** — the whole system is
22 rows old. All five joined *before it existed*.

So the cause is not a broken email. It is that **the nudge ladder only ever
looks at new signups** — day 2 and day 6 after joining — and these five predate
it. Nothing has ever gone looking backwards.

The fix for that is the digest row shipped the day before, which now says
*"joined 250 days ago, never opened the app"*. Surfacing them to Anthony is
right; quietly emailing five people who signed up in April would not be.

**Both defects found today are real and worth fixing on their own.** They
would hide exactly this kind of failure next time. But they did not cause this
one, and saying otherwise would have been the tidier story.

### The food screen failed silently. The red it failed in was unreadable.

**24 December 2026.** Asked what the gym actually does to this app.

**The workout screen handles it properly.** A failed set goes into a
localStorage queue, is retried on reconnect, and a pending count is shown.
Someone thought hard about one bar of signal.

**The food screen, same person, same phone, same gym, did this:**

```js
} catch (err) {
  console.error('[Usual food] Failed to log:', err)
} finally {
  setLoggingUsual(null)
}
```

The spinner stopped. No row, no message. A tap that silently did nothing was
indistinguishable from one that worked. Delete was worse: it removed the row,
put it back on failure, and said nothing — a row that reappears on its own
reads as the app undoing your tap for no reason.

Both now say what happened and what to do. **This is deliberately not a second
retry queue** — food logging deserves one, but building it while the screen was
still lying about failing would have been the wrong order.

**Then the message itself turned out to be unreadable.**

It was written with `text-state-danger`, the obvious token. Measured against
the tinted background these messages actually sit on:

| | |
|---|---|
| `#EF4444` on plain dark | 4.53:1 — passes by three hundredths |
| `#EF4444` on a **10% danger tint** | **4.11:1 — fails** |
| `#EF4444` on a **20% danger tint** | **3.63:1 — fails** |

Sweeping for that combination rather than looking at one screen found **two
places already failing**:

- **the "End session" button on the active workout bar** — 20% tint, 3.63:1,
  tapped at the end of every session by someone who has just finished lifting
- the error message on the onboarding screen

New token `state.dangerlight` (`#F87171`): **5.59:1** and **4.94:1** on those
backgrounds. The other **19** uses of `text-state-danger` on dark screens sit
on untinted backgrounds, pass, and were **left alone** — a blanket sweep is the
tempting fix that breaks the light-background cases.

**A missing token does not error.** The first render after adding it read
`rgb(27,45,80)` — the navy — because the dev server had not reloaded the
Tailwind config. Navy on near-black, silently. That is the same inherit trap as
the input-contrast bug, reached by a different road, and it is only visible in
a browser.

### Food logging now survives a dead signal

**24 December 2026.** The queue the workout screen has always had, built for
the food screen. Earlier today that screen was made to *say* when a write
failed; this is the part that stops it failing.

**The queue was the easy half. Idempotency was the problem.**

A set upserts on (workout, exercise, set number, intensity). Those four *are*
the set, so replaying one that already landed overwrites it with itself.
**Food has no such key.** Eating two bananas is ordinary, and two identical
rows are the correct record of it — so nothing in the payload can tell "the
write that failed" from "another banana".

So the id is now chosen **on the phone, before the first attempt**, travels
with the queued payload, and `addFoodLog` upserts on it. The date travels too:
a log made at 11pm on one bar and flushed at 7am belongs to the night before,
and this file has already been bitten once by a date default.

**One safe write.** All three call sites — the add form, the one-tap usual, and
the search sheet — now go through `addFoodLogSafely`. There is no "offline
path" sitting beside a normal one waiting to drift from it. It never throws for
a failed write; it returns the row and says whether it is still waiting.

**What the client sees:** the food appears immediately and the totals count it.
A line at the top says *"3 foods are saved on this phone and will upload on
their own when you have signal. Your totals already count them."* Each waiting
row is marked `· on this phone`, because "three waiting" with no way to tell
which three is a worry rather than information. Deleting a waiting row takes it
out of the queue — otherwise the next flush would resurrect something already
deleted, silently, counted in their day.

**Running the queue found a bug that reading it would not have.** `enqueueFood`
was copied from `set-queue`, which filters the old entry out and pushes the new
one on the end. Harmless for sets, where every slot is independent. For food it
meant **an entry that failed twice went to the back of the line**, behind
everything logged since — so on a genuinely bad connection it could drift
backwards indefinitely while newer food sailed past. It now replaces in place
and keeps its age.

Checked at 375px: 343×80, three lines, no overflow, singular and plural both
correct. 10/10 mutations caught, including losing the queue on a failed flush
and letting the retry date overwrite the eaten date.

**Noted and deliberately not changed:** `lib/set-queue.ts` has the same
back-of-the-line behaviour. It is working in production, the consequence there
is far milder, and changing it was not part of this.

### The assistant was asking about the wrong day

**24 December 2026.** `localDate()` reads the clock of whatever machine runs
it. In a browser that is the client's own day, which is the entire point of
`lib/dates.ts`. On Vercel it is UTC — and every client of this business is
Eastern, so from 7pm to midnight the server's "today" is already tomorrow.

**This rule was already known and written down twice.** `lib/plan-logging.ts`
states it in its header and carefully avoids it. `lib/nutrition.ts` explains
the same trap for the `current_date` column default. It was stated twice and
**enforced nowhere**, so two call sites drifted in anyway.

**The one clients could feel.** `/api/chat` dated every fact it gave the
assistant from the server's day. A client logs dinner at 8pm Eastern — filed
correctly under today, because that write happens in the browser — then asks
the assistant how they are doing and is told **"nothing logged today"**. The
log was fine; the question was asked about tomorrow. Everything built from
that one date moved with it: days logged out of 14, days since the last
session, how far into the program they are. None looked wrong on its own.

**The one that was still loaded.** `recordWeighIn` stamped `recorded_on` from
the server, so an evening weigh-in would go down as tomorrow's and one real
day could hold two rows — which is precisely what its upsert exists to stop.
It had not fired: all six weigh-ins on file were entered before 7pm.

Both now use `localDateFor(timezone)`, which already existed in
`lib/reminders.ts` and defaults to Eastern.

**What the data says.** Four day-keyed columns default to `CURRENT_DATE`.
Across `workouts` and `food_logs`, **14 rows are filed one day late** — all
evening entries between July and September, all from before those two tables
were fixed. **Since 1 October: 47 evening rows, 0 misfiled.** The earlier
fixes hold.

**Those 14 rows are still wrong and this change does not touch them.**
Correcting them is a production data edit on real client history — it moves
workouts and meals between days, which moves streaks. That is Anthony's call,
not mine.

`tools/verify-server-local-date.ts` is the tripwire that was missing. It
**computes** the server set — every API route plus everything they import,
following value imports and ignoring `import type` — so a new route that
reaches a `localDate()` fails without anyone remembering to add it. 6/6
mutations caught, including both original bugs restored verbatim.

**Two existing checks failed and both were right to.** `verify-weigh-in-path`
whitelists this module's imports by exact string; `@/lib/reminders` is the
safer of the two dependencies — it imports nothing at all. `verify-assistant-
context` measured the gap between the `!isTrainer` guard and the gathering
call in characters, and my comment pushed it past 400; it now strips comments
first, because the property is the guard, not the spacing.

**Mutating that second check found a hole it had always had.** It proved *a*
gathering call sits behind the guard, not that *every* one does — a second
call added outside the guard passed clean. One unguarded call is the whole
leak, since nothing in a chat message says which client a coach means. The
call count is now pinned.

### The 14 misfiled rows, corrected

**24 December 2026, authorised by Anthony.** The rows described in the section
above have been moved back to the day they were actually entered. No code
changed; this was a data correction.

**7 workouts and 7 food logs**, all evening entries between 11 July and 22
September 2026, each filed one day late by a UTC server clock before the
browser-side date fix landed. Both tables now read **0 rows filed under the
wrong day**.

**Checked before touching anything:**

- **One apparent collision, which turned out not to be one.** A workout moving
  to 17 September landed on a day that already had one for that client — both
  "Upper A". Reading them: the first started 19:04 and was never finished, left
  open until the close-workouts cron swept it five days later with 5 sets. The
  second started 20:12 and ran a full 50 minutes, 6 sets. They abandoned a
  session and restarted it. Both belong to the 17th, and that is now what the
  record says.
- **No unique constraints** on either table that a date change could violate.
- **85 sets and 10 PRs** attached to the moved workouts are linked by workout
  id, not by date, so they followed automatically. `exercise_prs.set_at` is a
  timestamp, an absolute instant, so it was never wrong.
- **No cached totals to rebuild** — `daily_logs` holds one row in all.

**It is reversible.** The whole before-state — every row id with its old and
new date — was written to `ops_action_log` inside the same transaction that
moved the rows, so there is no moment where the data had changed and nothing
recorded it. The update ran row by row against both id and old value, verified
0 remaining mismatches *before* committing, and would have rolled back on any
count other than 14.

**What clients will see:** four days that showed no food now show their meals
(1650 kcal on 3 August for one client, smaller amounts on three other days),
and the days that wrongly held them are empty again. Seven workouts moved a
day earlier, which can only lengthen a streak, never break one.

**One unrelated thing noticed and not fixed:** barcode lookups can double a
brand in the name — `"Coca-Cola Coca-Cola Zero Sugar Cola"` — where the brand
is prepended to a product name that already contains it. Cosmetic.
A sweep for the serious version of that class, entries with macros but no
calories, found **0 of 272**.

### A workout counts only if something was logged in it

**24 December 2026.** A `workouts` row appears the moment somebody opens a
session. That is the right design — sets need a workout to attach to, and the
resume bar needs to know one is live — but it means **the row is not evidence
that anybody trained**. On 24 December, **18 of the 171 rows counted as
completed held zero sets**, across 8 of the 10 training clients.

Two places turned those rows into achievement, and neither checked anything.

**The leaderboard, which was wrong on screen.** It counted every row in the
month — open sessions included. December's board showed d489 third with 6
against 3629's 5. Two of those six were a session with no sets and one still
running, so the true order was **3629 third with 5, d489 fourth with 4**. One
client was ranked above another, by name in front of all eighteen, on two
sessions in which nothing was lifted.

**The streak, which was not wrong yet.** `fetchWeekStreak` described itself as
"weeks in which this client logged at least one workout" and then asked only
for rows, so opening the app and logging nothing kept a streak alive. **No
client's streak was actually inflated** — every empty session falls in a week
that also holds real training. It was waiting for a quiet week.

Both now require a finished session with at least one set. Verified against
the live API rather than assumed: the leaderboard query returns the four
clients in the corrected order, and the streak query returns 82 workouts for
the busiest client instead of 85, with the same streak of 14.

**What I expected to find and did not.** I started from the fact that 11% of
sessions are never ended by the client, and guessed the Finish button was
unreachable — it only appears on the last exercise. **That was wrong.** There
is an "End" button in the fixed bottom bar, visible throughout a session from
any exercise. I had written a redundant second button before checking, and
reverted it. The unfinished-session handling is sound in every layer that
matters: sets save as they are logged, PRs are written per set rather than at
the end (15 of them survive in abandoned sessions), the cron closes what is
left, duration is left null rather than invented, and `paceFor` excludes
nulls.

`app/api/studio/first-workout-notify` already had this rule, and its comment
says exactly why: congratulating a coach on a first workout that was an opened
screen sends him to praise nothing. That guard is now covered by the verifier
too — and mutating the verifier showed it had been passing on a file-wide
match that stayed true while the first guard was deleted. It counts both
queries now.

8/8 mutations caught, including both original bugs restored verbatim.

**Not changed:** the 18 historical empty rows are still counted as workouts in
places other than these two. Clearing them is a data decision, not a code one.

### The empty workout rows, cleared — 14 of 18

**24 December 2026, authorised by Anthony.** Of the 18 rows counted as
completed workouts while holding no sets, **14 are gone and 4 were held
back**. `workouts` goes from 171 counted as done to 157.

**Why 14 and not 18.** Sorting them by how they ended put four in a different
category entirely:

| how it ended | count | verdict |
|---|---|---|
| a flat 45:00 stamped by the old sweeper | 4 | deleted — the number was never measured |
| opened and closed within seconds (2–11s) | 6 | deleted — a tap, not a session |
| cron swept, no duration invented | 3 | deleted — opened and abandoned |
| ended by hand after 2 minutes | 1 | deleted — browsing, 2 minutes after a real session |
| **ended by hand after 7, 21, 26 and 49 real minutes** | **4** | **held back** |

**The 49-minute one is probably not an empty session.** Client 3629 ended a
Full Body A by hand after 49 minutes with nothing logged. Their *other* Full
Body A, a week later, took 45 minutes and recorded **16 sets**. Same workout,
same length, one complete and one empty. That reads as training whose sets
never saved — and deleting it would destroy the only trace of a real logging
failure. The other three are shorter but the same shape.

Those four stay in the database and are **flagged in `ops_action_log`**. They
no longer inflate anything: the code change above already stops a set-less row
counting toward the leaderboard or a streak.

**Checked before deleting:** every one of the 14 had **zero sets and zero
PRs**, and only `workout_sets` and `exercise_prs` reference `workouts` at all,
so nothing was orphaned — confirmed zero orphans afterwards. No first-workout
email had ever been sent to any of the eight clients involved, so removing
rows could not retrigger one wrongly.

**It is reversible.** Each deleted row was stored **whole** — every column, as
jsonb — in `ops_action_log` inside the same transaction as the delete, so any
of them can be reinserted exactly as it was. The transaction verified the
remaining count was 4 before committing and would have rolled back otherwise.

**What changed for the coach's view:** d489 drops from 24 sessions to 17,
which is much closer to what they actually trained. **227e and 74c3 now show
zero workouts instead of one** — their only session was an empty row, so they
had looked like they trained once when they never have. That makes the
dormant-client and never-started signals honest for both of them.

The December leaderboard is **unchanged** by the deletion, which is the
correct outcome: the code fix had already stopped counting these rows.

### The front door could be used as a mailing list

**24 December 2026.** `/api/apply` takes no authentication, by design — it is
how all seventeen current clients arrived. But a Blueprint application does
something the others do not: it creates a **confirmed auth account** and
**emails a password** to whatever address was typed into the form.

Nothing bounded that. Anyone could have run it in a loop and made ajmfit.com
send *"Welcome to AJM Fit, here is your password"* to a thousand strangers —
from Anthony's own domain, at the cost of its sending reputation, with a junk
`users` row and an unwanted auth account behind each one.

**Nobody has.** 19 applications in eight months. This is a bound on the
damage, not a response to an incident.

**What I checked before deciding what it was.** My first reading was that this
was a payment bypass — Blueprint sells for $19.97/month through its own Stripe
checkout, and here was a second door granting the same account free. **That
was wrong.** The account is left `status: 'pending'`, and
`app/studio/layout.tsx` admits only `active` members, so a free account meets
the paywall. More to the point, all 17 Blueprint applicants are now `active`:
this free-application path **is** the onboarding flow, which fits a business
where every subscription carries a 100%-off coupon. So the flow is left
exactly as it is. Changing it is a business decision, not a code one.

**The limits are deliberately enormous.** Measured against production: the
busiest hour this form has ever had was **one** application, the busiest day
**three**, and nobody has ever submitted twice in a day. The caps are **20 per
hour across everyone** and **3 per person per day**. A real applicant cannot
reach them; only a script can.

Counted from the `applications` table itself — no new table, no migration, and
nothing held in memory, which matters because this runs serverless where an
in-process counter resets on every cold start and disagrees between instances.

**It fails open.** A COUNT that errors is a reason to let an application
through, never to lose one. That is why the rule returns a verdict instead of
throwing, and the verifier tests that path first.

The checks **run** the rule rather than grepping it, and three structural ones
confirm the route calls it **before the first row is written and before a
single email is sent**. 9/9 mutations caught, including making it fail closed
and removing it entirely.

### Storage, checked and sound

While I was here I verified the thing I had only ever assumed. All four
buckets: `progress-photos` and `profile-photos` are **private**, with storage
policies that scope every read, write and delete to
`(storage.foldername(name))[1] = current_user_id()`, plus `is_trainer()` for
reads. `meal-images` is public read, trainer-write. `exercise-videos` is
public and holds exactly what it should — 20 demonstration clips and
thumbnails, no client content, no filename containing a user id.

Photos store a **path**, never a URL, and display goes through a one-hour
signed URL. The code comment claimed the policies enforced the folder; they
do, and now that has been read from the database rather than believed.

**Nobody has ever uploaded a progress photo.** The bucket is empty.

### The weekly weigh-in had no bound of any kind

**24 December 2026.** `validateSetup` has always refused a weight outside
60–700 lb at onboarding. The **weekly check-in** — the thing clients are
actually asked to do, every week, forever — validated nothing: `type="number"`
with no `min` or `max`, and a bare `Number()` on submit, straight into
`body_metrics`. Its placeholder is literally **"185"**, so **"1850"** is one
slipped finger away.

`body_metrics` is the table the nutrition adjustment engine reads every Monday
to decide whether to change somebody's calories.

**The engine turned out to be well defended, and I checked rather than
assumed.** I ran typos through `decideAdjustment` directly:

| what was entered | verdict | calories changed |
|---|---|---|
| 1850 lb (digit slipped) | escalates — `gaining_in_deficit` | **none** |
| 18.5 lb (decimal slipped) | escalates — `rapid_loss` | **none** |
| typo in the *earlier* window | escalates — `rapid_loss` | **none** |

`MAX_STEP` caps any single move at 10% and `calorieFloorFor` puts a hard floor
underneath. **A typo cannot move a client's diet.** That is good design and it
was already there.

**But escalating is not free.** `gaining_in_deficit` tells Anthony a client is
putting on weight while eating in a deficit — a signal he is meant to take
seriously and may act on medically. Spending it on a slipped digit wastes his
attention and teaches him to discount the alarm, which is how a real one gets
missed. The client meanwhile sees a spike in their progress chart.

**Two rules, deliberately different in strength.**

The absolute bound **refuses** — 60–700, the same range onboarding already
enforces, and the verifier cross-checks that the two agree rather than letting
them drift apart.

A large jump only **warns**: *"That is 40 lb more than your last weigh-in.
Worth double-checking before you send it."* A long gap makes a big real change
ordinary, and the allowance scales with the days between weigh-ins, so the
same 40 lb is questioned over a week and accepted over two months. Refusing it
would throw away true data to catch a typo — the wrong trade when the engine
already declines to act on either.

Enforced at all three doors: the form, `saveBodyMetric`, and `recordWeighIn`.
The two write paths are defence in depth, the same shape `upsertPR` uses for
personal records.

**Nothing in production is affected.** Every weight on file is plausible, and
the biggest week-to-week change anyone has ever recorded is **1 lb**. No
check-in has ever carried a weight at all. This is a latent gap closed before
it cost anything.

Two existing verifiers failed on this change and both were **right to**.
`verify-a11y` reads line by line — deliberately, because two inputs once lost
their focus ring entirely — and my `className` split `focus:outline-none` from
its replacement across lines. I rewrote the className rather than loosen the
rule. `verify-weigh-in-path` checks that the weigh-in path imports only pure
modules; `weight-plausibility` is pure (it imports nothing), so it joined the
list.

11/11 mutations caught, including one that made the bound reject a real 154 lb
client and one that dropped the form's guard.

### "0 proposed" was reading as good news

**24 December 2026.** The weekly nutrition review has run four times for real
— 30 Nov, 7, 14 and 21 Dec — and each one wrote the same line into `cron_runs`:

> `8 reviewed, 0 proposed, 0 applied, 0 escalated`

Read plainly, that says the engine looked at eight clients and found nothing
worth changing: a roster of people on track. `nutrition_adjustments` is empty,
which fits that reading.

**It is not what happened.** Running the review against production returned the
verdict `insufficient_data` for **all nine clients**. There is not one client
the engine can assess. `decideAdjustment` needs two weigh-ins in each of two
fortnight windows — four in a month — and the entire `body_metrics` table holds
**six rows**. The gate cannot open for anybody.

"Assessed, nothing to change" and "could not assess" are opposite findings, and
the summary gave them the same number. **Same mistake as counting unread
messages as unanswered**: taking the comfortable reading of a count that
actually meant no data.

The line now reads:

> `9 considered, 0 assessable, 0 proposed, 0 applied, 0 escalated — 9 need more weigh-ins before anything can be judged`

`insufficientData`, `skipped` and `evaluable` are counted separately and the
three reconcile against the total. The unassessable count is taken **before**
the outcome counters, so a client with no data cannot fall through into
"proposed".

**What I deliberately did not do.** The obvious next step is a line in
Anthony's digest email. I left the subject line alone: the "no change in *N*d"
prefix added on 23 December works by comparing consecutive subject lines, and
a Monday-only item would break that streak every single week — degrading a fix
that already shipped in order to report a condition that has not changed in a
month. **This needs Anthony, not code:** his automated nutrition coach has been
unable to assess a single client since it started, because clients do not
weigh in. That is a conversation with sixteen people, not a patch.

**Also checked, and sound.** Before this I audited what the AI assistant sends
to its provider. The context block for the most active client was 3,352
characters and contained **no other client's name or email** (17 others
checked) and **not even the subject's own name**. The app's identifier floor
withholds the whole block if an email, uuid or phone-shaped number ever
appears, logs the *category* rather than the value, and is itself tested with
real strings including the false-positive cases. All seven queries behind it
filter by `user_id`, which matters because that path uses the service-role
client and so bypasses RLS entirely. Three clients produced three different
payloads. No change needed.

9/9 mutations caught, including restoring the original miscount verbatim.
