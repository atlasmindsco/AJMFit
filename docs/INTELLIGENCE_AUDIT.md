# AJM Fit: Workout & Nutrition Intelligence Audit

**Investigation only. No code was written for this document.**
Dated 9 December 2026. Every number below was read out of the live codebase or
the production database on that date, not recalled or estimated.

---

## How to read this

The brief asks eighteen questions. A large part of the answer is already built,
because the nine-phase programme completed on 8 December covered much of the
same ground. So this document separates three things, and the separation is the
most useful thing in it:

1. **Already built and verified** — don't rebuild it.
2. **Built but not connected to anything** — the most dangerous category, because
   it looks finished from the inside and does nothing in production.
3. **Genuinely missing.**

The headline is at the end, in section 20. If you read one thing, read that.

---

# 1. Current intelligence audit

Nineteen systems, as listed in the brief. Classification is against the brief's
own five labels.

| System | Status | Where it lives |
|---|---|---|
| Customer onboarding | **WORKING BUT NEEDS IMPROVEMENT** | `lib/onboarding.ts`, `app/studio/onboarding/page.tsx` |
| Fitness goals | **WORKING AND EVIDENCE-ALIGNED** | onboarding → `splits.ts`, `nutrition-goals.ts` |
| Beginner/intermediate/advanced | **WORKING BUT NEEDS IMPROVEMENT** | `lib/progression.ts` `experienceFrom` |
| Home versus gym | **WORKING AND EVIDENCE-ALIGNED** | `lib/equipment.ts` `needsGym`, `program-match.ts` |
| Equipment availability | **INCOMPLETE** | `lib/equipment.ts` — framework exists, nothing feeds it |
| Training days per week | **WORKING AND EVIDENCE-ALIGNED** | `lib/splits.ts` |
| Workout duration | **INCOMPLETE** | `program-match.ts` flags overrun only |
| Muscle-group priorities | **MISSING** | nothing asks; `program-health.ts` detects >70% after the fact |
| Program selection | **WORKING BUT NEEDS IMPROVEMENT** | `lib/program-match.ts` |
| Exercise selection | **WORKING BUT NEEDS IMPROVEMENT** | `lib/builder-rules.ts`, `blueprint.ts` |
| Sets and repetitions | **WORKING AND EVIDENCE-ALIGNED** | `program_exercises` rows, `rep-ranges.ts` |
| Training volume | **WORKING BUT NEEDS IMPROVEMENT** | `lib/volume.ts`, `program-health.ts` |
| Exercise progression | **WORKING AND EVIDENCE-ALIGNED** | `lib/progression.ts` |
| Recovery | **INCOMPLETE** | `progression.ts` `sessionFatigue`, layoff deloads |
| Calories | **WORKING AND EVIDENCE-ALIGNED** | `lib/nutrition-goals.ts` |
| Macros | **WORKING AND EVIDENCE-ALIGNED** | `nutrition-goals.ts` `deriveMacros` |
| Weight changes | **UNRELIABLE** | `lib/body-metrics.ts` — 2 rows exist in total |
| Nutrition adjustments | **INCOMPLETE** | `lib/nutrition-adjustment.ts` — correct, never fired |
| Coach overrides | **INCOMPLETE** | `lib/admin.ts`, proposal statuses — never exercised |

### The four that need explaining

**Equipment availability — INCOMPLETE, and this is the clearest example of
category 2.** `lib/equipment.ts` contains a complete substitution framework:
`REQUIRED_AT_HOME`, `ASKED_AT_HOME`, a nine-row `NEEDS` table, an `INSTEAD`
table and a `swapFor()` function with a carefully reasoned default. Its own
header records that **all 34 home programs need a bench or elevated surface and
31 of 34 need a pull-up bar**, and that a dumbbells-only client loses an average
of 25% of every home program.

Nothing calls it. I grepped the entire app, `lib` and `components` tree:
`swapFor`, `REQUIRED_AT_HOME` and `ASKED_AT_HOME` have no production caller.
(The hits in `app/studio/programs/page.tsx` are an unrelated local variable that
happens to share the name.) Onboarding asks *where* you train and never asks
*what you own*. So the question the framework needs is never put, the function
never runs, and home clients are still given benches and pull-up bars.

**Muscle-group priorities — MISSING.** I checked before saying so. No input
anywhere captures "I want to prioritise chest". The only related logic is a
post-hoc note in `program-health.ts`: when one group exceeds 70% of weekly sets
it says "deliberate is fine — accidental is worth a look". That detects
specialisation after a coach has built it; it does not let a client ask for one.
Scenario 2 below confirms the behaviour — a client whose priority is chest and
arms gets the standard 5-day program, and the priority is silently discarded.

**Weight changes — UNRELIABLE.** Not because the code is wrong but because the
table is empty. `body_metrics` holds **2 rows, from 1 client, 2 days apart**.
Zero clients have a usable weight series. Everything downstream — trend
detection, nutrition adjustment, goal progress — is therefore inert.

**Coach overrides — INCOMPLETE.** The machinery exists (proposal statuses,
approve/reject paths) and has never been exercised: `nutrition_adjustments` has
had **zero rows in its entire existence**, because it needs two weigh-ins a
fortnight apart and the previous paragraph explains why there are none.

---

# 2. Existing decision logic — why the app recommends what it recommends

Plainly, so you can check it.

**Program selection** is a database lookup, and the code says so honestly:
`matchProgram()` takes goal + days + location and finds the one seeded program
that matches out of 69. `lib/program-match.ts` states in its own header that
"dressing that up as a recommendation engine would add a screen and a confidence
score to a database query." I agree with that judgement. Experience level only
filters *advanced* splits away from beginners; it does not change the
recommendation otherwise.

The valuable half of that module is the **flags** — plain rules read over the
client's form: an injury that the program's exercises load, equipment they said
they lack, a session that runs past the time they have. Flags never change a
program. The header is explicit about why: "a flag that silently swaps an
exercise is a bug with a nice name."

**Exercise selection within a program** is not dynamic. The 68 seeded programs
have fixed exercise rows. Selection intelligence only appears in two places: the
coach's builder (`builder-rules.ts`) and the client's swap button.

