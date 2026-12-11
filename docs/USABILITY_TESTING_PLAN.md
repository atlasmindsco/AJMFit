# Watching people use AJM Fit

**Deliverable 15 of the design brief. Written 10 December 2026.**

Section 23 of the brief asks me to tell the difference between expert
evaluation and actual customer usability testing. Everything else I have
produced in this phase is the first kind. This is a plan for the second, and
it is a plan only — **no customer has been observed using this product, before
or after any change I made, and nothing in this document reports a result.**

---

## 1. Why this is the most important thing left

Not because the brief asks for it. Because of four numbers.

| Feature | Built and verified | Times used |
|---|---|---|
| The weight box after a workout | 16 November, plumbing checked, automated test guarding it | **0** in 50 finished sessions |
| Weekly check-in | 22 September, six questions, ninety seconds | **0** in eleven weeks |
| Food logging | Working, five screens | 4 clients ever; 5, 4, 4 and 2 days each |
| Weigh-ins | Working, feeds the nutrition engine | **2** in the whole database, both one client, two days apart |

And underneath those: of 15 active clients, **7 have never logged a single
set**, and 4 more had not trained in 41 to 95 days.

The check-in zero has an innocent explanation and it has been checked: 16 of
18 clients are on Blueprint, and Blueprint deliberately never asks for one.
Fine.

**The weight box has no innocent explanation.** Fifty chances. Six different
people. One field. Zero weights. I have verified the code is correct, the save
works, and a test guards it. So either nobody can see it, or everybody sees it
and declines. Those two possibilities lead to completely opposite work, and
**no amount of measuring the screen can tell them apart.** Only a person can.

That is what usability testing is for, and it is why I would run it even if
nobody had asked.

---

## 2. What measuring could never answer

Everything I have done this phase has been arithmetic. Contrast ratios, pixel
overlaps, tap target sizes. It found real faults — an invisible button, 23
unreadable placeholders, a cartoon standing on the text. It cannot answer any
of these:

1. **Do you see the weight box?** (50 sessions, 0 weights)
2. **Why did you stop logging food on day four?** (two clients stopped in
   October and nobody has asked them)
3. **What happened the first time you opened it?** (7 clients never logged one
   set — they did not drift away, they never started)
4. **When it says "Nothing scheduled", what do you do?**
5. **Did you know the app could do X?** (the answer to this is usually no, and
   it is a design failure rather than a customer failure)

---

## 3. The people worth asking

Anthony has 18 clients. This is not a company that can run a twenty-person
study, and it does not need to. Five sessions is the right size — enough to
see a pattern repeat, few enough to run in a week.

But the choice of five matters far more than the number, and the obvious
choice is the wrong one.

**Do not test with the clients who are doing well.** They have already worked
around whatever is confusing. They will complete every task and teach you
nothing.

Recruit in this order:

| Who | How many | Why them |
|---|---|---|
| **The two who logged food for four or five days and stopped in October** | 2 | The single most valuable people in the business. They learned the thing, used it, and quit. They know exactly where it broke and nobody has ever asked them. |
| **Two of the seven who have never logged a set** | 2 | They never got started at all. Whatever stopped them is in the first ten minutes, which is the part Anthony can no longer see because he knows the app. |
| **One active client who finished a session recently** | 1 | The weight box control. Somebody who definitely reached the screen it is on. |

All five already exist, are contactable, and are paying. No recruitment, no
incentive, no screening. Ask them.

---

## 4. The hard problem: Anthony is their coach

This is the part a generic testing plan would skip, and it would wreck the
results.

A usability test works because the participant is honest about being
confused. These participants are being watched by **their personal trainer,
whom they pay, who writes their programme, and who can see they have not
trained in six weeks.** Every incentive points at telling him what he wants to
hear, and at hiding that they have not been using it.

Three things to do about it:

1. **Say out loud, first, that the app is on trial and they are not.** Exact
   words worth using: *"I'm testing whether the app is any good, not whether
   you are. If you get stuck, the app got it wrong, not you. That's the useful
   bit."* Then say it again the first time they get stuck, because they will
   not believe it the first time.
2. **Never mention their training history during the session.** Not once, not
   kindly. The moment it comes up it becomes a review of them.
3. **For the two who stopped logging, consider not doing it live at all.** A
   written question, answered when they like, with no coach watching, will
   probably get a straighter answer than a call. Something like: *"You logged
   your food for a few days in October and then stopped. I'm trying to work
   out whether the app made that harder than it needed to be. What happened?"*
   One question. No multiple choice, because the options would be my guesses.

If anybody else could moderate these sessions instead of Anthony, that would be
better than all three mitigations combined.

