/**
 * Claims the customer sees must be claims the data supports.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-marketing-claims.ts
 *
 * WHAT WAS WRONG. A "Most Popular" ribbon sat on The Accelerator, which has
 * ZERO active subscriptions. The Blueprint has all 18. It was a claim about
 * customers made against the customer data, and the brief forbids it in terms:
 * do not label a membership as most popular unless actual customer data
 * supports that claim.
 *
 * It had been removed from components/sections/Pricing.tsx in an earlier pass,
 * with a careful comment explaining why -- and TWO MORE COPIES were left live,
 * on /work-with-me and in the intake form. The one on /work-with-me was visible
 * on the public pricing page on 19 December 2026 and was found by opening the
 * page in a browser, not by reading the code.
 *
 * That is the lesson this file encodes: removing a claim from the place you
 * happen to be looking at does not remove the claim. So the check sweeps every
 * customer-facing file rather than the three that were wrong.
 *
 * SUBSCRIPTION COUNTS ARE NOT IN THE REPOSITORY, so this cannot verify that a
 * popularity badge is true -- only that none is being made. If a badge is ever
 * wanted back it needs a real figure behind it, and this check needs updating
 * to know where that figure comes from.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { TIER_PRICES, weeklyCostOverAYear } from '@/lib/stripe/catalog'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}

/* Comments in these files discuss the very claims being checked, so strip them
   first. Checks matching their own prose has bitten five times now. */
const codeOnly = (s: string): string =>
  s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')

/** Every file a customer can reach. The brief page is the coach's, and dated. */
const CUSTOMER_DIRS = ['app/(site)', 'components/sections', 'components/forms', 'components/ui']

function walk(dir: string): string[] {
  let out: string[] = []
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const e of entries) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (p.endsWith('.tsx') || p.endsWith('.ts')) out.push(p)
  }
  return out
}
const customerFiles = CUSTOMER_DIRS.flatMap(walk)

// ---- popularity and scarcity ---------------------------------------------
console.log('\nPOPULARITY AND SCARCITY\n')

ok(
  customerFiles.length >= 10,
  'there are customer-facing files to sweep',
  `${customerFiles.length} — if this is small the sweep below proves nothing`,
)

const POPULARITY = /most[\s-]*popular|best[\s-]*seller|bestselling|most[\s-]*chosen|fan[\s-]*favourite|fan[\s-]*favorite|#1 choice/i
const popularityHits = customerFiles.filter((f) => POPULARITY.test(codeOnly(readFileSync(f, 'utf8'))))
ok(
  popularityHits.length === 0,
  'no customer-facing file claims a plan is the most popular',
  `${popularityHits.join(', ')} — The Accelerator has 0 active subscriptions; The Blueprint has all 18`,
)

const SCARCITY = /only \d+ (spots?|places?|seats?) (left|remaining)|limited time only|ends tonight|\d+ people are viewing|selling fast/i
const scarcityHits = customerFiles.filter((f) => SCARCITY.test(codeOnly(readFileSync(f, 'utf8'))))
ok(scarcityHits.length === 0, 'and none manufactures scarcity', scarcityHits.join(', '))

/* The claim was removed three times across two passes. Name the files that
   carried it, so putting it back is loud rather than quiet. */
const CARRIED_IT = [
  'app/(site)/work-with-me/page.tsx',
  'components/forms/IntakeForm.tsx',
  'components/sections/Pricing.tsx',
]
for (const f of CARRIED_IT) {
  const src = readFileSync(f, 'utf8')
  ok(!POPULARITY.test(codeOnly(src)), `${f} still carries no popularity badge`)
  /* Case-insensitive on purpose: one of the notes writes it "MOST POPULAR".
     What matters is that somebody grepping the codebase for the badge lands on
     the explanation, not the capitalisation they happen to use. Safe to test
     against the raw source because the sweep above strips comments first, so
     this cannot be what makes the sweep pass. */
  ok(
    /most popular/i.test(src),
    `${f} keeps the note saying why`,
    'the comment is the only thing stopping somebody adding it back in good faith',
  )
}

// ---- prices are not written out by hand ----------------------------------
console.log('\nPRICES ARE NOT WRITTEN OUT BY HAND\n')

/* verify-memberships already checks the catalog against Stripe. What it cannot
   see is a page that bypasses the catalog and prints a number of its own. */