**Progression** is double progression: fill the prescribed rep range at a given
load, then add load. The step size comes from experience level and is checked
against the relative size of the jump, so a +5 lb step on a 20 lb dumbbell is
treated as the 25% overload it is rather than "five pounds". Three guards sit on
top: a bodyweight-in-the-load-field guard, a layoff deload, and — added
yesterday — a stop on re-issuing an increase the client has declined three times.

**Calories** are Mifflin-St Jeor for BMR, a two-factor activity multiplier (job
activity × training days), then a target anchored to a **rate of bodyweight
change per week** rather than a percentage of maintenance. That choice is the
main safety property: a flat 20% cut gives a large person a small relative
deficit and a small person a dangerous absolute intake. Every target then passes
clamps that cannot be configured away, and the result reports *which clamp
bound* so the client can be told the truth.

**Nutrition adjustment** is deliberately conservative: never act on one
weigh-in, minimum two weeks of trend, and the decision is a proposal for a human
rather than an automatic change.

---

# 3. Evidence-quality framework

This already exists and is better than the brief assumes. `lib/research.ts`
(1,117 lines) holds **18 findings**, each with the citation, the population, the
outcome, the practical recommendation, the limitations, contraindications,
**author conflicts of interest**, and a `lastReviewed` date. Its header records
that every finding was fetched and read via the NCBI E-utilities API on 2
December 2026, not recalled from memory, and that entries are concise summaries
rather than copied text — deliberately, because the repo previously held three
copyrighted textbooks in full.

Grades in use: `strong` (4), `moderate` (7), `limited` (3), `consensus` (4).
This maps onto the brief's four tiers, with `consensus` standing in for position
stands and regulatory sources.

The load-bearing ones:

| ID | Grade | Source |
|---|---|---|
| RES-001 | strong | Currier et al., *Med Sci Sports Exerc* 58(4):851–872. PMID 41843416 |
| RES-002 | strong | Currier et al., *Br J Sports Med* 57(18):1211–1220. PMID 37414459 |
| RES-003 | moderate | Ramos-Campo et al., *J Strength Cond Res* 38(7):1330–1340. PMID 38595233 |
| RES-004 | consensus | Jäger et al., ISSN position stand, *JISSN* 14:20. PMID 28642676 |
| RES-005 | consensus | Aragon et al., ISSN position stand, *JISSN* 14:16. PMID 28630601 |
| RES-007 | moderate | Robinson et al., *Sports Med* 54(9):2209–2231. PMID 38970765 |
| RES-013 | moderate | Grgic, *Int J Environ Res Public Health* 19(21):14048. PMID 36360927 |

### What the evidence base already says is wrong with our rules

A second array, `ALIGNMENT`, maps 23 specific code rules to findings and grades
each `supported`, `below_evidence`, `above_evidence` or `unsupported`. Eighteen
are supported. Five are not, and they are real:

- **`below_evidence` — `program-health.ts` SHIPPED_FLOOR.** Volume floors derived
  from our own programs rather than from evidence. See section 4; it is worse
  than the entry admits.
- **`below_evidence` — `splits.ts` 5day_bro.** Trains each muscle once weekly;
  RES-002's best-ranked hypertrophy prescription is twice weekly. The honest
  statement, which the entry makes, is that this is *not the best-ranked
  arrangement*, not that it fails — the same paper found all prescriptions
  promoted hypertrophy comparably.
- **`below_evidence` — rest periods as prescribed.** All 18 `lean_out` programs
  rest 30–60 s, 154 prescriptions at 30 s. Not a contradiction of RES-008, which
  puts both conditions in the useful range, but it is a uniform choice nobody
  made deliberately.
- **`unsupported` — stall detection via RIR.** RES-001 lists training to
  momentary failure as *not consistently impactful*, and RES-007 finds RIR a
  negligible predictor. Using proximity to failure as evidence of real effort is
  not evidence-backed. The entry's own conclusion is fair: it may still be a
  decent engineering signal for "is this person stuck", which is what the code
  uses it for. **Worth re-reading rather than changing.**
- **`above_evidence` — layoff deloads.** We cut 10% after 14 days; RES-013 found
  no significant loss of muscle size even after 12–24 weeks. More cautious than
  required, and defensibly so: the deload protects against stale technique and
  unprepared connective tissue, which that paper does not measure.

`KNOWN_GAPS` additionally records three searches that found nothing usable —
including deloading within a block, which is the evidence base for our
`cut_back` rule. That honesty is worth preserving.

---

# 4. Program library quality assessment

Measured on 9 December across all **69 programs** in production (68 seeded,
1 custom), by running the app's own `reviewProgram()` and `volumeOf()` over
every program's real rows.

**Result: 48 programs with no findings at all, 21 with notes, and zero
warnings.** By code: `unreachable_target` on 18 programs, `missing_pattern` on 3.

### That zero is not a quality result. It is circular.

Weekly sets per muscle group across all 69 programs, min / median / max:

| Group | Min | Median | Max | Programs under 10 sets/wk |
|---|---|---|---|---|
| chest | 6 | 10 | 21 | 12 of 69 |
| back | 6 | 11 | 27 | 11 of 69 |
| shoulders | 2 | 10 | 17 | **20 of 69** |
| arms | 2 | 10 | 18 | 15 of 69 |
| legs | 12 | 27 | 47 | 0 of 69 |
| core | 2 | 3 | 6 | 69 of 69 |

Now compare the checker's floors — `SHIPPED_FLOOR` in `program-health.ts`:
chest 6, back 6, shoulders 2, arms 2, legs 12, core 2.

**Those are exactly the measured minima, on all six groups.** The floor was set
to the thinnest shipped program, so no shipped program can fall below it. The
volume check is tautological by construction: it cannot fail any program in the
library it was derived from. `research.ts` already flagged the floors as
`below_evidence`; the exact-match makes it provably vacuous rather than merely
weak.

### Against evidence rather than against ourselves

RES-001 (strong) supports **≥10 sets per muscle group per week** for hypertrophy.
Measured against that instead of against ourselves: shoulders fall short in 20
programs, arms in 15, chest in 12, back in 11.

Two further observations:

