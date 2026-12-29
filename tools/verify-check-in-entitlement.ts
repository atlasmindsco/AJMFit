/* THE WEEKLY CHECK-IN BELONGS TO THE PLANS THAT SELL IT
 *
 * check_ins_insert used to read:
 *
 *     with check (public.current_user_id() = user_id or public.is_trainer())
 *
 * Any signed-in customer could file a weekly check-in. The Blueprint is
 * $19.97 and promises none; The Momentum is $154 and is sold on one. The app
 * hid the button and nothing behind it said no, so the line between a $19.97
 * plan and a $154 plan was drawn entirely in the front end -- where anyone
 * holding the public anon key can step around it.
 *
 * WHAT THIS CHECK IS REALLY FOR
 *
 * The gate is written in SQL, and Postgres cannot import isCoached() from
 * lib/tiers.ts -- which derives the answer from each plan's weeklyCheckIn
 * promise rather than from a list. So the plans had to be typed out in the
 * migration, which is the same mistake that put a three-plan list in the
 * application route and another in four screens, except in the one place
 * nobody ever reads.
 *
 * This check is the only thing keeping the two in step. It reads the plan
 * names out of the migration and compares them against isCoached() for every
 * plan in the catalog. Add a fifth plan, or change what a plan promises, and
 * it fails and names the file to edit.
 *
 * It also guards the three properties that make the gate safe rather than
 * dangerous:
 *
 *   - it fails OPEN, so a paying client with a missing or stale subscription
 *     row is never locked out of the thing their plan is sold on;
 *   - it covers UPDATE as well as INSERT, because submitCheckIn upserts;
 *   - it does not touch SELECT, so a client who downgrades keeps every
 *     check-in they ever filed.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-check-in-entitlement.ts
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { TIER_ORDER, type Tier } from '@/lib/stripe/catalog'
import { isCoached } from '@/lib/tiers'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${!cond && extra ? '  — ' + extra : ''}`)
}

/* SQL comments stripped first. This file's migration explains the whole bug
   in a header comment that names every plan, so a raw search would find the
   right words in the wrong place and pass regardless of the code. */
const stripSql = (text: string): string => text.replace(/--[^\n]*/g, '')

const MIG_DIR = 'supabase/migrations'

/* Found by what it does, not by filename, so renaming the file does not
   silently turn this check into a no-op that passes. */
const migrations = readdirSync(MIG_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
const gateFile = migrations.filter((f) =>
  /create or replace function public\.current_user_may_check_in/.test(
    stripSql(readFileSync(join(MIG_DIR, f), 'utf8')),
  ),
)

ok(gateFile.length > 0, 'a migration defines the check-in gate', 'current_user_may_check_in() is not created anywhere')
if (!gateFile.length) {
  console.log('\n1 CHECK FAILED')
  process.exit(1)
}

/* The last one to define it wins, as Postgres would. */
const file = gateFile[gateFile.length - 1]
const sql = stripSql(readFileSync(join(MIG_DIR, file), 'utf8'))

// ---- 1. the SQL's idea of the plans matches isCoached ------------------

const coachedList = sql.match(/s\.tier in \(([^)]*)\)/)
const selfGuided = [...sql.matchAll(/s\.tier = '([a-z-]+)'/g)].map((m) => m[1])

ok(coachedList !== null, `${file} names the plans that sell a check-in`)
ok(selfGuided.length > 0, 'and the plan that does not')

