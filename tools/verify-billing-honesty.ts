/* WHAT THE PRICING PAGE SAYS PAYING WEEKLY COSTS, AND WHAT IT COSTS
 *
 * The page offered a Monthly / Weekly toggle and told anyone who picked
 * Weekly that it was:
 *
 *     "Billed weekly, same program, easier on the wallet"
 *
 * One payment is smaller. The year is dearer, because there are 52 weeks and
 * not 48:
 *
 *     The Accelerator      $63 x 52  = $3,276   vs  $249 x 12 = $2,988
 *     The Full Experience  $175 x 52 = $9,100   vs  $697 x 12 = $8,364
 *
 * So weekly costs $288 and $736 more a year. "Easier on the wallet" is a
 * claim about money that is the wrong way round, on the one number a weekly
 * buyer cannot work out from the price in front of them.
 *
 * The page now states the yearly figure on each card. This check does the
 * arithmetic itself from the catalog -- it does not trust the helper it is
 * checking, and it does not match on wording. If a price moves, the figures
 * move with it and the check still holds.
 *
 * It also guards two other ways the page can mislead:
 *
 *  - The weekly price used to be Math.ceil(monthly / 4), which returns 63 and
 *    175 -- the right answers, by coincidence. Change a monthly price and the
 *    page quotes a weekly figure Stripe does not charge.
 *  - "MOST POPULAR" sat on The Accelerator. Momentum has never been sold, so
 *    there was no ranking for it to lead. A claim about customers needs
 *    customers.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-billing-honesty.ts
 */
import { readFileSync } from 'node:fs'
import { TIER_PRICES, TIERS_ON_SALE, weeklyCostOverAYear, type Tier } from '@/lib/stripe/catalog'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${!cond && extra ? '  — ' + extra : ''}`)
}

const PAGE = 'components/sections/Pricing.tsx'

/* Comments are stripped before anything textual is searched.

   Without this, the check failed on its first run -- against correct code.
   The page now carries comments EXPLAINING the old formula and quoting the
   old "easier on the wallet" wording, so a raw search finds both and
   reports a page that has been fixed as a page that is broken. A check
   that cannot tell code from a note about code reads the wrong document.

   The ':' guard keeps a URL's "//" from being treated as a comment. */
const stripComments = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead: string) => lead + ' '.repeat(m.length - lead.length))

const raw = readFileSync(PAGE, 'utf8')
const src = stripComments(raw)

// ---- 1. the helper's arithmetic, done independently --------------------

for (const tier of TIERS_ON_SALE) {
  const weekly = TIER_PRICES[tier].weekly
  const got = weeklyCostOverAYear(tier)

  if (weekly === null) {
    ok(got === null, `${tier} has no weekly price, and the helper says so`)
    continue
  }

  /* Worked out here from first principles: 52 payments a year, compared with
     12 monthly ones. If this disagrees with the helper, one of us is wrong
     and the page is quoting whichever it happens to use. */
  const yearlyWeekly = weekly * 52
  const yearlyMonthly = TIER_PRICES[tier].monthly * 12
  const expectedPerMonth = yearlyWeekly / 12
  const expectedExtra = yearlyWeekly - yearlyMonthly

  ok(got !== null, `${tier} has a weekly cost to report`)
  if (!got) continue

  ok(
    Math.abs(got.perMonthAverage - expectedPerMonth) < 0.005,
    `${tier}: monthly average of weekly billing is right`,
    `says $${got.perMonthAverage.toFixed(2)}, arithmetic gives $${expectedPerMonth.toFixed(2)}`,
  )
  ok(
    got.yearlyExtraVsMonthly === expectedExtra,
    `${tier}: the yearly extra over monthly is right`,
    `says $${got.yearlyExtraVsMonthly}, arithmetic gives $${expectedExtra}`,
  )
  /* The direction matters more than the amount. If weekly ever becomes the
     cheaper option this check should fail loudly rather than quietly keep
     telling people it is dearer. */
  ok(
    expectedExtra > 0,
    `${tier}: weekly is still the dearer way to pay`,
    `weekly is now $${-expectedExtra} CHEAPER a year — the page's wording needs to change with it`,
  )
}

// ---- 2. the page reads prices rather than inventing them ---------------

ok(
  !/Math\.ceil\(\s*monthly\s*\/\s*4\s*\)/.test(src),
  'the weekly price is not derived from the monthly one',
  'Math.ceil(monthly / 4) is back — it agrees with the catalog today and will not after any price change',
)
ok(
  /TIER_PRICES\[id\]\.weekly|TIER_PRICES\[tier\.id[^\]]*\]\.weekly/.test(src),
  'the weekly price is read from the catalog',
)

// ---- 3. the page does not claim the dearer option is cheaper -----------

const cheapClaims = [
  'easier on the wallet',
  'cheaper',
  'save money by paying weekly',
  'same total',
  'costs the same',
]
const found = cheapClaims.filter((c) => src.toLowerCase().includes(c))
ok(
  found.length === 0,
  'the page makes no claim that weekly is cheaper or the same',
  found.length ? `found: "${found.join('", "')}"` : '',
)

/* And it says the real figure, not just an absence of the false one. The
   numbers are interpolated at runtime, so what is checked is that the card
   reads them from the helper rather than carrying a hard-coded total that
   would rot the moment a price moved. */
ok(
  /weeklyTruth/.test(src) && /perMonthAverage/.test(src) && /yearlyExtraVsMonthly/.test(src),
  'and states the yearly cost of weekly billing on the card',
  'the disclosure is missing, so a weekly buyer still cannot see the difference',
)

// ---- 4. no unmeasured claim about other customers ----------------------

const popular = src.toLowerCase().match(/most popular/g)
const live = /\{tier\.featured && \(/.test(src) && popular !== null
ok(
  !live,
  'no plan is labelled most popular without data to support it',
  'a MOST POPULAR badge is rendering again; nothing in the product measures which plan sells most',
)

console.log(
  `\n(figures checked against the catalog: ${TIERS_ON_SALE.filter((t) => TIER_PRICES[t as Tier].weekly !== null)
    .map((t) => `${t} $${TIER_PRICES[t as Tier].weekly}/wk`)
    .join(', ')})`,
)
console.log(failed === 0 ? '\nAll billing honesty checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