const LIVE_PRICES = [
  String(TIER_PRICES.blueprint.monthly),
  String(TIER_PRICES.momentum.monthly),
  String(TIER_PRICES.accelerator.monthly),
  String(TIER_PRICES['full-experience'].monthly),
]
const hardCoded: string[] = []
for (const f of customerFiles) {
  const src = codeOnly(readFileSync(f, 'utf8'))
  for (const p of LIVE_PRICES) {
    const re = new RegExp('\\$\\s*' + p.replace('.', '\\.') + '(?![0-9])')
    if (re.test(src)) hardCoded.push(`${f} prints $${p} literally`)
  }
}
ok(
  hardCoded.length === 0,
  'no customer-facing file prints a live price as a literal',
  `${hardCoded.join(' | ')} — it would go stale the next time a price moves`,
)

const pricingSrc = readFileSync('components/sections/Pricing.tsx', 'utf8')
ok(/TIER_PRICES/.test(pricingSrc), 'the pricing section reads the catalog')
/* Matches any expression divided by 4 inside a ceil, not just a bare
   identifier. The first version of this check used \w+ and sailed straight past
   Math.ceil(TIER_PRICES[id].monthly / 4) -- which is the exact code that used
   to be here. */
ok(
  !/Math\.(ceil|round|floor)\([^)]*\/\s*4\s*\)/.test(codeOnly(pricingSrc)),
  'and does not re-derive the weekly price',
  'deriving it gave the right answer by coincidence; move a monthly price and it quotes a figure Stripe does not charge',
)

// ---- weekly billing is not sold as cheaper -------------------------------
console.log('\nWEEKLY BILLING IS NOT SOLD AS CHEAPER\n')

/* The brief states the expected figures, so check against those rather than
   against whatever the code happens to produce. */
const acc = weeklyCostOverAYear('accelerator')
const full = weeklyCostOverAYear('full-experience')
ok(
  acc !== null && Math.abs(acc.perMonthAverage - 273) < 0.5,
  'The Accelerator paid weekly averages about $273 a month',
  acc ? acc.perMonthAverage.toFixed(2) : 'null',
)
ok(
  full !== null && Math.abs(full.perMonthAverage - 758.33) < 0.5,
  'The Full Experience paid weekly averages about $758.33 a month',
  full ? full.perMonthAverage.toFixed(2) : 'null',
)
ok(
  acc !== null && acc.yearlyExtraVsMonthly > 0 && full !== null && full.yearlyExtraVsMonthly > 0,
  'and weekly costs MORE over a year on both, not less',
  `${acc?.yearlyExtraVsMonthly} / ${full?.yearlyExtraVsMonthly}`,
)

const CHEAPER = /easier on the wallet|cheaper|save money|less per month|lower cost/i
const weeklyCheaper = customerFiles.filter((f) => {
  const src = codeOnly(readFileSync(f, 'utf8'))
  return /weekly/i.test(src) && CHEAPER.test(src)
})
ok(weeklyCheaper.length === 0, 'and nothing near the word "weekly" calls it cheaper', weeklyCheaper.join(', '))

// ---- the coach's pricing brief admits its age ----------------------------
console.log("\nTHE COACH'S PRICING BRIEF ADMITS ITS AGE\n")

/* It analyses $297 / $497 / $697. Two of those are no longer charged, and its
   verdict is "your pricing is correct". Left as prepared on purpose -- swapping
   today's numbers in would make its conclusions false in a new way -- so the
   banner carries the whole burden of saying so. */
const brief = readFileSync('app/luffy/brief/page.tsx', 'utf8')
ok(/Prepared April 2026/.test(brief), 'it still states when it was prepared')
ok(/no longer what AJM Fit charges/i.test(brief), 'and says outright that its prices are out of date')
/* IMPORTS it, rather than merely containing the words. Checking for the string
   alone passed when the banner declared its own local `const TIER_PRICES`,
   which is precisely the staleness this is meant to prevent. */
ok(
  /import\s*\{[^}]*TIER_PRICES[^}]*\}\s*from\s*'@\/lib\/stripe\/catalog'/.test(codeOnly(brief)),
  'and shows current prices from the catalog rather than retyping them',
  'a banner with hand-typed prices would go stale exactly like the report it is correcting',
)

/* Pinned to the rows that hold the analysed figures, not to the digits
   appearing somewhere in a 600-line file. Testing for /297/ anywhere passed
   when the pricing matrix was quietly rewritten to today's numbers, because
   297 still appeared in the prose further down. */
ok(
  /blueprint:\s*297\b/.test(brief) && /accelerator:\s*497\b/.test(brief),
  'while keeping the old figures it actually analysed',
  'silently updating them would make the analysis say things it never found',
)
ok(
  /\{\s*name:\s*'The Blueprint',\s*price:\s*297\b/.test(brief),
  'including in the tier cards it compares against competitors',
)

console.log(
  failed === 0
    ? '\nAll marketing claim checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`,
)
process.exit(failed === 0 ? 0 : 1)