if (coachedList) {
  const sqlCoached = [...coachedList[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1])

  /* The whole point: every plan in the catalog, compared one at a time
     against the promise isCoached() reads. No list is typed out here. */
  for (const tier of TIER_ORDER) {
    const shouldBeCoached = isCoached(tier as Tier)
    const sqlSaysCoached = sqlCoached.indexOf(tier) !== -1
    const sqlSaysSelfGuided = selfGuided.indexOf(tier) !== -1

    ok(
      sqlSaysCoached === shouldBeCoached,
      `${tier}: the gate agrees with isCoached (${shouldBeCoached ? 'may' : 'may not'} check in)`,
      shouldBeCoached
        ? `${tier} sells a weekly check-in but ${file} leaves it out, so a paying client is blocked`
        : `${tier} sells no check-in but ${file} lets it through, so a cheaper plan gets a dearer plan's service`,
    )
    /* And a plan must not be in both lists, which would make the gate's
       answer depend on the order Postgres happens to evaluate them. */
    ok(
      !(sqlSaysCoached && sqlSaysSelfGuided),
      `${tier}: appears on only one side of the gate`,
      'it is listed as both self-guided and coached',
    )
  }
}

// ---- 2. it fails open --------------------------------------------------

/* Structural, not a wording match. The safe shape is a negation around two
   clauses: blocked ONLY when a self-guided subscription exists AND no
   coached one does. Drop the outer `not (` or the inner `and not exists`
   and the gate starts refusing people who have no subscription row at all --
   including anyone onboarded by hand. */