---

## 5. The five tasks

Thirty minutes each. Phone, their own, their own account, their own data.
Nothing seeded, nothing demonstrated.

Each task names a specific unknown, and each has a **silent pass condition** —
something to watch for, not to ask about.

### Task 1 — Finish a session and tell me your weight went in
*The unknown: 50 sessions, 0 weights.*

Ask them to start a workout, log a couple of sets, and finish it. Then say
nothing at all and watch the congratulations screen.

- Do their eyes go to the box?
- Do they scroll past it?
- Do they tap it and then stop?
- If they do nothing, wait five full seconds, then ask: *"What do you see on
  this screen?"* — not *"did you see the weight box?"*, which hands them the
  answer.

**This single task is worth more than the other four.** It is the only one
where the product's own numbers already prove something is wrong.

### Task 2 — Open the app and tell me if you're training today
*The unknown: the rest-day screen leads with "Nothing scheduled".*

Watch whether they conclude the app is broken, conclude they have nothing to
do, or go looking for something to do. All three are different problems.

### Task 3 — Log what you had for lunch
*The unknown: logging dies after 2 to 5 days.*

Time it. Count the taps. Watch where they pause. The question underneath is
not "can they do it" — they did it four days running — but **how much work it
is**, because that is what decides whether there is a fifth day.

### Task 4 — Record your weight
*The unknown: two weigh-ins in the entire database, and the nutrition engine
needs two a fortnight apart before it can produce anything at all.*

Can they find where it lives without being told? The nutrition engine has
produced zero recommendations in its existence for want of this one number.

### Task 5 — Read me the last line on the Food screen
*The unknown: I moved Kid Striker off the text by arithmetic and have never
seen the result, because those screens need a login I do not have.*

This is the only task that exists to check my own work. Thirty seconds.

---

## 6. What to write down

Behaviour, not opinions. Five people cannot give you a satisfaction score that
means anything, and asking for one invites politeness.

For each task, three things:

- **Did they finish it?** Yes, or no, or yes-after-help. Help counts as no.
- **How long, and where did they stop?** The pause is the finding. The pause
  is where the design failed.
- **What did they say without being asked?** Unprompted words are the only
  quotes worth keeping. Anything said in answer to a leading question is
  worthless.

And one question at the very end of the whole session, which is the only
opinion question worth asking:

> *"Was there anything you expected the app to do that it didn't?"*

That one finds missing features. The task list can only find broken ones.

---

## 7. Things that would ruin it

- **Demonstrating first.** If you show them, you are testing their memory.
- **"Just tap the orange button."** The moment you help, that task is over and
  the answer is "no".
- **Filling silence.** Silence is the data. Count to five before speaking.
- **Asking "was that easy?"** They will say yes. Everyone says yes.
- **Testing the two clients who are doing brilliantly.** See section 3.
- **Doing it on Anthony's phone.** Their phone, their account, their data,
  their notifications. The app is different on his: he has 15 sessions logged
  and they have none, and almost every screen reads differently when it is
  empty.
- **Fixing things during the session.** Write it down and move on.

---

## 8. What five people can and cannot tell you

**Can:** that something is broken. If two of five cannot find the weight box,
it is not findable. That conclusion is safe from five people, and it is
actionable immediately.

**Cannot:** how many of your clients have the problem. Five people out of 18
is not a sample you can put a percentage on, and the five were deliberately
chosen to be the ones struggling. **Do not let anyone turn these results into
a number.** They are a list of faults, not a measurement.

This is the same distinction section 23 of the brief asked for, pointing the
other way: my contrast measurements are precise and tell you nothing about
whether anyone cares; this will tell you what people actually hit and nothing
precise at all. Both are needed, and neither substitutes for the other.

---

## 9. Afterwards

1. **Write down every fault within an hour**, before the memory of it tidies
   itself up.
2. **Separate "two or more people hit this" from "one person hit this".** The
   first is a design fault. The second might be.
3. **Fix the weight box first, whatever happens.** It is the only thing on
   this list with a provable zero behind it, and the nutrition engine is
   waiting on it.
4. **Then re-run tasks 1 and 4 only**, with two different clients. The point
   of a fix is that the next person gets through, and nothing except watching
   another person proves that.

---

## 10. What this plan does not do

- It does not report results. There are none. **Nobody has run this.**
- It does not substitute for the thing in section 1 that takes thirty seconds:
  Anthony finishing one workout himself and saying whether he sees a weight
  box. That answer is available today and would reshape task 1.
- It cannot be run by me. I have no login to the client app, and a usability
  test needs a person using their own phone with their own data in front of
  somebody who can watch their face.