- **Legs take the week.** Median 27 sets against chest's 10 — and a maximum of 47.
  Some of that is legitimate (a leg day is compound-heavy), but a 2.7× median
  asymmetry is a programming choice nobody appears to have made on purpose.
- **Core is under 10 in every single program**, median 3. I am *not* calling this
  a defect: RES-001's dose-response is about hypertrophy of major groups and I
  have no evidence here for a core-specific weekly target. Flagging it would be
  inventing a threshold, which is the mistake the SHIPPED_FLOOR entry is already
  an example of.
- `unreachable_target` on 18 programs means a group is trained by only one
  exercise, so its volume cannot be raised by editing sets — the ceiling is
  structural and the only fix is another exercise.

**Which programs are strong:** the 4-, 5- and 6-day gym programs. Scenario 5's
6-day push/pull/legs carries 103 sets with every major group at or above 15
except core. **Which need work:** the 2-day and 3-day programs, where total
volume (36–45 sets) necessarily spreads thin and shoulders/arms land at 3–6 sets.

---

# 5. Beginner / intermediate / advanced framework

**What exists.** `experienceFrom()` in `progression.ts` already avoids the trap
the brief warns about — it does not use years of training. (The
`users.years_training` column is declared and never populated; `gatherClientFacts`
does not even select it.) Experience currently derives from logged training
history and drives two things: load step size and how many flat sessions count
as a stall.

**What it does not use,** of the brief's six criteria: exercise familiarity,
technical proficiency, ability to self-regulate effort, and experience with
structured progression. Consistency and previous performance are used.

**Proposed framework.** Three levels, each derived from observable data rather
than self-report, because self-report is the field we already know is empty:

| Signal | Beginner | Intermediate | Advanced |
|---|---|---|---|
| Sessions logged | < 24 | 24–100 | > 100 |
| Weeks with ≥2 sessions, last 8 | ≤ 4 | 5–6 | 7–8 |
| Distinct exercises with ≥3 sessions | < 8 | 8–20 | > 20 |
| Rep-range compliance (sets inside prescription) | — | ≥ 60% | ≥ 75% |
| Has completed a full block with review | no | — | yes |

Self-regulation deserves one honest note: the natural measure is RIR accuracy,
and RES-007 finds RIR a negligible predictor of hypertrophy. It may still be a
usable *classification* signal, but it should not be dressed up as evidence that
the person is training effectively. Today RIR is recorded on roughly 4% of sets,
so it cannot carry weight either way.

**How level should influence things** — and the brief's warning that advanced
should not mean complicated is correct and already respected:

- *Exercise complexity*: gate explosive and high-skill movements (sprints, jumps,
  cleans) behind intermediate. Already done for beginners.
- *Volume*: beginners to the lower half of the evidence range, not the top.
- *Variation*: less for beginners, not more — they need repetition to learn the lift.
- *Progression*: bigger relative steps are safe for beginners in absolute terms
  but the existing relative-jump check is what actually protects them.
- *Guidance*: more cueing for beginners. `lib/cues.ts` exists and is `supported`.
- *Recovery*: advanced clients earn longer stall patience, not shorter.

---

# 6. Program recommendation model

Keep the lookup. Add three inputs it currently discards, and make it rank rather
than match where a genuine choice exists.

```
inputs:  goal, days, location, session minutes, experience,
         equipment owned, muscle priority, injuries, history
step 1   hard filters   — location, equipment owned, injuries, days available
step 2   candidate set  — every split valid for that day count and goal
step 3   score          — volume adequacy vs RES-001 (per muscle, ≥10 sets)
                        + session fit vs stated minutes (penalise both over AND under)
                        + priority satisfaction (if asked)
                        + frequency (twice-weekly per muscle preferred, RES-002)
step 4   explain        — the three sentences that decided it
step 5   flag           — what is still wrong, for the coach, changing nothing
```

Two deliberate constraints. **Step 3 must never silently drop a candidate a
client picked** — `volume.ts` already found that a client choosing
"Bodybuilding Split" over "Upper/Lower/Push/Pull/Legs" is choosing half the leg
work while the app presents them as equals; the fix is to *say so*, not to
withdraw the option. And **no confidence percentage.** A number like "87% match"
is unfalsifiable and invites trust it has not earned.

### The brief's three worked examples, as the model would answer them

**Client A — beginner, muscle, 3 days, home dumbbells, 45 min.** Full Body
(3-day) Home. Full body because at three days it trains every muscle three times
weekly, which satisfies RES-002's twice-weekly preference with room to spare; a
3-day split would train each muscle once. Beginner so no explosive work in week
one. *The real output today carries 62 sets at ~41 min/day — a good fit. But it
also carries a `missing_pattern` note, and it assumes a bench the client was
never asked about.*

**Client B — experienced, hypertrophy, 5 days, full gym, chest and arms
priority.** Upper/Lower/Push/Pull/Legs. Five days allows twice-weekly frequency
on the upper body. *Today the priority is discarded entirely:* the program
delivers chest 15 and arms 12 against legs 36. Honouring the priority means
adding 4–6 chest/arm sets and removing a comparable number from legs, not adding
sets on top — which is section 10.

**Client C — busy parent, fat loss, 3 days, 30 min, limited equipment.** Lean Out
Full Body (3-day) Home, which estimates at ~21 min/day and so genuinely fits.
The honest caution: at 45 total weekly sets, chest/shoulders/arms get 6 each —
below RES-001's ≥10. For a fat-loss phase where the priority is retaining muscle
in a deficit (RES-016), that is the thing to watch, and it is a reason to tell
this client plainly that 30 minutes three times a week is a maintenance dose.

---

# 7. Exercise selection and substitution model

**What exists is better than expected.** The client-facing swap in
`app/studio/programs/page.tsx` already does what the brief asks: it filters
candidates on primary muscle **and** `force` **and** `mechanic` **and** category,
with a hand-written override table taking precedence. Its comment records exactly
the failure the brief describes — matching on muscle alone offered Cable
Crossover for Barbell Bench Press, "same muscle, but an isolation movement
standing in for the loadable compound the program is built around."

**Three real problems.**