const fn = sql.match(/create or replace function public\.current_user_may_check_in[\s\S]*?\$\$([\s\S]*?)\$\$/)
ok(fn !== null, 'the gate function body can be read')
if (fn) {
  const body = fn[1]
  ok(/select\s+not\s*\(/.test(body), 'the gate blocks only on positive evidence', 'the outer negation is gone: it now blocks by default')
  ok(
    /and\s+not\s+exists/.test(body),
    'and a coached subscription overrides a self-guided one',
    'the second clause is gone, so someone mid-upgrade would be blocked',
  )
  ok(
    (body.match(/exists\s*\(/g) || []).length >= 2,
    'and it consults both sides before deciding',
  )
}

ok(/security definer/.test(sql), 'the gate can read subscriptions regardless of the caller', 'without security definer it depends on the caller seeing subscriptions')
ok(/set search_path = public/.test(sql), 'and its search_path is pinned', 'a security definer function without a pinned search_path is a hijack risk')

// ---- 3. both write paths, and SELECT left alone -----------------------

for (const [what, re] of [
  ['insert', /create policy check_ins_insert on public\.check_ins[\s\S]*?current_user_may_check_in/],
  ['update', /create policy check_ins_update on public\.check_ins[\s\S]*?current_user_may_check_in/],
] as const) {
  ok(re.test(sql), `the ${what} path is gated`, `submitCheckIn upserts, so leaving ${what} open leaves the gate open`)
}

ok(
  !/create policy check_ins_select[\s\S]*?current_user_may_check_in/.test(sql),
  'reading old check-ins is NOT gated',
  'a client who downgrades would lose sight of every check-in they ever filed',
)

// ---- 4. the client never reaches a form that cannot save ---------------

/*
 * The gate above is correct, and until 28 December 2026 the UI ignored it.
 *
 * The Coach screen showed a "Weekly update" button with no plan check at all.
 * A self-guided client could tap it, answer all six questions, press Send --
 * and the gate would correctly refuse the row while the screen said NOTHING.
 * No error, no confirmation; the button simply stopped spinning. 15 of 16
 * active clients were in exactly that position, because every paying client
 * is on Blueprint.
 *
 * NOTE THE DIVISION OF LABOUR. The gate fails OPEN on purpose (section 2):
 * someone with no subscription row at all -- a hand-onboarded client -- may
 * still check in. The UI below fails CLOSED: an unknown or unreadable plan
 * hides the button. They disagree deliberately. The database must not lock
 * out a client Anthony added by hand; the screen must not offer a button that
 * leads nowhere. A client the gate allows but the UI hides can still be sent
 * straight to the form, and it will save.
 */

const blankComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
     .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const readSrc = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

const coach = readSrc('app/studio/messages/page.tsx')
const form = readSrc('app/studio/check-in/page.tsx')

ok(/const \[coached, setCoached\] = useState<boolean \| null>\(null\)/.test(coach),
  'the Coach screen starts not knowing the plan',
  'starting true shows the button to everyone for one render')
ok(/\{coached === true && \(/.test(coach),
  'and shows the button only once the answer is yes')
ok(!/\{coached && \(/.test(coach),
  'an unknown plan does not render it',
  'truthiness would treat null as "not yet", which renders nothing, but === true says it outright')
/* Pin the gate to the check-in link itself. An identifier check alone would
   pass while the gate wrapped something else entirely. */
const gateAt = coach.indexOf('{coached === true && (')
const hrefAt = coach.indexOf('href="/studio/check-in"')
ok(gateAt > 0 && hrefAt > gateAt && hrefAt - gateAt < 400,
  'and it is the check-in link inside that gate', `${hrefAt - gateAt} chars apart`)
ok(/setCoached\(isCoached\(t\)\)/.test(coach),
  'the answer comes from isCoached, not a typed-out list',
  'a hard-coded list is what omitted Momentum everywhere coaching is handled')
ok(/\.catch\(\(\) => active && setCoached\(false\)\)/.test(coach),
  'and a failed read hides the button rather than showing it')

ok(/if \(coached === false\) \{/.test(form),
  'the form itself turns a self-guided client away',
  '/studio/check-in is a URL: a bookmark or back button reaches it whatever the button does')
const refuseAt = form.indexOf('if (coached === false) {')
const submittedAt = form.indexOf('if (submitted) {')
ok(refuseAt > 0 && submittedAt > refuseAt,
  'before the rest of the screen is drawn',
  'after it, the refusal refuses nothing')
ok(/href="\/studio\/messages"/.test(form.slice(refuseAt, refuseAt + 1200)),
  'and offers what they CAN do', 'messaging Anthony is on every plan')
ok(/fetchMyTier\(id\)\.catch\(\(\) => null\)/.test(form),
  'an unreadable plan reads as self-guided here too')

ok(/const \[saveError, setSaveError\] = useState<string \| null>\(null\)/.test(form),
  'there is somewhere to put a failed save')
const catchAt = form.indexOf("console.error('[Check-in] submit failed'")
ok(catchAt > 0, 'the catch is still there')
ok(/setSaveError\(/.test(form.slice(catchAt, catchAt + 400)),
  'and it sets a message instead of only logging',
  'this is the silence the whole change is about')
ok(/\{saveError && \(/.test(form), 'which is rendered')
/* A LEADING SPACE: data-role="alert" contains role="alert" and would
   otherwise satisfy this. Mutation testing found that the check could not
   fail. */
ok(/\srole="alert"/.test(form), 'and announced to a screen reader')
ok(/\{!canSubmit && !saveError && \(/.test(form),
  'the optional-fields hint steps aside for it',
  'otherwise two messages stack under the button')
/* JUST THE <p> TAG. A wider slice reached the next paragraph, so shrinking
   the error to text-label went unnoticed -- a later text-body satisfied it. */
const errAt = form.indexOf('{saveError && (')
const errBlock = form.slice(errAt, form.indexOf('>', form.indexOf('<p', errAt)) + 1)
ok(/text-state-dangerlight/.test(errBlock),
  'in a red that passes contrast', 'text-state-danger fails AA on a tinted panel')
ok(/text-body/.test(errBlock),
  'at a size a sentence is allowed to be', 'verify-readable-mobile forbids a sentence at label size')
ok(/setSaveError\(null\)/.test(form), 'and a retry clears the old message')

console.log(`\n(gate read from ${file}; plans compared against isCoached(), which reads each plan's weeklyCheckIn promise)`)
console.log(`(may check in: ${TIER_ORDER.filter((t) => isCoached(t as Tier)).join(', ')})`)
console.log(failed === 0 ? '\nAll check-in entitlement checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
