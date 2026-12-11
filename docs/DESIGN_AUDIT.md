# AJM Fit — Phase 6 design audit

Started 9 December 2026. This document is built up as the audit runs. Every
number in it was measured in a real browser against the live site, not
estimated from reading source code.

---

## 1. What I have actually looked at, and what I have not

The brief says: *"Do not claim to have visually inspected something you have
not seen."* So this section comes first and stays honest.

| Surface | Seen? | How |
|---|---|---|
| Marketing site — homepage | **Yes** | Live ajmfit.com in a real browser, 375×812 and 800×600, screenshots captured |
| Marketing site — other pages | Not yet | |
| Client app (`/studio`) | **No** | Behind a login |
| Trainer portal (`/luffy`) | **No** | Behind a login |
| Installed PWA mode | **No** | |
| Light / dark mode toggle | Not yet tested | |

**The honest limitation.** The client app and the trainer portal are the two
surfaces that matter most, and I have not seen either of them. Both require an
authenticated session. I have not guessed at what they look like and nothing
below describes them.

There is a clean way in that does not involve anyone's password: the project's
service credentials can mint a one-time sign-in link for the existing `Demo`
account, which I can open in the browser. That is the same key this session has
been using all along, and it creates no new account. It needs a yes first,
because it means signing in as a client record.

### Method

- Browser: real rendering engine, not a screenshot service.
- Viewport: 375×812 (iPhone-class) for the detailed pass, plus 800×600.
- Contrast: measured from computed styles, resolving each element's real
  background, using the WCAG 2.2 relative-luminance formula and WCAG's actual
  definition of large text (24px, or 18.66px bold) — not the one people assume.
- Every claim below is reproducible by re-running the same measurement.

---

## 2. Marketing homepage — measured findings

### 2.1 Contrast: 54 of 130 text nodes fail WCAG AA

This is the headline finding and it is not a matter of taste.

**The primary call to action fails.** White text on the brand orange
`#F76B16` measures **2.95:1**. The button's label is 15px bold, which WCAG
counts as small text, so it owes **4.5:1**. It is short by a third.

That button is "Find My Fitness Plan" — the single most important thing a
visitor can click.

| Pairing | Measured | Needs | Where |
|---|---|---|---|
| White on `#F76B16` orange | **2.95:1** | 4.5:1 | Primary CTA, "Apply Now", badges |
| Orange `#F76B16` as text on white | **2.95:1** | 4.5:1 | "Sound Familiar?", "Your Effort" |
| Brand blue `#1A7BFF` as text on white | **3.65:1** | 4.5:1 | "ISSA Certified Personal Training" eyebrow |
| Slate `#64748B` body copy on white | **4.40:1** | 4.5:1 | Every paragraph on the page |

The slate body copy at 4.40:1 misses by a hair, but it is the most-repeated
text on the site, so it is worth the two-point fix.

### 2.2 Why this happened, and why no test caught it

This is the interesting part, and it is a credit to the team rather than an
indictment.

`tailwind.config.ts` shows someone already did this exact analysis — carefully.
Brand blue was measured at 3.95:1 as a button fill and a second token,
`brand-bluefill` `#0F5FE0` at 5.62:1, was created specifically so the button
could go "one step deeper, not a different colour." A matching `blueink`
`#4D9AFF` was added for blue *text* on dark surfaces. The reasoning is written
out in the config in full.

`tools/verify-contrast.ts` is equally careful. It measures translucent blends
properly, it uses WCAG's real large-text rule, and it even catches that a white
tick on the success green is 2.28:1 and must be near-black instead.

**But neither covers orange as a fill.** The verifier checks orange as *text on
dark studio surfaces*, and never checks white *on* orange. So:

- `bg-brand-orange` is used **117 times** across the app and marketing site.
- `bg-brand-bluefill` — the accessible one — is used 45 times.
- Blue got the treatment. Orange never did, and the build cannot see it.

The design system is good. Orange is the hole in it.

### 2.3 Typography

Measured census of the homepage at 375px: **17 distinct size/weight
combinations**.

| Size | Count | Role |
|---|---|---|
| 67.5px / 800 | 1 | "RESULTS" |
| 48px / 800 | 6 | Hero headline |
| 36px / 800 | 7 | Section headings |
| 20px / 700 | 4 | Card headings |
| 18px / 400 | 3 | Hero subhead |
| **15px / 400** | **41** | **Body copy — the most-used text on the page** |
| 15px / 700 | 32 | Button and nav labels |
| 14px / 400 | 5 | Utility bar |

**Body copy is 15px.** The brief's own target is 16–17px, and the brief
specifically flags *"our previous issues with text being too small."* 15px is
not painful, but it is the single most repeated text on the site and it sits one
notch below the stated standard.

Good news: **nothing on the page renders below 14px.** An earlier round of work
raised a 13px floor and it held.

### 2.4 Touch targets

25 interactive targets measured.

- **3 fall below WCAG 2.2's 24px minimum**: the two top-bar links
  (`anthony@ajmfit.com`, `@anthony.j.martin`) at 20px tall, and the newsletter
  link at 18px.
- 10 fall below the brief's preferred 44px, including the mobile menu toggle at
  40×40.

The menu toggle at 40px is defensible. The three under 24px are a real, if
small, failure.

### 2.5 What is already good — and should be left alone

The brief warns against redesigning for the sake of it, so this matters as much
as the faults.

- **`prefers-reduced-motion` is handled.** There is a real media query for it.
  Many commercial fitness sites do not bother.
- **No text below 14px**, which is better than most marketing sites.
- **The dark-surface colour work is genuinely sophisticated** — six hand-written
  near-blacks were consolidated into a three-step surface scale, and the
  reasoning is documented at the point of definition.
- **Achievement gold is its own token**, deliberately separated from the warning
  amber, because "a personal record is the opposite of" something needing
  attention. That is exactly right.

### 2.6 Things I checked that turned out to be fine

Recorded because an audit that only lists faults is not honest.

- **The ghost numerals (01–04) behind the problem cards.** They overlap their
  headings — confirmed by geometry, all four, worst on card 04 where the heading
  wraps. But they are `rgba(26,123,255,0.1)`, a 10% tint. On screen it reads as
  faint decoration, not interference. **Polish, not a defect.** My first
  impression from the screenshot was wrong and the measurement corrected it.

---

## 3. Open questions for the next pass

1. The client app and trainer portal, which are the whole product.
2. Whether the same orange-on-white problem appears inside the app, or whether
   it is confined to marketing.