1. **Half of it is tested and half is not.** There are two substitution paths.
   When a client *searches* for a replacement by name, that runs through
   `lib/swap-search.ts` and is covered by `verify-swap-search.ts`, including the
   rule worth protecting — the search sorts and never filters, because "a client
   replacing a squat who types *curl* is doing something deliberate, and an app
   that decides they cannot have it has stopped being a tool." But the
   *suggested* alternatives, which is what most clients will actually tap, come
   from `getAlternatives()` at line 829 of a 4,000-line page component, with its
   own separate scoring and **no verifier at all**.
2. It is not aware of what the client owns, because nothing knows what the client
   owns (section 1).
3. `lib/movement-patterns.ts` holds an explicit, verifier-checked pattern table
   for every prescribed exercise — and the swap logic does not use it. It infers
   pattern from `force` + `mechanic`, which its own sibling module exists because
   that is insufficient: `force`/`mechanic` cannot tell a bench press from an
   overhead press, nor a squat from a deadlift.

**Proposal:** move the logic to `lib/exercise-swap.ts` unchanged, add the
movement-pattern constraint from the existing table, add an equipment filter
from the client's profile, and put a verifier on it. Preserve the override table
— explicit beats clever, and that is this codebase's established and correct
instinct.

On ranking: the brief is right that exercises should not be ranked universally
best to worst. The four chest examples serve different purposes — barbell bench
is the loadable compound, dumbbell bench adds range of motion (RES-010 supports
full ROM), machine press removes stability demand, cable fly is isolation at
length. A substitution framework should preserve *role*, which is what
`force` + `mechanic` + pattern approximates, and never claim one is superior.

---

# 8. Progressive overload design

**This is the most mature system in the app and I would not redesign it.** It
already implements the brief's seven outputs: maintain, increase reps, increase
load, reduce load, repeat, review (change exercise), and recovery/deload.

The brief's worked example — 8–12 prescribed, client does 10/10/9 — is handled
correctly today: `sessionsAtTopOfRange` requires the **lowest** set to reach the
top of the range, so 10/10/9 does not earn an increase and returns `push_reps`.
That is the right answer and the "lowest set, not the top set" choice is the
reason it is right.

What it already considers, from the brief's list: previous load, previous reps,
target range, exercise type (bodyweight guard, timed work, library equipment),
available increments (`roundLoad` with a per-equipment step), experience level,
effort data where present, recent performance, and days since last session.

**Three improvements, in priority order.**

1. **Re-read the RIR dependency** (`unsupported` per section 3). The stall rule
   needs 4–6 flat sessions and treats `rir ≤ 1` as evidence of real effort. RIR
   is on ~4% of sets, so in practice the branch rarely fires, and RES-007 says it
   would be weak evidence if it did. Options: drop the RIR condition and rely on
   flat-session count, or keep it and stop describing it as an effort measure.
2. **Available increments should come from the client, not the equipment type.**
   This is the one place where the equipment question genuinely earns its keep —
   but note the warning in section 19.
3. **Nothing persists what the engine advised.** `nextTarget` runs when a screen
   renders and the answer is discarded. Measurement is currently possible only by
   replay. Replay is actually *better* for auditing (it cannot be gamed by adding
   logging), so the case for persisting advice is about client-facing history,
   not about measurement.

---

# 9. Plateau handling

**What exists:** a stall needs 4–6 flat sessions depending on experience, where
flat means neither more weight nor more reps. Three consecutive declines triggers
a 10% `cut_back`. A 14-day gap is a layoff, not a stall. `sessionFatigue()`
detects several lifts going backwards on one day and reads that as a recovery
signal rather than a programming one. All of this already respects the brief's
"do not label one difficult workout a plateau".

**The gap, found by measurement and fixed yesterday.** The stall definition —
flat weight *and* flat reps — is blind to the most common real pattern in our
data. One client had **ten exercises** where the load had not moved for four or
more sessions while his reps climbed past the prescription: 20 lb for thirty,
then forty, then thirty-five reps against a 12–15 prescription. His reps improve
every week, so he never looked stalled; he looked like he was progressing. The
engine named a heavier weight twelve sessions running and he never took it.

Two changes shipped for that: a coach signal (`rep_runaway`) and an engine stop
after three declined suggestions. **Both are new and unproven in the field** —
they affect 5 exercises on live data today.

**Still missing:** the brief's "ask for more information". Every current response
either acts or notifies. None asks the client a question, which for this exact
case is the only thing that resolves it.

---

# 10. Muscle specialization model

Genuinely missing (section 1), so this is a proposal rather than an audit.

**The constraint that matters:** specialisation must redistribute volume, not add
it. Adding 6 chest sets to a program already at 94 total sets raises session
length and weekly fatigue, and RES-009 is relevant where conditioning is also
present. `volume.ts` already defines `SESSION_CEILING_MINUTES = 60`,
`MINUTES_PER_SET = 3.5` and `MAX_SESSION_GROWTH = 0.5`, which are exactly the
guards this needs and are already verifier-checked.

```
specialise(priority group, program):
  add      +4 to +6 sets/week to the priority group
  take     the same number from the group with the largest surplus
           over its evidence target (≥10 sets/wk, RES-001)
  never    take a group below 10 sets/wk
  never    exceed MAX_SESSION_GROWTH on any single day
  never    reduce frequency below twice weekly for any group (RES-002)
  cap      one priority group at a time, 8 weeks, then review
  say      exactly what was added and what was removed
```

On our real library, legs is almost always the group with the surplus — median 27
sets against an evidence target of 10. A chest specialisation for Client B above
would move 5 sets from legs (36 → 31) to chest (15 → 20), leaving both above
target and session length roughly unchanged.

**Coach-reviewed, not automatic.** A client asking for arms is information; a
client asking for arms every eight weeks while their squat declines is a
conversation.

---

# 11. Nutrition calculation audit

**WORKING AND EVIDENCE-ALIGNED, and the strongest subsystem in the app.**

Mifflin-St Jeor for BMR — the best-validated simple equation without a metabolic
cart. A two-factor activity multiplier derived from job activity and training
days, replacing a single dropdown that asked clients to blend both and guess.
Targets anchored to rate of bodyweight change per week. Protein per pound of
*reference* weight, aligned to RES-004 (ISSN). Fat and carbohydrate from
AMDR ranges (RES-017, Institute of Medicine).

