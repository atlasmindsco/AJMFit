/**
 * The membership list is one list.
 *
 * WHY THIS EXISTS. Adding a fourth plan should have been a type error
 * everywhere it mattered. It was a type error in three places and silence in
 * a fourth — the trainer portal, which had quietly declared its own copy of
 * the Tier union months earlier. Two of the plan names were written out
 * twice. So the product's answer to "what memberships do we sell" depended on
 * which file you asked, and the coach's side of it was wrong the moment the
 * real list changed.
 *
 * None of that is catchable by reading, because each file looks correct on
 * its own. It is only visible across files, which is what this checks:
 *
 *   1. Tier is declared once, in the catalogue, and nowhere else.
 *   2. Every tier has a label, an experience, and a scheduling entry — no
 *      plan can exist that some part of the product has never heard of.
 *   3. Nothing is on sale that cannot be billed.
 *   4. Paying more never buys a worse promise.
 *
 * Rule 4 is the one with money attached. Four plans is the first time this
 * product has had enough of them for a ladder to get out of order, and a
 * client who pays more for a slower reply has been sold something worse.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { TIER_LABELS, TIER_ORDER, TIERS_ON_SALE, type Tier } from '@/lib/stripe/catalog'
import { TIER_EXPERIENCE, isCoached } from '@/lib/tiers'
import { TIER_SCHEDULING } from '@/lib/scheduling-tiers'

const ROOT = process.cwd()
let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

/* ── 1. One list ───────────────────────────────────────────────────────── */
console.log('THE PLAN LIST IS DECLARED ONCE\n')

const walk = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next' || entry.startsWith('.')) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full)
  }
  return out
}

const files = ['app', 'lib', 'components'].flatMap((d) => {
  try {
    return walk(join(ROOT, d))
  } catch {
    return []
  }
})

/* A second `type Tier = 'blueprint' | …` anywhere is the bug this file was
   written for. The catalogue is the only place allowed to say it. */
const CATALOGUE = 'lib/stripe/catalog.ts'
const declarations: string[] = []
const labelMaps: string[] = []
for (const file of files) {
  const rel = relative(ROOT, file).replace(/\\/g, '/')
  const src = readFileSync(file, 'utf8')
  if (/^\s*export type Tier\s*=\s*'/m.test(src)) declarations.push(rel)
  /* A hand-written map from every plan name to a label — i.e. a second copy
     of TIER_LABELS, which is how the portal's labels went stale. */
  if (rel !== CATALOGUE && /blueprint:\s*'The Blueprint'/.test(src)) labelMaps.push(rel)
}
ok(
  declarations.length === 1 && declarations[0] === CATALOGUE,
  'only the catalogue declares the Tier union',
  declarations.join(', ') || 'none found'
)
ok(labelMaps.length === 0, 'and nothing writes the plan names out a second time', labelMaps.join(', ') || 'clean')

/* ── 2. No plan is a stranger to any part of the product ───────────────── */
console.log('\nEVERY PLAN IS KNOWN EVERYWHERE IT HAS TO BE\n')
const everyTier = Object.keys(TIER_LABELS) as Tier[]
ok(TIER_ORDER.length === everyTier.length, 'the display order covers every plan', `${TIER_ORDER.length} of ${everyTier.length}`)
ok(new Set(TIER_ORDER).size === TIER_ORDER.length, 'and lists none of them twice')
for (const t of everyTier) {
  const has = Boolean(TIER_LABELS[t]) && Boolean(TIER_EXPERIENCE[t]) && Boolean(TIER_SCHEDULING[t]) && TIER_ORDER.includes(t)
  ok(has, `${t}: label, promises, scheduling and a place in the order`, TIER_LABELS[t])
}

/* ── 3. Nothing is sold that cannot be billed ──────────────────────────── */
console.log('\nNOTHING IS ON SALE THAT CANNOT BE BILLED\n')
/* The prices that actually exist in Stripe, read from the script that makes
   them rather than from a list kept by hand here. */
const stripeScript = readFileSync(join(ROOT, 'scripts/setup-stripe.mjs'), 'utf8')
const priced = Array.from(stripeScript.matchAll(/id:\s*'([a-z-]+)'/g), (m) => m[1])
for (const t of TIERS_ON_SALE) {
  ok(priced.includes(t), `${t} is on sale and has a Stripe price`, priced.includes(t) ? '' : 'NO PRICE — it cannot take money')
}
for (const t of everyTier) {
  if (TIERS_ON_SALE.includes(t)) continue
  ok(!priced.includes(t), `${t} is not on sale, and has no price either`, 'consistent')
}
/* Momentum specifically, because it is the one mid-flight. Delete this pair
   in the same change that puts it on sale. */
ok(!TIERS_ON_SALE.includes('momentum'), 'momentum is NOT on sale yet', 'no price, nothing on the marketing site')
ok(Boolean(TIER_EXPERIENCE.momentum), 'but the product already knows what it would be')

/* ── 4. Paying more never buys less ────────────────────────────────────── */
console.log('\nPAYING MORE NEVER BUYS A WORSE PROMISE\n')
/* The ladder, in price order. Each rung must be at least as good as the one
   below it on every promise a client can actually measure. */
const coached = TIER_ORDER.filter((t) => isCoached(t))
for (let i = 0; i < coached.length - 1; i++) {
  const lower = TIER_EXPERIENCE[coached[i]]
  const upper = TIER_EXPERIENCE[coached[i + 1]]
  const l = lower.responseHours ?? Infinity
  const u = upper.responseHours ?? Infinity
  ok(u <= l, `${coached[i + 1]} answers at least as fast as ${coached[i]}`, `${u}h vs ${l}h`)
  ok(
    upper.includes.length >= lower.includes.length,
    `${coached[i + 1]} promises at least as much as ${coached[i]}`,
    `${upper.includes.length} vs ${lower.includes.length} bullets`
  )
  ok(
    !(lower.coachInitiates && !upper.coachInitiates),
    `and does not take away the coach reaching out`
  )
}
/* The uncoached plan must not quietly out-promise a paid one. */
ok(!TIER_EXPERIENCE.blueprint.weeklyCheckIn, 'the self-guided plan has no check-in', 'that is what the paid ones sell')
ok(TIER_SCHEDULING.blueprint.weekly.length === 0, 'and books no calls')
/* Momentum's whole margin is that it books nothing. A welcome call per
   client per month is the product. */
ok(
  TIER_SCHEDULING.momentum.weekly.length === 0 && TIER_SCHEDULING.momentum.onboardingSlug === null,
  'momentum books no calls at all',
  'written check-in only — a call would eat the price'
)

console.log(failed === 0 ? '\nAll membership checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