3. Competitive research with sources and dates.
4. The 100-point scorecard, once all three surfaces have been seen.

---

## 4. Client app (`/studio`) — seen 9 December

Signed in as the `Demo` account (`demo@ajmfit.test`, a synthetic account on a
`.test` domain) using a one-time link minted from the project's own service
credentials. No account was created and nothing was logged or changed.
Viewed at 375×812.

Screens seen: **Today**, **Food**. **Programs did not load** — see 4.4.

### 4.1 The contrast work DID reach the app — on the home screen

Measured on `/studio`: **18 of 18 text nodes pass WCAG AA. Zero failures.**

Against the marketing homepage's 54 failures out of 130, from the same
codebase. The tokens are good and the client app uses them properly. The
marketing site is the surface that never adopted them.

### 4.2 But one heading in Food is effectively invisible

`app/studio/nutrition/page.tsx:842` set a heading in `text-brand-navy`
(`#1B2D50`) on a card sitting on `#111111`.

**Measured: 1.38:1.** It needs 4.5:1. Dark navy on near-black.

I confirmed it on screen before believing the number — the words "Not sure
what to eat?" are genuinely hard to make out, while the grey sentence beneath
them reads fine. The supporting line was `text-brand-slate` at **3.97:1**, also
failing.

The giveaway is in the markup. Three lines of one component:

| Line | Class | Surface it suits |
|---|---|---|
| 842 | `text-brand-navy` | light — **wrong here** |
| 843 | `text-brand-slate` | light — **wrong here** |
| 848 | `text-brand-blueink` | dark — correct |

One element in the card already used the dark-surface token. The other two were
copied from a light-surface component.

### 4.3 Why no test caught it, and what that implies

`tools/verify-contrast.ts` **passed before this fix and after it.** That is not
a failing of the verifier — it checks that each *token pair* is sound, and every
token involved here is sound. `brand-navy` on white is correct and used
correctly in dozens of places.

What nothing checks is whether a given *usage* sits on the surface its colour
was designed for.

That matters because the app is not one theme. Measured by painted area on the
Food screen: **1,788,449px² of `#FFFFFF`** against **706,445px² of `#111111`**.
Light cards and dark cards on the same screen. So a static search for
`text-brand-navy` cannot find the bugs — it returns 117 usages across the studio
and portal, and most of them are perfectly correct.

**Only rendering a screen and measuring it finds this class of fault.** That is
an argument for a runtime contrast sweep over real pages as a test, and it is
the single most useful thing this audit could add to the build.

### 4.4 Things to come back to

- **Programs never finished loading.** A spinner was still turning after six
  seconds on a good connection. Not yet diagnosed; it may be data-dependent for
  this account. Flagged, not concluded.
- **Floating chrome covers text.** Five measured overlaps on the Food screen:
  the bottom nav, the FEEDBACK pill and the Kid Striker character all sit over
  body copy. The FEEDBACK pill covers 2,877px² of one paragraph and obscures the
  "Calorie Trend" heading. Visible in the screenshot, not a measurement
  artefact.
- **Today on a rest day leads with an absence.** The largest words are "Nothing
  scheduled". The only action, "Train anyway →", is a small low-contrast link.
  Section 11 asks that customers "immediately know what they are supposed to do
  today"; on a rest day the screen's loudest message is that there is nothing.
  A hierarchy question for the redesign, not a bug.

### 4.5 Corrections to my own first impressions

Four times a screenshot suggested a fault and measurement disproved it. Recorded
because the brief asks for evidence, not impressions.

| I thought | Measured | Verdict |
|---|---|---|
| Content clipped at the right edge | `scrollWidth` = `clientWidth` = 375 | No overflow. Screenshot scaling artefact |
| Content trapped below the fold | `main` has 96px bottom padding; last card ends at 668, nav starts at 745 | Correct layout, with `env(safe-area-inset-bottom)` handled |
| The Food card was a light card misplaced on dark | It is genuinely light — and so is most of that screen | Real, but it is a theme question, not a misplaced card |
| Ghost numerals collide with headings (marketing) | `rgba(26,123,255,0.1)` | Faint decoration. Polish, not a defect |

---

## 5. First change implemented

**Accessibility, which section 25 ranks first.**

`app/studio/nutrition/page.tsx` lines 842–843 — two classes:

```
text-brand-navy   ->  text-ink
text-brand-slate  ->  text-ink-2
```

Verified with the project's own `lib/contrast.ts`:

| | Before | After |
|---|---|---|
| Heading | **1.38:1** FAIL | **17.02:1** AAA |
| Supporting line | **3.97:1** FAIL | **11.64:1** AAA |

`npx tsc --noEmit` clean. `tools/verify-contrast.ts` passes.

No brand colour was changed. `text-ink` and `text-ink-2` are the studio's
existing four-tier text scale, already used throughout the app — this makes one
card obey the system the rest of it already follows.

**Not yet done:** the orange CTA on the marketing site. That one changes a brand
colour, and the brief reserves brand changes for approval, so it belongs with
the three visual directions rather than before them.

---

## 6. The two screens disagreed about what day it was

The clearest usability fault found so far, and it is not a matter of taste.

At the same moment, signed in as the same client:

| `/studio` — the Today tab | `/studio/programs` — the Train tab |
|---|---|
| **REST DAY** | **TODAY** |
| Nothing scheduled | Push |
| Next session tomorrow — Push. | **START PUSH** (the one filled button) |

One screen says today is a rest day and Push is tomorrow. The other says today
is Push and offers a button to start it.

### Why it happened

Not carelessness — the opposite. The homepage's behaviour is deliberate, and
its own comment explains the reasoning:

> *"A rest day is a planned part of the week, not an absence. Offering the next
> session every single day quietly implies you are behind whenever you are not
> training."*

That is good product thinking. `lib/today.ts` was written to support it, and it
exports `todayShape(trainingDays)` → `{ rest, nextLabel }`.

**Only `app/studio/page.tsx` imported it.** The Train tab never knew the concept
existed. Its banner had two states — `trainedToday ? 'Next up' : 'Today'` — and
no third one for "today is not one of your training days."

A confusing detail worth recording: the Train tab *does* have a variable called
`isRest`, but it means something else entirely — a slot in the rotation with no
exercises in it, not a day the client chose not to train. Two different ideas
wearing the same word in one codebase.

### How many people this affects — measured, not assumed

The type's own comment said training days were *"null on every open assignment
in production,"* which would have made this harmless. I checked instead of
believing it:

- **13 open assignments**
- **3 carry training days**: Demo, and two real clients, whose
  names are deliberately left out of a public repository (Mon/Wed/Fri and
  Sun/Wed/Thu/Fri/Sat)

So it is live for two real clients on their rest days. Not everybody, not
nobody. The comment had gone stale and I have corrected it in `lib/programs.ts`
with the date and the measurement.

### The change

`app/studio/programs/page.tsx` — import the helper the homepage already uses,
and give the banner its missing third state:

```
{trainedToday ? 'Next up' : restShape.rest ? 'Next session' : 'Today'}
```

**The START button was left exactly where it is.** Training on a rest day stays
one tap away, because the homepage's own "Train anyway →" link points here. The
only thing that changed is that the screen stopped calling it today.

Verified against the real training days, on the real date (Wednesday 9 December):

| Client | Trains | Banner before | Banner now |
|---|---|---|---|
| Demo | Mon Tue Thu Fri Sat | TODAY | **NEXT SESSION** |
| Client A | Mon Wed Fri | TODAY | TODAY — unchanged |
| Client B | Sun Wed Thu Fri Sat | TODAY | TODAY — unchanged |
| Everyone else (null) | — | TODAY | TODAY — unchanged |

Surgical: only someone genuinely on a rest day sees any difference.

`npx tsc --noEmit` clean. **All 78 verifiers pass.**

---

## 7. Running list of changes made

| # | File | What | Evidence |
|---|---|---|---|
| 1 | `app/studio/nutrition/page.tsx` | Unreadable heading: `text-brand-navy` → `text-ink`, `text-brand-slate` → `text-ink-2` | 1.38:1 → **17.02:1**; 3.97:1 → **11.64:1** |
| 2 | `app/studio/programs/page.tsx` | Train tab now respects rest days | Two screens no longer contradict; verified per client |
| 3 | `lib/programs.ts` | Corrected a stale comment that understated the above | 3 of 13, measured 9 Dec |

All three: typecheck clean, 78/78 verifiers pass, no brand colour touched, every
change reversible.

### Still not done

- The orange CTA on the marketing site (2.95:1) — a brand change, so it waits
  for the three directions and your approval.
- The trainer portal — not seen. It needs an admin account and the Demo client
  account cannot reach it.
- Competitive research, the scorecard, and the three visual directions.
- The floating chrome (FEEDBACK pill, Kid Striker) covering body text.

---

## 8. Trainer portal (`/luffy`) — seen 9 December

Reached with Anthony's approval. Worth noting for anyone reading later: the
owner has **two accounts**. `antwalker5822@gmail.com` is his client account and
cannot open the portal; the trainer role sits on `anthony@ajmfit.com`. The guard
is in `middleware.ts` and requires `app_metadata.role === 'trainer'`. Exactly
one account in the system has it.

### 8.1 First impressions were wrong, again

I wrote "sparse, one stat, no sense of who needs attention" after the first
screenshot. Reading the full page corrected it. The dashboard carries four
stats, a client table with a **NEEDS** column, pending applications, recent wins
and beta feedback — and the NEEDS column is genuinely good:

> *Needs a program · Message waiting 172 days*
> *Never started · Joined 36 days ago, never trained*

That is real coaching intelligence on the screen, ranked, with a comment in the
source explaining the ranking: *"an unanswered question is a broken promise."*
Section 17 asks that the coach can "quickly understand which customers need my
attention." That part works.

### 8.2 A bare comma where every "never trained" date should be

The **LAST ACTIVE** column rendered a literal `", "` on every row. Not a
missing value — a comma, with a space, under a heading asking when the client
last trained. Three clients were on screen, each one showing `,`.

Traced to `lib/admin.ts:184`. Then `git blame` gave the cause, and it is worth
reading twice:

```
commit 716fac2 — 10 July 2026
"style: strip em/en dashes site-wide"

-  if (!iso) return '—'
+  if (!iso) return ', '
```

**A cosmetic find-and-replace reached inside a string literal.** The em dash
that meant "never" became a comma, and it has been on the coach's dashboard for
five months. Every verifier passed throughout, because nothing imported the
function.

**Fixed** to return `'Never'` — which is better than restoring the dash, says
what it means, and does not reopen the house style question the sweep was
settling.

**And tested.** `tools/verify-admin-format.ts` is new, and its decisive
assertion is not that the value equals "Never" but that *it is not punctuation*:

```
g('and it is not punctuation', !/^[\s,.\-–—_;:]*$/.test(none))
```

I proved it works by putting the bug back: **4 failures**, then restored. That
test now fails for any future sweep that does the same thing.

Suite: **78 → 79 verifiers, all passing.** Typecheck clean.

### 8.3 The alarm that cannot turn off

The dashboard opens with a red banner:

> **The daily jobs are not running** — digest has never run · reminders has
> never run. Nobody is being reminded and you are not getting the digest.

**It is not true.** Reading `cron_runs` directly:

| Job | Last run | ok |
|---|---|---|
| digest | 2026-12-10 02:45 | true |
| close-workouts | 2026-12-09 23:46 | true |
| reminders | 2026-12-09 22:00 | true |

Twelve healthy runs in the last three days. The jobs are fine.

**Root cause**, in `supabase/migrations/20261004_communication_signals.sql`:

```sql
alter table public.cron_runs enable row level security;
drop policy if exists "cron_runs service only" on public.cron_runs;
```

Row-level security is switched on, a policy is dropped, and **no policy is ever
created**. In Postgres that means nothing can read the table except the service
role, which bypasses RLS. So:

- the cron jobs *write* fine (service role), and
- the dashboard *reads* nothing (trainer session), so
- `cronHealth([])` reports every job as never having run, forever.

The irony is sharp. `lib/cron-health.ts` exists because the jobs really did die
silently for five weeks, and its own comment calls it *"the second line of
defence... because an absent email is exactly what nobody notices."* The second
line of defence has been failing open since the day it shipped.

**A permanently-on alarm is worse than no alarm.** The coach learns to scroll
past it, so when the jobs genuinely stop, the banner will say exactly what it
says today and mean something different.

**I have not fixed this one, deliberately.** The correct fix is to read
`cron_runs` server-side through a trainer-gated API route using the service key
— not to loosen the RLS policy, which is doing the right thing. Changing
database security rules on production is not something I will do without you
asking for it explicitly.

---

## 9. Changes made so far