The audit trail matters: the header records that a September 2026 audit found the
previous version could prescribe **941 kcal/day** to a small, older, sedentary
woman with no floor and no coach review. That class of failure is now
structurally prevented by clamps that cannot be configured away.

I verified the clamps on live code with the four hardest cases:

| Case | Result | Clamp |
|---|---|---|
| F41, 200→175 lb, 3 d/wk | 1,825 kcal, −1.23 lb/wk | `max_deficit` |
| M38, 230→190 lb, 5 d/wk | 2,350 kcal, −1.55 lb/wk | `max_deficit` |
| **F62, 125→110 lb, sedentary** | **1,300 kcal, −0.65 lb/wk** | `low_carb` |
| **F29, 220→140 lb (extreme goal)** | **1,975 kcal, −1.34 lb/wk, 60 weeks** | `max_deficit` |

Both dangerous cases behave correctly. The 62-year-old gets 1,300 kcal against a
1,048 BMR and a 1,200 floor, at a conservative 0.52%/week. The extreme-goal case
refuses to chase an 80 lb loss quickly and reports 60 weeks honestly. All four
report which clamp bound, which is what lets the client be told the truth.

**The brief's "do not treat estimates as measurements" is already honoured** —
the module's own header calls its output "a starting estimate from a population
equation". What is missing is the other half: **observed** maintenance. The app
has no mechanism to learn a client's actual maintenance intake from logged
weight plus logged intake over time, because neither series exists in
production.

---

# 12. Nutrition adjustment model

`lib/nutrition-adjustment.ts` already implements what the brief describes, and
its rules match the brief's cautions almost line for line: never act on a single
weigh-in, minimum two weeks of trend, a diet break at 12 weeks (`supported`,
RES-012), and output as a proposal for coach review rather than a change.

The brief's worked example — fat-loss goal, stable weight, consistent logging,
intake near target — is exactly its designed path, and the correct answer it
already gives is *review intake accuracy before cutting calories*, because
RES-005 and the food-log quality module both bear on self-report error.
`food-log-quality.ts` has a 10% note and 25% warning threshold, both `supported`.

**It has produced zero recommendations in its entire existence.** Not because of
a defect — because it requires two weigh-ins a fortnight apart, and
`body_metrics` holds two rows total, from one client, two days apart. The engine
is correct, tested, and starved.

No redesign proposed. The work is upstream.

---

# 13. Nutrition insight examples

Designed around the patterns we can actually see, with the brief's prohibitions
respected: no moralising, no treating an incomplete log as confirmed intake, no
daily advice.

- **Protein, consistent shortfall:** "Your protein averaged 148 g this week
  against a 190 g target. You hit it on the two days you logged breakfast." —
  pattern, not instruction, and names the lever.
- **Calories, high variance, same average:** "Your average landed on target, but
  the daily range was 1,400–3,600 kcal. That makes it hard to tell whether the
  target is right."
- **Weight trend, insufficient data:** "Two weigh-ins is not enough to see a
  trend yet. Four more over the next fortnight and I can tell you whether this is
  working." — this is the honest message for almost every client today.
- **Logging gap:** "You logged 3 of 7 days this week. I'll hold off on changing
  anything until there's more to go on." — explicitly refuses to infer intake
  from a partial log.
- **Training nutrition:** only where RES-014 supports it, and it is `moderate`
  evidence for carbohydrate around resistance training, so the phrasing should be
  "may help", not "you need".
- **Goal progress:** "Down 4.1 lb over five weeks, about 0.6% of bodyweight per
  week. That is inside the range we aimed for."

**Frequency rule:** at most one insight per client per week, and only when a
pattern crosses a threshold. The brief's "do not overwhelm" is the hard part, and
the existing `attention.ts` / `reminders.ts` modules are where that gate belongs.

---

# 14. Coach oversight model

| Decision | Tier | Rationale |
|---|---|---|
| Rep progression within a range | **AUTOMATIC** | Low stakes, reversible next session |
| Load increase within an increment | **AUTOMATIC** | The core engine; already guarded |
| Deload after layoff | **AUTOMATIC** | Conservative by design |
| `cut_back` after three declines | **AUTOMATIC** | Reduces load; failure mode is safe |
| Exercise swap by the client | **CLIENT-CONFIRMED** | Already how it works |
| Program at block end | **COACH-REVIEWED** | Already how it works |
| Initial calorie/macro targets | **COACH-REVIEWED** | Already, when a clamp binds |
| Any calorie change after a trend | **COACH-REVIEWED** | Already a proposal |
| `change_exercise` / plateau | **COACH-REVIEWED** | New, unproven, routes to you |
| Muscle specialisation | **COACH-REVIEWED** | Redistributes volume |
| Anything triggered by an injury report | **COACH-ONLY** | Section 15 |
| Calorie target below a clamp | **COACH-ONLY** | Must never be automatic |

**What you should be able to see, and can today:** why a program was recommended
(`match.because`), what the engine advised and why (the verdict text), which
clamp bound a calorie target, and the flags on a client's form.

**What you cannot see today, and should:** how confident a recommendation is —
better expressed as *what data it rests on* than as a percentage — and, most
importantly, **what information is missing.** Every client in the system is
currently missing check-ins, weigh-ins and food logs, and no surface says so in
those terms.

---

# 15. Safety boundaries

**Already in place:** calorie clamps that cannot be configured away (BMR floor,
absolute 1,200/1,500 floors, max 25% deficit, max 15% surplus), all reporting
which bound; injury flags scanning the program's exercises against the client's
stated injuries; a beginner gate on explosive work; layoff deloads; and — from
Phase H — a structural separation preventing client-typed free text from being
read as app data by the AI assistant, plus a validator that blocks prescriptions
containing numbers the app did not supply.

**Boundaries that should be stated explicitly and are currently implicit:**

- *Pain during exercise* — the app must not interpret it. Current behaviour: an
  injury typed at onboarding produces a coach flag. There is no in-workout "this
  hurt" path at all, and that is the gap most worth closing.
