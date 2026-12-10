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
- **3 carry training days**: Demo, and two real clients — Rich Homie Twan
  (Mon/Wed/Fri) and Alexandro Martinez (Sun/Wed/Thu/Fri/Sat)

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
| Rich Homie Twan | Mon Wed Fri | TODAY | TODAY — unchanged |
| Alexandro Martinez | Sun Wed Thu Fri Sat | TODAY | TODAY — unchanged |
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