| # | File | What | Evidence |
|---|---|---|---|
| 1 | `app/studio/nutrition/page.tsx` | Unreadable heading fixed | 1.38:1 → **17.02:1**; 3.97:1 → **11.64:1** |
| 2 | `app/studio/programs/page.tsx` | Train tab respects rest days | Two screens no longer contradict |
| 3 | `lib/programs.ts` | Stale comment corrected | 3 of 13, measured |
| 4 | `lib/admin.ts` | `', '` → `'Never'` | Five-month-old regression from a dash sweep |
| 5 | `tools/verify-admin-format.ts` | **New** — guards against the same sweep | Proven: 4 failures with the bug reintroduced |

**Typecheck clean. 79/79 verifiers pass.** No brand colour changed, no database
or security setting touched, every change reversible.

### Recommended next, needing your word

1. **The false cron alarm** — a trainer-gated server route. Touches production
   data access, so it is your call.
2. **The orange CTA at 2.95:1** — a brand colour, so it belongs with the three
   directions.

---

## 10. The false alarm, fixed

Approved 9 December. The approach matters as much as the result: **the RLS
policy was not touched.**

### What was wrong

`cron_runs` has row level security enabled and no policy at all. The migration
turns RLS on and only *drops* a policy — none is ever created. That is the
right state for the table: the service role bypasses RLS so the cron endpoints
write their rows, and nothing else can read them.

The cost was that the dashboard read it with the browser client, got zero rows,
and `cronHealth` correctly reported what zero rows mean. Proven both ways:

```
rows the SERVER can read: 60
  digest      hoursSince=1   stale=false
  reminders   hoursSince=6   stale=false

banner with the server read : null
banner as the browser saw it: "digest has never run · reminders has never run"
```

The second line is the exact sentence that was on screen.

### The fix

A new trainer-gated route, `app/api/admin/cron-runs/route.ts`, built on the
same pattern as the existing `/api/admin/stats` — session client for the gate,
service key for the read. `fetchCronRuns` now calls it.

**Loosening the RLS policy would also have made the banner go away, and would
have been the wrong fix.** The policy is doing its job. The read was in the
wrong place.

One deliberate detail. The route answers **500**, never an empty list, when it
cannot read:

> *"An empty list is a meaningful answer here — it means nothing ran — and a
> failed read must never be able to impersonate it. That confusion is the whole
> reason this route was needed."*

The dashboard's existing `.catch(() => {})` then shows no banner at all, which
is the safe direction: a read failure stays quiet rather than crying wolf.

### Verified

| Check | Result |
|---|---|
| Route serves, rejects an unauthenticated request | **403 Forbidden** — same as `/api/admin/stats` |
| Health logic against the real 60 rows | **no banner** |
| Health logic against zero rows | the exact banner seen on screen |
| Typecheck | clean |
| Full suite | **79/79** |

**Not verified:** the signed-in path end to end in a browser. Supabase's
redirect allow-list does not include `localhost`, and I was not willing to edit
your Supabase configuration to force it. The route is byte-for-byte the same
shape as `/api/admin/stats`, whose numbers render correctly on the live
dashboard, so the pattern is proven in production — but I did not watch this
particular banner disappear, and I am not going to say I did.

### Tested, so it cannot come back

`tools/verify-cron-health.ts` gained a read-path section. Everything that was
already in that file tested the arithmetic, and the arithmetic was never wrong
— which is exactly why it passed throughout. The new assertions are
source-level tripwires, following `verify-weigh-in-path.ts`:

- `fetchCronRuns` reads through the server route
- and does not query the RLS-protected table from the browser
- a non-OK response throws rather than returning an empty list
- the route is gated to trainers
- and reads with the service key
- a failed read answers 500, never an empty list

**Proven by restoring the old read: 3 failures, then clean again.**

---

## 11. Everything changed so far

| # | File | What | Proof |
|---|---|---|---|
| 1 | `app/studio/nutrition/page.tsx` | Invisible heading | 1.38:1 → **17.02:1** |
| 2 | `app/studio/programs/page.tsx` | Train tab respects rest days | Verified per client, real data |
| 3 | `lib/programs.ts` | Stale comment corrected | 3 of 13, measured |
| 4 | `lib/admin.ts` | `', '` → `'Never'`, and the cron read moved server-side | Regression proven, then fixed |
| 5 | `app/api/admin/cron-runs/route.ts` | **New** — trainer-gated read | 403 unauthenticated |
| 6 | `tools/verify-admin-format.ts` | **New** — guards the placeholder | 4 failures with bug reintroduced |
| 7 | `tools/verify-cron-health.ts` | Read-path tripwires added | 3 failures with old read restored |

**Typecheck clean. 79/79 verifiers pass.** No brand colour changed, no database
or security policy altered, every change reversible.

### Still ahead

Competitive research, the scorecard, the three visual directions, the orange
CTA at 2.95:1, and the floating chrome covering body text on the Food screen.

---

## 12. Competitive research — method and first results

The brief asks for competitor observations with sources and dates, and warns
against inventing functionality. So rather than reading articles about these
products, I loaded their sites in the same browser, at the same 375×812
viewport, and ran the **same measurement script** I ran on ajmfit.com. The
numbers below are therefore directly comparable rather than impressionistic.

**What this method can and cannot see.** It measures public marketing sites. It
cannot see inside Hevy's or Future's apps, which need accounts. Nothing below
describes a screen I have not loaded.

### Measured, 9 December 2026

| | **AJM Fit** | **Hevy** | **Future** |
|---|---|---|---|
| Source | ajmfit.com | hevyapp.com | future.co |
| Text nodes measured | 130 | 141 | 196 |
| **Contrast failures** | **54 (42%)** | **30 (21%)** | not scored¹ |
| Median body paragraph | **15px** | **18px** | 16px |
| Distinct size/weight pairs | 17 | 15 | 38 |
| Tap targets under 44px | 10 of 25 (40%) | 69 of 107 (64%) | 29 of 43 (67%) |
| Tap targets under 24px | **3 of 25 (12%)** | **50 of 107 (47%)** | 20 of 43 (47%) |

¹ Future sets most of its text over full-bleed photography, which has no single
background colour to measure against. Scoring it would have produced a number I
could not defend, so it is left blank rather than guessed.

### What the numbers say

**AJM Fit fails contrast at twice Hevy's rate** — 42% against 21%. That is the
clearest quantitative gap found so far, and it is on the marketing site rather
than the app.

**AJM Fit's body text is the smallest of the three.** 15px against Hevy's 18px
and Future's 16px. Hevy is a workout-logging product read in a gym, and it sets
body copy 20% larger than AJM Fit does.