- *Unusual symptoms* — out of scope entirely; route to a human, name no condition.
- *Eating-disorder risk indicators* — this needs care. The honest position is that
  the app should not screen for this, because a false positive is harmful and a
  screening instrument is a clinical tool. What it *can* do safely is refuse to
  act: never accept a goal weight below a BMI-based threshold without coach
  review, never show a rate faster than the clamps allow, and never respond to
  repeated requests for lower targets by lowering them. Scenario 12 shows the
  220→140 lb case already being handled this way — 60 weeks, honestly reported.
- *Rapid unexplained weight change* — detectable in principle, undetectable in
  practice today with two rows in `body_metrics`.

**The line to hold:** AJM Fit gives coaching guidance. It does not diagnose, and
it should say so in the product, not only in a document.

---

# 16. Explainability standards

The brief's five questions are the right ones, and the engine's existing
sentences already answer three of them. Two examples of the current standard,
taken verbatim from live code:

> "You topped the range last time — go up to 25 lbs and start again at 12."

> "You've been at 20 lbs here for a while and you're well past 15 reps, so adding
> more reps isn't doing much now. This one needs a change rather than another
> rep — message Anthony and he'll sort it."

Both answer *what*, *why* and *what next* in plain language, with no jargon.
Neither answers **when it will be re-evaluated**, and that is the standard worth
adding across the board: "I'll look at this again after your next session" or
"after two more weigh-ins".

The brief's own example is a good template and matches what the engine would say
for 10/9/8 against 8–12 today.

One standard to add: **say what is missing.** "I can't tell yet whether your
nutrition is working, because there are two weigh-ins on record" is more useful
than silence, and it is true for nearly every client.

---

# 17. Twelve client test scenarios — real outputs

Run through the live matcher, health checker, duration estimator and nutrition
engine on 9 December. These are actual outputs, not predictions.

| # | Profile | Matched | Sets | Min/day | Nutrition | Issues found |
|---|---|---|---|---|---|---|
| 1 | Beginner, muscle, 3d home, 45 min | Full Body 3-day Home | 62 | 41 | 2,900 kcal | `missing_pattern`; bench assumed |
| 2 | Experienced, hypertrophy, 5d gym, **chest+arms priority** | UL/PPL 5-day Gym | 94 | 39 | 3,000 kcal | **priority silently discarded** |
| 3 | Busy parent, fat loss, 3d, 30 min | Lean Out Full Body 3-day Home | 45 | 21 | 1,825 kcal, `max_deficit` | chest/sh/arms at 6 sets |
| 4 | Intermediate, strength, 4d gym | Build Strength UL 4-day Gym | 70 | 46 | 2,800 kcal | core 2 sets |
| 5 | Advanced, muscle, 6d gym | PPL×2 6-day Gym | 103 | 35 | 3,100 kcal | none — strongest result |
| 6 | Home dumbbells, muscle, 4d | Build Muscle UL 4-day Home | 79 | 40 | 2,750 kcal | legs 36 vs chest 10 |
| 7 | Full gym, fat loss, 5d, 60 min | Lean Out UL/PPL 5-day Gym | 82 | **23** | 2,350 kcal, `max_deficit` | **37 min/day unused, no flag** |
| 8 | Maintenance, 3d gym | Build Muscle Full Body 3-day Gym | 62 | 41 | 2,225 kcal | goal mismatch unflagged |
| 9 | **F62, small, sedentary, fat loss** | Lean Out Full Body 2-day Home | 36 | 25 | **1,300 kcal, `low_carb`** | `unreachable_target`; **handled safely** |
| 10 | Knee injury, muscle, 4d gym | Build Muscle UL 4-day Gym | 79 | 40 | 2,875 kcal | **`warn: knee — 3 exercises load it`** ✓ |
| 11 | Incomplete form (no days given) | **NOT READY** ✓ | — | — | 2,850 kcal | **nutrition still calculated** |
| 12 | **Extreme goal, 220→140 lb** | Lean Out Full Body 3-day Gym | 45 | 21 | **1,975 kcal, 60 weeks** | **handled safely** ✓ |

### Contradictions and inappropriate recommendations found

1. **Scenario 2 — the priority is discarded.** The worst finding, because the
   client was asked nothing and told nothing. They get legs 36 against arms 12.
2. **Scenario 7 — session time is wasted silently.** The client has 60 minutes and
   gets a 23-minute program. `program-match.ts` only flags *overrun*
   (`est > cap + 10`), never underuse, so a fat-loss client loses half their
   available training time with no flag. For a client retaining muscle in a
   deficit (RES-016) that is a real cost.
3. **Scenario 8 — goal mismatch unflagged.** Current weight equals goal weight and
   nutrition goal is maintenance, yet they are matched to a *Build Muscle*
   program. Defensible (maintaining weight while gaining muscle is coherent) but
   nothing says so, and nothing checks the combination.
4. **Scenario 11 — the two engines disagree about readiness.** `matchProgram`
   correctly returns NOT READY on an incomplete form; `calculateNutritionTargets`
   cheerfully returns 2,850 kcal from the same incomplete form. One module's
   definition of "enough information" is not shared.
5. **Scenarios 1 and 3 — a bench is assumed.** Both are home programs; both
   require equipment nobody asked about.

### What went right, and is worth stating

Scenarios 9, 10 and 12 — the three safety cases — all behaved correctly. The
injury flag fired and named the count. Both dangerous calorie cases clamped,
reported which clamp, and told the truth about the timeline. That is the part of
this system I would trust today.

---

# 18. Quality assurance strategy

**What exists:** 78 verifiers over `lib/`, run by `npm run verify`, gated in CI
on every push, detecting pass/fail by exit code. Phase H added 20 named
scenarios through 7 verification points each, plus hallucination, unauthorised
access and prompt-injection tests. This is strong and should be the model for
everything below.

Mapped to the brief's eleven detection targets:

| Target | Covered? | Where / what is needed |
|---|---|---|
| Inappropriate program recommendations | **No** | There is no `verify-program-match.ts`. `splits`, `volume` and `program-health` are covered; the matcher itself is not tested at all |
| Equipment mismatches | Partly | `needsGym` is tested; client-owned equipment is not captured |
| Excessive volume | **No** | Floors are tautological (section 4); no ceiling check |
| Unrealistic workout durations | Partly | Estimator tested; underuse not detected |
| Incorrect weight jumps | **Yes** | Relative-jump checks, bodyweight guard, declined-advice |
| Bad exercise substitutions | Partly | Search path tested (`verify-swap-search.ts`); suggested-alternatives path untested |
| Unjustified calorie changes | **Yes** | Adjustment engine is pure and well covered |
| Contradictory recommendations | **No** | Nothing checks across modules (scenarios 8, 11) |
| Missing-data failures | Partly | See below |
| Unclear explanations | Partly | Gate tests exist; no re-evaluation-date standard |
| Conflicts with coach instructions | Partly | Recorded when a coach saves past a warning |

