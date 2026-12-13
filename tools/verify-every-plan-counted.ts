/* NO PLAN GETS FORGOTTEN
 *
 * The Momentum went on sale and four separate places were never told.
 *
 * `isCoached` exists specifically so "is this client coached?" cannot be
 * typed out by hand. Its own doc comment in lib/tiers.ts explains why, and
 * names what breaks if anyone does:
 *
 *     "...the product would have taken their money and then skipped them
 *      everywhere coaching is handled: the check-in prompt on their home
 *      screen, the coach's roster, the reply-overdue tracking."
 *
 * The function was written. The typed-out lists were left in place:
 *
 *     lib/roster.ts                     the coach's roster
 *     app/api/cron/reminders/route.ts   the reply tracking, server-side
 *     app/luffy/page.tsx                the trainer dashboard
 *
 * All three read `tier === 'accelerator' || tier === 'full-experience'`, so a
 * Momentum client -- paying $154/month for a weekly written check-in
 * answered within 72 hours -- counted as self-guided. Anthony would never
 * have been told they were waiting.
 *
 * And the Tier Breakdown panel on app/luffy/clients/page.tsx listed three
 * plans, typed out. A Momentum client was uncounted on the one screen that
 * answers "who is paying me what".
 *
 * Nobody was harmed yet, because no Momentum client existed -- the
 * application form rejected them (see verify-buy-paths). Fixing that form
 * made all four of these reachable on the same day. That is the useful part:
 * a bug can be harmless only because a different bug is standing in front of
 * it, and fixing the first one is what lets the rest through.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-every-plan-counted.ts
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { TIER_ORDER, TIERS_ON_SALE, type Tier } from '@/lib/stripe/catalog'
import { TIER_EXPERIENCE, isCoached } from '@/lib/tiers'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${!cond && extra ? '  — ' + extra : ''}`)
}

const stripComments = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead: string) => lead + ' '.repeat(m.length - lead.length))

const walk = (dir: string): string[] => {
  let out: string[] = []
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const e of entries) {
    if (e === 'node_modules' || e === '.next') continue
    const p = join(dir, e)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (/\.tsx?$/.test(p)) out.push(p)
  }
  return out
}
const rel = (p: string) => p.split('\\').join('/')

/* Every file that could decide this. API routes INCLUDED -- excluding them is
 * how verify-buy-paths missed the same bug twice. */
const files = walk('app').concat(walk('components')).concat(walk('lib'))

// ---- 1. isCoached actually agrees with what the plans promise -----------

/* Behavioural, not textual: derived from the promise each plan makes rather
 * than from a list this check also types out. A plan that sells a weekly
 * check-in IS coached, which is the whole definition. */
for (const tier of TIERS_ON_SALE) {
  const promisesCheckIn = TIER_EXPERIENCE[tier as Tier].weeklyCheckIn
  ok(
    isCoached(tier as Tier) === promisesCheckIn,
    `isCoached(${tier}) matches what ${tier} promises`,
    `isCoached says ${isCoached(tier as Tier)}, the plan ${promisesCheckIn ? 'DOES' : 'does not'} sell a weekly check-in`,
  )
}

/* The specific regression that was live. Spelled out because momentum is the
 * plan that broke the hand-written list, and a future fifth plan should make
 * somebody read this file. */
ok(isCoached('momentum'), 'a Momentum client counts as coached', 'they pay for a weekly check-in and would be skipped')
ok(!isCoached('blueprint'), 'a Blueprint client does not', 'blueprint is self-guided; treating it as coached bills Anthony time he was not paid for')

// ---- 2. nobody decides it by hand --------------------------------------

const handRolled: string[] = []
for (const f of files) {
  const src = stripComments(readFileSync(f, 'utf8'))
  src.split('\n').forEach((line, i) => {
    /* The shape that rotted: comparing tier against named plans to work out
       whether somebody is coached. An equality test against ONE plan is
       fine -- that is a question about that plan, not about coaching. */
    const named = (line.match(/tier[^\n]*?===\s*'(?:accelerator|full-experience|momentum)'/g) || []).length
    if (named >= 2) handRolled.push(`${rel(f)}:${i + 1}`)
  })
}
ok(
  handRolled.length === 0,
  'no file works out "is this client coached" by naming plans',
  handRolled.length ? `${handRolled.join('  ')} — use isCoached()` : '',
)

/* And the three that had it still import the function, so a revert is loud. */
for (const f of ['lib/roster.ts', 'app/api/cron/reminders/route.ts', 'app/luffy/page.tsx']) {
  const src = readFileSync(f, 'utf8')
  ok(/\bisCoached\s*\(/.test(stripComments(src)), `${f} calls isCoached`)
}

// ---- 3. the trainer's own numbers count every plan ---------------------

{
  const f = 'app/luffy/clients/page.tsx'
  const src = stripComments(readFileSync(f, 'utf8'))

  /* Derived, not typed. If the breakdown is ever written out plan by plan
     again, the next plan added is missing from the business numbers and
     nothing else reports it. */
  const derived = /\[\.\.\.TIER_ORDER\]/.test(src)
  ok(derived, `${f} derives the plan breakdown from the catalog`, derived ? '' : 'it is typed out again, so a new plan will be uncounted')

  /* The colour map is keyed by Tier, so TypeScript already requires an entry
     per plan -- but assert it, because a Record can be widened to string in a
     careless edit and then the type stops helping. */
  const dot = src.match(/const TIER_DOT: Record<Tier, string> = \{([\s\S]*?)\}/)
  ok(dot !== null, 'and its colour map is keyed by Tier', 'TIER_DOT is gone or no longer Record<Tier, string>')
  if (dot) {
    const keys = [...dot[1].matchAll(/'?([a-z-]+)'?\s*:/g)].map((m) => m[1])
    const missing = TIER_ORDER.filter((t) => keys.indexOf(t) === -1)
    ok(missing.length === 0, 'with a colour for every plan', missing.join(', '))
  }
}

console.log(`\n(checked ${files.length} files across app, components and lib — API routes included)`)
console.log(
  `(coached, per the promises: ${TIERS_ON_SALE.filter((t) => isCoached(t as Tier)).join(', ')})`,
)
console.log(failed === 0 ? '\nAll plan-coverage checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