**And AJM Fit beats both on touch targets** — 12% under 24px against 47% for
each of the others. This is worth stating plainly: the market leader is not
better at everything, and the brief's instruction not to confuse popularity with
effectiveness cuts both ways. AJM Fit's `min-h-tap` convention is doing real
work that neither competitor matches.

### Observed, not measured

**Hevy** (hevyapp.com, 9 Dec 2026)
- *Does well:* opens with a plain sentence saying what the product is — "Hevy
  is a free workout tracker for iOS and Android." No slogan first. Sentence
  case throughout. Specific, checkable proof: "18+ million athletes · 4.9 App
  Store & 4.9 Google Play (675,000+ ratings)." Real screenshots of the actual
  logging screen, including the rest timer and set rows.
- *Relevant to AJM Fit?* Yes. AJM Fit's hero is type on a gradient with no
  product imagery and no numbers.

**Future** (future.co, 9 Dec 2026)
- *Does well:* a full-bleed photograph of a real person, face to camera, in the
  hero. Price stated immediately — "From $99/mo · HSA/FSA eligible." Press
  marks (Forbes, Wirecutter) directly under the fold. Headline in sentence
  case: "Health is human. Your care should be too."
- *Does poorly:* text over photography, which is where its contrast becomes
  unmeasurable and, by eye, marginal in places. 38 distinct size/weight pairs
  is a loose type system.
- *Relevant to AJM Fit?* The price point especially. AJM Fit's pricing is
  several screens down, under "CHOOSE YOUR LEVEL."

### Still to do

Strong, Fitbod, Ladder, Caliber, Trainwell, MacroFactor, WHOOP, Peloton, and
the non-fitness references (Apple, Linear, Stripe, Notion).

---

## 13. The logo in the top-left — investigated, not reproduced

Reported mid-session: the logo in the app looks "covered in orange" in the
top-left corner. I could not reproduce it, and here is exactly what I ruled
out so the next attempt does not repeat the work.

**The three logo files are the same artwork and none is predominantly orange.**
Sampled pixel by pixel:

| File | Size | Artwork extent | Orange share |
|---|---|---|---|
| `/AJMfit-mark.png` | 549×480 | fills the canvas | **12.3%** |
| `/AJMfit.png` | 1024×1024 | 78% of width, centred | **12.5%** |
| `/favicon.png` | 1024×1024 | identical to above | **12.5%** |

Dominant colours in all three are dark grey, white and two blues. Orange is
fourth.

**The header element is clean.** No CSS filter, no blend mode, no background,
no gradient, aspect ratio preserved (549:480 natural → 46:40 rendered).

**No orange overlay exists in that corner.** A sweep of every element whose box
intersects the top-left 160×90 of `/studio` returned **zero** elements with an
orange background, orange text or a gradient.

**One real but unrelated fault found while looking.** `manifest.json` declares
the *same file* for both `purpose: "any"` and `purpose: "maskable"`:

```json
{ "purpose": "any",      "src": "/AJMfit.png" },
{ "purpose": "maskable", "src": "/AJMfit.png" }
```

A maskable icon is cropped to the platform's shape and should carry an opaque
background with its content inside the safe circle. This file has transparent
corners. In practice the crop is survivable — I measured only **0.5%** of the
artwork outside the safe zone — so this is not the orange, but it does mean the
installed icon's background is whatever the launcher decides to fill
transparency with. Worth a proper maskable export at some point.

**Conclusion: I cannot see it, so I am not going to guess at a fix.** It needs a
screenshot of the actual screen. The likeliest explanations I could not test are
a different surface (the trainer portal's top-left carries an orange "ADMIN"
label), or the installed app icon on a home screen.

---

## 14. Competitive measurement, completed — and a correction to section 2

All seven sites below were loaded in the same browser at 375×812 on
**9 December 2026** and measured with **one identical script**. Text sitting
over photography is excluded from the contrast score, because it has no single
background colour to measure against, and the count is reported separately.

### FIRST, A CORRECTION TO MY OWN EARLIER NUMBER

Section 2 reported AJM Fit at **54 of 130, 42%**. That run collapsed repeated
colour/size/text combinations before counting. The script used for the table
below counts every rendered text node, with no collapsing, and applies the same
rule to every site.

**On that consistent basis AJM Fit is 76 of 130 — 58%.** The earlier figure was
not wrong for what it measured, but it is not comparable to the competitor
numbers, and the higher one is the honest figure. I am replacing it rather than
quietly keeping the kinder number.

### The table

| Site | Contrast failures | Median body | Size/weight pairs | Tap targets <24px |
|---|---|---|---|---|
| **MacroFactor** | **0%** (0/94) | 16px | 11 | 12/65 — 18% |
| **Linear** | **2%** (3/146) | **15px** | 21 | 30/88 — 34% |
| Strong | 17% (15/88) | 19.6px | 11 | 9/20 — 45% |
| Fitbod | 18% (18/98) | 16px | 17 | 48/80 — 60% |
| Hevy | 21% (30/141) | 18px | 15 | 50/107 — 47% |
| Caliber | 26% (20/76) | 16px | 16 | 23/36 — 64% |
| **AJM Fit** | **58%** (76/130) | 15px | 17 | **3/23 — 13%** |

Sources: macrofactor.com, linear.app, strong.app, fitbod.me, hevyapp.com,
caliberstrong.com, ajmfit.com. Future is omitted from the contrast column — it
sets 60 text nodes over full-bleed photography, so no defensible number exists.

### What this actually proves

**1. AJM Fit is last on contrast, by more than double.** 58% against a field
where the worst competitor is 26% and two are at or near zero. This is the
single clearest quantitative finding of the audit. It is not a close call and
it is not a matter of taste.

**2. The problem is colour, not size — and this overturns my earlier advice.**

Section 2 flagged AJM Fit's 15px body copy as being under the brief's 16–17px
target, and implied raising it would help. **Linear ships 15px body text and
fails 2%.** Same size, a thirtieth of the failures.

A 15px line at 12:1 is comfortable. A 15px line at 2.95:1 is not, and no amount
of enlarging repairs it — which is precisely what `tools/verify-contrast.ts`
already says in its own header about an earlier round of this same mistake:

> *"The first fix raised the font sizes... and it helped and did not finish the
> job, because half the problem was never the size."*

That lesson was learned inside the client app and never applied to the
marketing site. **Raising type size is now a secondary refinement, not the
remedy.** Fix the colours first.