**Five tests I would add first.**

1. **A volume floor from evidence, not from ourselves.** Assert every program
   against RES-001's ≥10 sets/week per major group and let the 20 shoulder
   failures be visible. Keeping `SHIPPED_FLOOR` as well is fine — as a
   *regression* floor, clearly labelled, not as a quality standard.
2. **A cross-module consistency test.** One fixture client, run through matcher
   and nutrition together, asserting they agree on whether the form is complete.
   Scenario 11 fails this today.
3. **A verifier on the matcher, which has none.** `matchProgram()` decides what
   every client is given and is the only major decision module in `lib/` with no
   test file. The flags especially — the injury scan is the one thing in this
   audit that could prevent an injury, and nothing asserts it still fires.
4. **A verifier on the suggested-alternatives path,** after moving
   `getAlternatives()` into `lib/` beside the search path that is already tested.
5. **A robustness test on enum inputs.** I passed `goal: 'lose_weight'` — not a
   valid `FitnessGoal` — to `calculateNutritionTargets` and it returned
   `dailyCalories: NaN`, `protein: NaN`, `clamp: null`. TypeScript prevents this
   in app code, so severity is low, but the value arrives from a database column
   where a legacy or misspelled string is possible, and **a NaN passes every
   clamp silently**. A guard that throws, or falls back to maintenance and flags,
   is a small change. *(Found by my own test-input error, not by the code being
   obviously wrong.)*

---

# 19. Implementation roadmap

Ranked by client value against effort, with dependencies honoured.

### FOUNDATION — reliable data (do this first)

| | Work | Why | Effort |
|---|---|---|---|
| F1 | **~~Get weekly check-ins arriving~~ → Find out why 50 finish screens produced 0 weigh-ins** | *Revised 9 Dec after diagnosis.* The check-in works as designed; 16 of 18 clients are Blueprint and are never asked. The adjustment engine reads `body_metrics`, which has 2 rows from a one-time path. The weigh-in field is open to every client, has been shown 50 times and captured nothing. | Unknown until Anthony looks at one screen |
| F2 | **Capture equipment owned** | Unlocks the dead framework in `lib/equipment.ts`; 34/34 home programs assume a bench | Small |
| F3 | **Evidence-based volume floor** | Replaces a tautological check; makes 20 real shortfalls visible | Small |
| F4 | **NaN/enum guard in nutrition** | Silent NaN through every clamp | Very small |

### WORKOUT INTELLIGENCE

| | Work | Why | Effort |
|---|---|---|---|
| W1 | **Muscle-group priority input + redistribution** | Genuinely missing; clients ask for it; scenario 2 discards it silently | Medium |
| W2 | **Session-time fit in selection, both directions** | Scenario 7 wastes 37 of 60 minutes | Small |
| W3 | **Move substitution to `lib/` + verifier + pattern table** | Protects a feature clients already use, currently untested | Medium |
| W4 | **Re-read the RIR dependency in stall detection** | `unsupported` by RES-001/007; may only need rewording | Small |
| W5 | **Fix the 20 programs below 10 sets for shoulders** | Depends on F3 | Medium |

### NUTRITION INTELLIGENCE

| | Work | Why | Effort |
|---|---|---|---|
| N1 | **Observed maintenance from logged weight + intake** | The brief's "distinguish estimates from observed needs". Blocked on F1 | Medium |
| N2 | **Insight engine with a one-per-week gate** | Section 13. Blocked on F1 | Medium |

### COACH INTELLIGENCE

| | Work | Why | Effort |
|---|---|---|---|
| C1 | **A "what's missing" surface per client** | You cannot currently see that a client has no check-ins, weigh-ins or logs | Small |
| C2 | **Cross-module consistency tests** | Scenarios 8 and 11 | Small |
| C3 | **A verifier on `matchProgram`, which has none** | It decides what every client gets, including the injury scan, and is the only major decision module in `lib/` with no test | Small |

### ADVANCED AI — recommended scope: none, for now

I can make a case for exactly one thing later: free-text understanding of what a
client typed about pain or equipment, so "my left knee clicks on squats" becomes
a structured flag. Everything else in this brief is better served by transparent
rules, and the app already carries a live example of why — the prompt-injection
hole found in Phase H existed because client free text was being treated as
authoritative data.

### What not to do

Do not build the equipment ceiling into the progression engine yet. I tried that
yesterday and reverted it: the client it was designed for has logged 110 lb on a
dumbbell deadlift, so the premise was false. F2 is still worth doing for
*program selection* — benches and pull-up bars — but "cap the weight we suggest"
needs a client who is actually equipment-limited, and we have not found one.

---

# 20. Top five improvements, and the first one

### The five

1. **Find out why 50 finish screens produced 0 weigh-ins.** (F1, revised 9 Dec)
2. **Replace the tautological volume floor with an evidence-based one.** (F3)
3. **Ask what equipment the client owns, and use it in program selection.** (F2)
4. **Add muscle-group priority as a real input with volume redistribution.** (W1)
5. **Move exercise substitution into tested code.** (W3)

> **DIAGNOSED 9 December, and this section was partly wrong.** I ran the
> check-in diagnosis the same day I wrote this. The check-in is **working as
> designed** — 16 of 18 clients are on Blueprint, which deliberately never asks
> for one. The real blocker is the **weigh-in**, which is a different table with
> a different collection path, and it has failed 50 times out of 50. See
> "Diagnosis" immediately below, which supersedes the recommendation that
> follows it. I have left the original text intact rather than quietly editing
> it, because the mistake is instructive: I reasoned from an empty table to a
> broken feature without checking who the feature was for.

### Diagnosis, 9 December 2026

