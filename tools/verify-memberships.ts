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
import { TIER_LABELS, TIER_ORDER, TIERS_ON_SALE, TIER_PRICES, type Tier, TIERS_SELF_SERVE } from '@/lib/stripe/catalog'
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
/* Momentum went on sale 30 Nov 2026. These two used to assert the opposite —
   that it had no price and was on no page — and were marked to be deleted in
   the same change that launched it. This is that change. */
ok(TIERS_ON_SALE.includes('momentum'), 'momentum is on sale', `$${TIER_PRICES.momentum.monthly}/month`)
ok(TIER_PRICES.momentum.weekly === null, 'and is monthly only', 'one written check-in a week does not need a weekly bill')

/* ── THE PRICE SHOWN IS THE PRICE CHARGED ──────────────────────────────── */
console.log('\nWHAT THE SITE SAYS IS WHAT STRIPE TAKES\n')
/* The Accelerator price was typed out by hand in five files plus a sixth
   time, in cents, in the script that configures Stripe. Six copies of the
   number that decides what somebody pays, and nothing would have said a word
   if one had been missed — the site would simply have advertised a price
   Stripe did not charge.
   The script is the source of truth for Stripe because it is what runs
   against the live account. TIER_PRICES is what the product displays. This
   asserts they are the same number. */
const amounts = new Map<string, { monthly: number; weekly: number | null }>()
for (const m of stripeScript.matchAll(/id:\s*'([a-z-]+)'[^}]*?monthly:\s*(\d+),\s*weekly:\s*(\d+|null)/g)) {
  amounts.set(m[1], { monthly: Number(m[2]) / 100, weekly: m[3] === 'null' ? null : Number(m[3]) / 100 })
}
ok(amounts.size === TIERS_ON_SALE.length, 'the script prices exactly the plans on sale', `${amounts.size} of ${TIERS_ON_SALE.length}`)
for (const t of TIERS_ON_SALE) {
  const inStripe = amounts.get(t)
  const shown = TIER_PRICES[t]
  ok(inStripe != null && inStripe.monthly === shown.monthly, `${t}: shown and charged agree`, `$${shown.monthly} / $${inStripe?.monthly}`)
  ok(inStripe != null && inStripe.weekly === shown.weekly, `${t}: and the weekly figure too`, `${shown.weekly} / ${inStripe?.weekly}`)
}
/* The pricing page does not store a weekly price, it derives one as
   monthly / 4. A weekly figure that disagrees with that rule means the page
   advertises one number and the checkout charges another — which is exactly
   what a $65 weekly against a $249 month would have done. */
for (const t of TIERS_ON_SALE) {
  const p = TIER_PRICES[t]
  if (p.weekly == null) continue
  ok(p.weekly === Math.ceil(p.monthly / 4), `${t}: weekly matches the monthly/4 rule the page uses`, `$${p.weekly} vs $${Math.ceil(p.monthly / 4)}`)
}
/* NOBODY WRITES A PRICE OUT BY HAND ANY MORE.
   This is the check that stops the six copies coming back. A literal "$249"
   or "$19.97" in a screen is a number that will not move when the price
   does, and the failure is silent: the page keeps advertising the old
   figure while Stripe charges the new one.
   The catalogue and the Stripe script are the two places allowed to say a
   price, and they are asserted equal above. */
const priceLiterals: string[] = []
const live = Array.from(new Set([...TIERS_ON_SALE, ...TIER_ORDER].map((t) => TIER_PRICES[t].monthly)))
/* The coach's pricing brief is prose, not a screen. It compares AJM Fit to
   Future, Trainwell and Caliber by name and number, and the whole point of it
   is the figures on the day it was written — rewriting them from the live
   catalogue would silently rewrite the analysis. */
const PROSE = ['app/luffy/brief/']
for (const file of files) {
  const rel = relative(ROOT, file).replace(/\\/g, '/')
  if (rel === CATALOGUE || PROSE.some((p) => rel.startsWith(p))) continue
  let inBlockComment = false
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      /* Comments explain the history and are allowed to quote old prices —
         including the middle lines of a block comment, which do not start
         with a marker of their own. */
      const opens = line.includes('/*')
      const closes = line.includes('*/')
      const wasInside = inBlockComment
      if (opens && !closes) inBlockComment = true
      else if (closes) inBlockComment = false
      if (wasInside || opens || /^\s*(\*|\/\/)/.test(line)) return
      for (const amount of live) {
        const re = new RegExp(`\\$${String(amount).replace('.', '\\.')}(?![0-9])`)
        if (re.test(line)) priceLiterals.push(`${rel}:${i + 1}  $${amount}`)
      }
    })
}
ok(
  priceLiterals.length === 0,
  'no screen writes a price out by hand',
  priceLiterals.length ? `\n         ${priceLiterals.slice(0, 10).join('\n         ')}` : 'clean'
)

console.log('\nWHO CAN BUY WITHOUT ASKING\n')
/* The application gate is the single biggest thing between this business and
   a sale: the one plan you can buy on the spot has seventeen customers, and
   the two you must apply for have taken nineteen applications and made zero
   sales. So which plans are self-serve is a decision worth pinning. */
ok(TIERS_SELF_SERVE.every((t) => TIERS_ON_SALE.includes(t)), 'nothing is self-serve that is not on sale')
ok(TIERS_SELF_SERVE.includes('blueprint'), 'blueprint is self-serve', 'always has been')
ok(TIERS_SELF_SERVE.includes('momentum'), 'momentum is self-serve', 'it books no calls, so there is nothing to vet')
/* The two that commit real hours stay gated, and that IS a reason, unlike
   "we have not got round to it". */
for (const t of ['accelerator', 'full-experience'] as Tier[]) {
  ok(!TIERS_SELF_SERVE.includes(t), `${t} still applies first`, 'it commits the coach’s calendar')
  ok(TIER_SCHEDULING[t].onboardingSlug !== null, `and it really does book a call`, TIER_SCHEDULING[t].onboardingSlug ?? 'none')
}
/* The rule used to be a string match on the plan's NAME. A name is a label
   somebody rewords, and the day they did, the only buyable plan would have
   quietly stopped being buyable. */
const pricingSrc = readFileSync(join(ROOT, 'components/sections/Pricing.tsx'), 'utf8')
/* Code lines only. The comment above the fix quotes the old condition
   verbatim, which is the point of it, and a check that cannot tell prose
   from code would fail on its own explanation. */
const pricingCode = pricingSrc
  .split('\n')
  .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
  .join('\n')
ok(!/tier\.name === 'The Blueprint'/.test(pricingCode), 'the pricing page no longer decides by plan name')
ok(/tier\.selfServe/.test(pricingSrc), 'it reads the catalogue instead')
/* A self-serve plan with no Stripe price is a button that fails in front of
   a customer. */
for (const t of TIERS_SELF_SERVE) {
  ok(priced.includes(t), `${t} is self-serve AND has a price to charge`, priced.includes(t) ? '' : 'NO PRICE')
}

/* And the ladder climbs. Four plans is the first time it could not. */
for (let i = 0; i < TIER_ORDER.length - 1; i++) {
  const a = TIER_PRICES[TIER_ORDER[i]].monthly
  const b = TIER_PRICES[TIER_ORDER[i + 1]].monthly
  ok(b > a, `${TIER_ORDER[i + 1]} costs more than ${TIER_ORDER[i]}`, `$${a} -> $${b}`)
}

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