**3. AJM Fit is the best in the field at touch targets.** 13% of controls under
24px, against 18–64% for everyone else, including both category leaders. The
`min-h-tap` convention is real work that competitors have not done. The brief
warns against confusing popularity with effectiveness; this is the other edge of
that blade, and it should be protected in any redesign.

**4. A tight type system is achievable at this scale.** MacroFactor and Strong
run 11 size/weight pairs. AJM Fit has 17 on one page. Not a fault in itself, but
it shows 11 is enough for a product of real complexity.

### Observed, not measured

**MacroFactor** (macrofactor.com, 9 Dec) — *does well:* a flawless contrast
record on a nutrition product, which is the hardest category for it because of
macro colour-coding. Eleven type pairs. *Relevant:* directly. It is the
benchmark for section 14 of the brief.

**Linear** (linear.app, 9 Dec) — *does well:* dark-surface text discipline at
15px with near-zero failures; proof that AJM Fit's own dark studio aesthetic can
be both small-texted and comfortably readable. *Relevant:* as a craft reference
for the studio, not the marketing site.

**Strong** (strong.app, 9 Dec) — *does well:* the largest body text measured
(19.6px) and the joint-tightest type system. A workout logger read in a gym,
setting type accordingly. *Relevant:* directly, to the active-workout screen.

**Fitbod** (fitbod.me, 9 Dec) — *does poorly:* 60% of controls under 24px, the
worst in the field. *Relevant:* as a caution. Fitbod is the closest competitor
to AJM Fit's algorithmic programming and it is markedly worse at touch.

**Caliber** (caliberstrong.com, 9 Dec) — *does poorly:* worst contrast of the
competitors at 26%, and 64% of controls under 24px. *Relevant:* it is the
nearest business model to AJM Fit — science-based coaching — and AJM Fit is
still more than twice as bad on contrast.

### Still outstanding

Ladder, Trainwell, WHOOP, Oura, Peloton, Garmin, Apple Fitness+, and the
remaining non-fitness references (Apple, Stripe, Notion, Headspace). The pattern
is already clear enough to act on, so these are confirmation rather than
discovery.

---

## 15. Direction B, implemented — 10 December 2026

Anthony chose Direction B. What follows is what was actually changed, what was
measured before and after, and the one part of Direction B that was **not**
done, with the reason.

### The result

Marketing homepage, measured at 375×812 on the dev server with the same script
used on every competitor:

| | Before | After |
|---|---|---|
| Text nodes scored | 130 | 130 |
| **Genuine contrast failures** | **76 (58%)** | **0** |
| Decorative (≤15% alpha, not content) | 6 | 6 |
| False positives from my own instrument | 1 | 1 |

**Zero genuine failures.** For comparison, on the same measurement: MacroFactor
0%, Linear 2%, Strong 17%, Fitbod 18%, Hevy 21%, Caliber 26%.

Typecheck clean. **All 79 verifiers pass**, and the suite gained 16 new
assertions that fail if any of this regresses.

### The finding that did most of the work

Of the 47 genuine failures left after the button fix, **30 were a single token
on a single surface**.

`brand-slate #64748B` is **4.76:1 on white — a pass** — and **4.40:1 on the
off-white #F4F6F9 band — a fail**. By one tenth of a point.

Two thirds of the marketing site's readability problem was one grey being 0.10
short, on one of the two light grounds it is set on. Nobody finds that by
looking. And a contrast check of "slate on white" reports it as fine forever,
which is exactly what had been happening.

`#5E6B7D` is 5.42:1 on white and 5.01:1 on the off-white. Six points darker.
It reads as the same grey.

### The second finding: an invisible button

The `secondary` button is navy text and a navy border over no fill. On white
and on the off-white band that is 12.61:1 and correct. On the navy section it
is navy on navy — **measured at exactly 1.00:1**.

The homepage's final call to action had a "SEE PROGRAMS" button that was
present, laid out, tappable, and **completely invisible**. It has been there as
long as that section has.

Nothing caught it because *the pair navy-on-white is sound*. It was the **use**
that was wrong, and a palette test cannot see a use. A `secondaryOnDark`
variant now exists and the navy section uses it.

### Everything changed

**Tokens** (`tailwind.config.ts`)
- `brand.orangefill #C2410C` and `orangefillhover #A8370B` — new. White on them
  is 5.18:1 and 6.53:1, against 2.97:1 on `brand-orange`
- `brand.slate` `#64748B` → `#5E6B7D`
- `brand.orange` and `orangedark` kept, now documented as accent-and-tint only

**The orange split, 53 call sites across 36 files**
Every solid `bg-brand-orange` under `text-white` became `bg-brand-orangefill`.
Tints, borders, dots and icon circles were left alone — a graphic owes 3:1, not
4.5:1, and passes. Five `hover:bg-orange-600` (Tailwind's stock orange,
off-palette, and *worse* than the colour it replaced on hover) became
`hover:bg-brand-orangefillhover`. Nine orange glow shadows were retinted from
`rgba(247,107,22,…)` to `rgba(194,65,12,…)` to match the fill they sit under.

**Surface-keyed text fixes.** Orange as *text* has the mirror problem — 2.97:1
on white, 4.60:1 on navy — so these were fixed per surface rather than swept:

| File | Was | Now | Measured |
|---|---|---|---|
| `PainSection.tsx` ×3 | orange on white | `orangefill` | 2.97 → 5.18 |
| `Pricing.tsx` "Level" | orange on white | `orangefill` | 2.97 → 5.18 |
| `Pricing.tsx` ×2 | blue on off-white | `bluefill` | 3.65 → 5.20 |
| `Hero.tsx` eyebrow | blue on off-white | `bluefill` | 3.65 → 5.20 |
| `Hero.tsx` "Scroll" | `navy/30` | `navy/70` | 1.81 → 5.10 |
| `FinalCTA.tsx` | `white/30` | `white/60` | 2.58 → 5.92 |
| `FinalCTA.tsx` link | `orange/70` on navy | full `orange` | 2.86 → 4.60 |
| `Testimonial.tsx` | `white/40` | `white/60` | 3.48 → 5.92 |
| `Scripture.tsx` | blue on off-white | `bluefill` | 3.65 → 5.20 |
| `Newsletter.tsx` | blue on off-white | `bluefill` | 3.65 → 5.20 |

**New guards in `tools/verify-contrast.ts`** — 16 assertions, in three groups:
1. The orange fill arithmetic, plus a **source tripwire** that fails if a solid
   `bg-brand-orange` is ever put back under `text-white`