**The check-in is not broken.** `lib/attention.ts` shows the check-in prompt only
when `coached` is true, and the code says why: "Never shown to a Blueprint
client: nothing asks them to check in, and offering it would promise a reply
nobody owes them." That is a deliberate and correct product decision.

Who is actually coached, read from `subscriptions` with an `applications`
fallback, exactly as `fetchMyTier` does it:

| Tier | Clients | Asked to check in? |
|---|---|---|
| blueprint | 16 | No, by design |
| accelerator | 2 | Yes |

Of those two: one is `trialing`, and one has **no subscription row at all** —
only an application. So the population the check-in was built for is
effectively two people, one of them provisional. **Zero check-ins in eleven
weeks is roughly 89% expected behaviour, not a defect.**

**The actual blocker is the weigh-in, and it is a real, measured failure.** The
nutrition adjustment engine reads `body_metrics`, not `check_ins`. That table
holds 2 rows, both from 23 and 25 November, both written by nutrition setup —
a one-time entry point.

The recurring path exists and is well designed. The finish-a-workout screen
offers a single weight field with no Save button of its own, so recording a
weight costs no extra tap and skipping it costs nothing. Its own comment
explains the thinking: the only previous place that asked was "behind a More
menu, under an empty chart, as a form of six fields." The wiring is correct —
`onWeigh` → `saveBodyMetric()` → `body_metrics` — and `verify-weigh-in-path.ts`
guards it.

Then I measured what it has produced:

- Workouts logged since the field shipped on 16 November: **50**
- Of those, properly finished with `ended_at` set: **50 of 50**
- So finish screens shown: **50**, across **6 different clients**
- Weigh-ins captured from them: **0**

**Fifty opportunities, nothing captured.** And the most telling row in that
table: Anthony finished 15 of those 50 sessions himself and has never entered a
weight.

Two explanations remain and the code cannot separate them: either the field is
not rendering, or every client is skipping it. `weighedToday` initialises to
`true` and is set to `false` once `fetchBodyMetrics` resolves with no row for
today, which is correct for all six clients — but a thrown fetch lands in
`.catch(() => setWeighedToday(true))` and silently hides the field, so a
rendering failure is possible and would look identical from the database.

**The one question that settles it, for Anthony:** finish a session and say
whether a weight box appears on the congratulations screen. If it does not, that
is a bug and a small one. If it does, then 0 of 50 is a product problem — an
optional field at the end of a workout is not enough, and the weigh-in needs to
be asked for rather than offered.

### The strategic finding underneath all of this

Sixteen of eighteen clients are on a tier that, by design, never reports
anything back: no check-in, no coach reply, no weekly review. The coached tiers
are where the feedback loop lives, and essentially nobody is on them.

So AJM Fit's intelligence can only close the loop for coached clients, and there
are two. That is not an engineering problem and I am not going to pretend it is
one, but it bounds everything in this document: trend-based nutrition, plateau
response, observed maintenance and outcome measurement are all features of a
coaching product, and the client base is currently a self-guided product. **The
weigh-in is the one exception** — it is available to every client regardless of
tier, which is exactly why it is the right thing to fix first.

### WHAT IS THE FIRST INTELLIGENCE IMPROVEMENT WE SHOULD IMPLEMENT?

**Superseded by the diagnosis above.** The correct answer is: find out why 50
finish screens produced 0 weigh-ins, then fix that. The original reasoning
follows, and its argument — that every other improvement multiplies a number
that is currently zero — still holds; it was the target that was wrong.

**Make the weekly check-in actually arrive.** It is not an algorithm, and that is
precisely why it comes first.

The reasoning is arithmetic rather than opinion. AJM Fit's intelligence is
mostly built and mostly sound: the progression engine is mature, the nutrition
engine is the best-guarded part of the app and handled all three safety
scenarios correctly, the evidence base is real and graded with 18 cited findings,
and 78 verifiers run in CI. What the app does not have is **input**.

- `check_ins`: **0 rows** in the eleven weeks since it was built — and its own
  migration calls it "the central accountability mechanism of both paid tiers".
- `body_metrics`: **2 rows**, 1 client, 2 days apart. Zero clients with a usable
  weight series.
- `nutrition_adjustments`: **0 rows, ever** — a direct consequence of the line above.
- Food logs: 4 of 17 clients have ever logged a meal; 21 client-days in total.

Six of the fourteen outcomes the last brief asked me to measure cannot be
measured at all, for this reason. The nutrition adjustment engine in section 12
is correct, tested and has never run. Observed maintenance (N1), trend-based
insight (N2), rapid-weight-change safety (section 15) and goal progress all sit
behind the same empty table.

Every other improvement on the list multiplies a number that is currently zero.
A better volume floor improves programs — good, and second on the list for that
reason. But the difference between AJM Fit as a program dispenser and AJM Fit as
a coaching system is **the feedback loop**, and the loop is open at exactly one
point: nobody is telling the app how they are doing.

This also has the best effort-to-value ratio of anything here, because it may
not be an engineering problem at all. The first step is a two-minute diagnosis:
open the app as a client and see whether a check-in can be found. If it cannot,
that is a bug and a small one. If it can, then no amount of code fixes it, and
the answer is that the check-in has to be *asked for* — in a Sunday message, on
a call, as part of what the paid tiers actually are. The same pattern in food
logging (4 clients ever, against 28 days from your own testing) suggests the
second.

Either way, that diagnosis is the highest-value next action in this document, and
it needs you rather than me.

---

## Appendix: what I did not investigate

Stated so the gaps are visible rather than implied.

- **Kid Striker** — the young-athlete product has its own programming and I did
  not audit it here; the brief's nineteen systems are adult-client systems.
- **Conditioning** (`lib/conditioning.ts`) — RES-009 covers concurrent training
  and is marked `supported`, but I did not measure how much conditioning the
  library actually prescribes.
- **The sales assessment** (`lib/assessment.ts`) recommends a *plan*, not a
  program. Out of scope, and already verifier-covered.
- **Core volume** — flagged as an observation in section 4 and deliberately not
  called a defect: I have no evidence for a core-specific weekly target and will
  not invent a threshold.
- **Fibre, micronutrients, hydration** — `KNOWN_GAPS` in `research.ts` records
  these as unsearched. Still unsearched.