2. Every light-surface text token measured against **both** light grounds, so
   the next 0.10 near-miss is caught on the surface it fails on
3. The invisible-button case, including a source check that the navy section
   uses `secondaryOnDark`

The tripwire was proven: reintroducing the bug in `Button.tsx` turns the suite
red (exit 1), and removing it turns it green again.

### What was NOT done, and why

**Direction B's headline promise was to end the light/dark split by making the
Food screens dark. That has not been done, and on the evidence it should not be
done yet.**

`tools/verify-contrast.ts` carries a decision dated **28 November 2026** against
exactly this, with the numbers behind it: in the preceding ninety days the whole
product recorded 36 days of food logging and **24 of them were Anthony's own**.
The four clients who logged anything managed 5, 4, 4 and 2 days, and two of the
four had stopped in October. Converting five screens is several hours on a
feature four clients have touched since August, and it would not address why
they stopped.

I did not have that when I recommended Direction B, and it is a better argument
than the one I made. The consistency score of 0 out of 4 stands as a *design*
observation, and it is not worth paying for yet.

One honest caveat on that note's reasoning: it cites "nobody has reported the
white" as evidence, while also recording that two of four users stopped. People
rarely report that a screen is unpleasant — they just stop opening it. That does
not overturn the cost argument, but silence is weaker evidence than the note
treats it as. The right trigger remains the one it names: nutrition becoming
something sold rather than something used.

**So what landed is Direction B's palette discipline without its re-theming.**
The surfaces were left at `#111111`/`#1C1C1C` rather than moved to
`#0A0A0B`/`#15161A` for the same reason — it is a broad visual change with no
measured defect behind it, and the audit's own standard is that a change needs
evidence.

### Still open

- 3 of 25 tap targets under 24px on the marketing site
- 15px body copy. Section 14 explains why this is now a low priority: Linear
  ships 15px and fails 2%, so the size was never what made this hard to read
- Two images on the whole homepage (imagery scored 2 of 8)
- The FEEDBACK pill and Kid Striker overlapping body copy on the Food screen
- The rest-day screen leading with "Nothing scheduled" instead of an action
- The identical blue eyebrow pattern appears on `/about` and other pages whose
  surfaces I have **not** measured. Blue on navy passes at 4.80:1, so a blanket
  swap would have broken any that sit on navy. They need measuring, not sweeping

---

## 16. The other eight pages — 10 December 2026

Section 15 ended with a list of things still open, and the last item on it was
that the blue eyebrow pattern appeared on pages whose surfaces I had not
measured, and that they needed measuring rather than sweeping.

That understated it. **I had measured the homepage. Nothing else.** Every
"the marketing site is fixed" in this document up to section 15 meant one
ninth of the marketing site was fixed. So the first thing done here was to
measure the other eight pages, and they carried 26 failures of exactly the
same kinds already described above.

| Page | Failures found | What they were |
|---|---|---|
| `/about` | 5 | orange display accents ×3, blue eyebrows ×2 |
| `/members` | 4 | navy/60 form labels ×2, blue link, orange link |
| `/blueprint/welcome` | 4 | blue ×2, slate/70 body copy ×2 |
| `/members/reset` | 4 | navy/60 labels ×2, stock red error, blue link |
| `/blog` | 4 | orange ×3, blue eyebrow |
| `/work-with-me` | 3 | blue eyebrows ×2, orange display accent |
| `/apply` | 2 | blue eyebrows ×2 |
| `/find-my-plan` | 0 | — |

None of it was new breakage. It had all been there as long as the pages had.

### Three of them are worth naming

**The error messages.** `/members`, `/members/reset` and the newsletter form
all wrote their error text in Tailwind's stock `text-red-500` — 3.76:1, below
the 4.5:1 text owes. Not even the project's own `state.danger` token, which
would also have failed. These are the three sentences a person reads *only*
when something has already gone wrong: a rejected password, a broken reset
link, a form that would not send. A new `state.dangerink` (#D32424, 5.19:1 on
white, 4.79:1 on the off-white band) now carries danger as text, the same
split `bluefill`/`blueink` already made for blue.

The existing stock-hue check had been in the suite for days. It walks
`darkRoots` — `app/studio`, `app/luffy` and their components — so the entire
marketing site was outside its reach. The rule existed and the rule was
enforced; it was enforced somewhere else.

**The form labels.** EMAIL and PASSWORD above the sign-in fields, and NEW
PASSWORD and CONFIRM PASSWORD on the reset page, were navy at 60% — 3.92:1.
The label telling you what to type into the box. Now navy/80, 7.26:1.

**Orange by three hundredths.** Built On ACCOUNTABILITY, The 40% Gap, Brains
& GAINS, Ready to START? — one orange span inside a large heading, on white.
Large text owes 3:1 and brand-orange measures **2.97:1**. My first instinct
was that three hundredths is not worth a colour change. But section 15 had
already moved `brand-slate` for missing by a tenth, and `/blog`'s identical
case was already fixed, so leaving these would have meant applying a stricter
rule to the page I had measured than to the pages I had not. They are
`orangefill` now, at 5.18:1.

---

## 17. Five false positives in my own instrument

Everything in sections 12 to 16 rests on one script,
`tools/audit/measure.js`, which reads a rendered page and reports what fails.
Over this work it was wrong five times, always in the same direction — it
invented failures — and always from one assumption: that the background behind
a piece of text is the first ancestor with an opaque background colour.

1. **A sliding pill.** The homepage billing toggle paints its active state
   with an absolutely positioned **sibling**, not an ancestor. White on navy
   at 13.66:1 was reported as white on off-white at 1.08:1.
2. **`alt=""`.** Correct practice for a decorative image inside an
   aria-labelled button. Reported as a missing label, and I docked a
   scorecard point for it before catching myself.
3. **Text over photography**, which has no single background colour at all.
4. **`bg-brand-navy/95`.** Alpha of *exactly* 0.95, skipped by an `a > 0.95`
   test. A navy pricing card was read as the white body nine levels up, and
   the five feature lists of the paid plans — the things being sold — were
   reported as invisible white-on-white at 1.00:1. They measure 6.45:1.
5. **The fix for (1), undone by a stylesheet.** `globals.css` sets
   `html { scroll-behavior: smooth }`. The sibling check scrolls the text
   into view and asks the browser what is painted there — but the scroll
   *animates*, so it was sampling pixels the page had not finished moving to,
   and confirmed its own error. `behavior: 'instant'`.

(4) is the one worth keeping. I had the result — five invisible feature lists
on the page where customers choose what to buy — and it was the most alarming
thing found in this whole phase. Publishing it would have been a lie, and the
only reason it was not published is that the number was checked before it was
believed. A tenth of a point of alpha, in a comparison operator, in my own
script.

The probe now composites every translucent layer from the root down, refuses
to score text over gradients or photographs, confirms each candidate failure
against settled pixels, and reports what it excused and why. It is committed
at `tools/audit/measure.js` with all five written at the top of it.

### And one blind spot that cannot be fixed there

The probe walks the DOM for text **nodes**. A placeholder is an *attribute* on
an input, painted by the browser. So it cannot see placeholders, and while
every page measured clean, **23 placeholders sat at 2.06:1**:

- the newsletter form, in two places
- every field of the intake form a new customer fills in
- `Message Coach Anthony...` in the client's message box
- the Kid Striker chat input
- eleven more at `navy/30` across the members pages and the nutrition setup
- one at `white/15` — 1.62:1 — against a floor the project states in its own
  `globals.css`: *"ink-4 0.50 -> 5.3:1 the floor; nothing in the studio goes
  below it"*

A placeholder **is** the instruction telling somebody what to type, and these
were close to the same colour as the empty box behind them. All 23 now use
`brand-slate` on light surfaces and `ink-4` on dark.

This is the general lesson of the phase, and it cost five mistakes to learn:
**a measuring tool can only be trusted about what it can see.** So the
placeholder rule is enforced by reading the source instead, in
`tools/verify-contrast.ts`, which is the only thing that can catch a category
the instrument is blind to.

---

## 18. Kid Striker was standing on the words

Two numbers, in two files:

- `app/studio/layout.tsx` gave `<main>` a bottom padding of **96px** on a
  phone and **24px** on a desktop.
- The Kid Striker launcher is `fixed`, `bottom-88px`, `h-[100px]` — so he
  occupies everything from 88px to **188px** above the bottom edge.

96 is less than 188. The last 92px of every studio screen scrolled underneath
an 86-pixel-wide cartoon, and on desktop 100px did. The FEEDBACK pill and the
active-workout bar both reach 132px, so they covered things too.

This had been written down as a finding twice, in section 7 and again in
section 15, and fixed neither time — because "the mascot covers some text"
reads like a matter of taste. It is not a matter of taste. It is two numbers,
and one of them was smaller than the other.

The padding is now 196px and 132px, clearing the tallest floater by 8px.
Section 8 of the brief says to preserve the official Kid Striker character, so
the answer was never to shrink him or move him — it was to leave him room.

`tools/verify-floating-chrome.ts` now reads the padding out of the layout,
reads every floating element's offset and height out of the source, and fails
with the arithmetic when the tallest one reaches higher than the padding meant
to clear it. It distinguishes persistent chrome from panels the customer
*opened* — the chat window, the feedback form, the confirm bar — which are
supposed to cover the page. Reverting the padding turns it red on three
assertions; that was tested rather than assumed.

**I have not seen this screen.** The studio is behind authentication, there is
no development bypass, and I would not alter the Supabase redirect allow-list
or use Anthony's credentials to get in. The fix is arithmetic from source and
the arithmetic is not in doubt, but nobody has looked at the result. Anthony
opening the Food screen is the only thing that will confirm it.

---

## 19. Tap targets, and a rule read properly

The homepage had 3 of 25 targets under 24px, and the other pages 2 to 4 each.
The first instinct is to enlarge all of them. That would be wrong, because
WCAG 2.5.8 explicitly exempts a target **inline in a sentence** — it cannot be
made taller without breaking the line of text it sits in.

So they were sorted:

- **Genuine, fixed.** The two links in the top contact bar were 20px tall
  inside a bar that is 36px tall, so filling the bar they already lived in
  cost no layout at all. `Forgot Password?` (22px), `Back to Login` (18px) and
  `Skip and compare plans` (22px) are standalone controls, not links in
  sentences, so the exemption does not cover them. All now clear 24px.
- **Exempt, left alone.** "Not ready yet? *Read the blog & join the
  newsletter*", "Not a member? *Apply here*", "Still stuck? Write
  *anthony@ajmfit.com*". Inline in sentences. The probe now counts these
  separately as `exemptInline` rather than quietly folding them into the
  number.

**All nine marketing pages now report zero genuine undersized targets.**

---

## 20. Where the marketing site stands, measured

Nine pages, measured 10 December 2026 at 375×812 after the changes:

| Page | Text nodes scored | Genuine failures | Undersized targets |
|---|---|---|---|
| `/` | 123 | 0 | 0 (1 exempt inline) |
| `/work-with-me` | 86 | 0 | 0 |
| `/about` | 39 | 0 | 0 |
| `/blog` | 35 | 0 | 0 (3 unmeasurable over photos) |
| `/blueprint/welcome` | 34 | 0 | 0 (1 exempt inline) |
| `/apply` | 27 | 0 | 0 |
| `/members` | 25 | 0 | 0 (1 exempt inline) |
| `/find-my-plan` | 25 | 0 | 0 |
| `/members/reset` | 24 | 0 | 0 |

**418 text nodes, zero genuine contrast failures, zero genuine undersized
targets.** For comparison, the same script on the same day: MacroFactor 0%,
Linear 2%, Strong 17%, Fitbod 18%, Hevy 21%, Caliber 26%. The homepage alone
was 58% on 9 December.

Typecheck clean. **All 80 verifiers pass** (79 before, plus the floating-chrome
check).

### What is still not true

- **The client app and trainer portal have not been re-measured.** They are
  behind authentication. Their scores stand as of 9 December. The source-level
  checks cover them — the dark-surface assertions, the stock-hue rule, the
  placeholder rule, the floating-chrome arithmetic — but no page of the signed-in
  product has been looked at since these changes.
- **Nobody has used any of this.** Section 23 of the brief asks to distinguish
  expert evaluation from customer usability testing. Everything in this
  document is the former. Deliverable 15, the usability testing plan, is still
  unwritten, and no customer has been observed using the product before or
  after.
- **Imagery is still 2 of 8.** Two images on the entire homepage. Unchanged.
- **The rest-day screen still leads with "Nothing scheduled"** rather than an
  action.
- **15px body copy** stays, on the evidence from section 14: Linear ships 15px
  and measures 2% failures, so size was never the problem that colour was.
