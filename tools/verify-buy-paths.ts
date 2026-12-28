/* DO THE TWO PAGES THAT SELL AGREE ABOUT WHAT YOU CAN BUY
 *
 * On 11 December 2026 the homepage sold The Momentum in one tap and
 * /work-with-me told you to apply and wait for the same $154 plan. Same
 * product, same price on both pages, two different ways to get it depending
 * on which page you happened to be standing on.
 *
 * Neither page was wrong on its own. The homepage derived everything from
 * `TIERS_SELF_SERVE` in lib/stripe/catalog.ts. /work-with-me asked
 * `tier.name === 'The Blueprint'`, a string typed when Blueprint was the
 * only plan you could buy. Momentum was added to the self-serve list, the
 * homepage followed because it reads the list, and the string did not,
 * because a string does not read anything.
 *
 * The second fault in the same place: that page's checkout link passed no
 * `tier` at all and relied on the route defaulting to `?? 'blueprint'`. It
 * was correct only while exactly one plan could reach the branch. The
 * agreement between the link and the default lived in two files that had
 * never met, and nothing would have complained when it broke — the customer
 * would simply have been charged for the wrong plan.
 *
 * THE RULE: which plans are self-serve is decided in the catalog and read
 * everywhere else, and every checkout link names the tier it is selling.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-buy-paths.ts
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { TIERS_SELF_SERVE, TIERS_ON_SALE, TIER_LABELS } from '@/lib/stripe/catalog'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${!cond && extra ? '  — ' + extra : ''}`)
}

const walk = (dir: string): string[] => {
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
    else if (/\.(ts|tsx)$/.test(p)) out.push(p)
  }
  return out
}
const rel = (p: string) => p.split(String.fromCharCode(92)).join('/')

/* The first run of this flagged three places, and two were its own prose:
   a doc comment in app/studio/page.tsx explaining the redirect, and the
   comment on /work-with-me that QUOTES the faulty condition it replaced. A
   check that reads commentary as code punishes writing things down, so the
   comments go before the scan. Blanked rather than deleted, character for
   character, so every reported line number still points where it says. */
const stripComments = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    // A `//` straight after a colon is a URL scheme, not a comment.
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead: string) => lead + ' '.repeat(m.length - lead.length))

/* Everywhere a visitor can be sold something. */
const surfaces = [
  'components/sections/Pricing.tsx',
  'app/(site)/work-with-me/page.tsx',
]

console.log('\nEVERY CHECKOUT LINK NAMES THE TIER IT SELLS')

const allFiles = walk('app').concat(walk('components')).filter((f) => !rel(f).includes('/api/'))
const bareLinks: string[] = []
for (const file of allFiles) {
  const src = stripComments(readFileSync(file, "utf8"))
  src.split('\n').forEach((line, i) => {
    if (!/checkout-blueprint/.test(line)) return
    if (/checkout-blueprint\?tier=/.test(line)) return
    bareLinks.push(`${rel(file)}:${i + 1}`)
  })
}
ok(
  bareLinks.length === 0,
  'no checkout link leans on the route defaulting to blueprint',
  bareLinks.join('  ') || 'every link passes ?tier=',
)

console.log('\nAND BOTH SELLING PAGES READ THE SAME LIST')

for (const file of surfaces) {
  const src = stripComments(readFileSync(file, "utf8"))
  ok(
    /TIERS_SELF_SERVE/.test(src),
    `${file} decides self-serve from the catalog`,
    /TIERS_SELF_SERVE/.test(src) ? 'reads TIERS_SELF_SERVE' : 'does not read the list, so it cannot follow it',
  )

  /* A hardcoded plan NAME used as a condition is how the two pages came
     apart. Comparing a label to decide behaviour is the fault; printing one
     is fine, so only comparisons count. */
  const labelCompares: string[] = []
  src.split('\n').forEach((line, i) => {
    for (const label of Object.values(TIER_LABELS)) {
      if (new RegExp(`[=!]==\\s*['"\`]${label}['"\`]|['"\`]${label}['"\`]\\s*[=!]==`).test(line)) {
        labelCompares.push(`${rel(file)}:${i + 1} compares against "${label}"`)
      }
    }
  })
  ok(
    labelCompares.length === 0,
    `${file} decides nothing by comparing a plan's printed name`,
    labelCompares.join('  ') || 'no name comparisons',
  )
}

/* AND THE APPLICATION FORM AGREES WITH BOTH
 *
 * The third place the same drift was hiding, found by filling the form in a
 * browser rather than reading it. IntakeForm offered four plans and its zod
 * schema allowed three: `z.enum(['blueprint','accelerator','full-experience'])`,
 * typed out when Momentum did not exist. Choosing The Momentum and pressing
 * Submit showed the customer, in red, under the plan they had just picked:
 *
 *   Invalid enum value. Expected 'blueprint' | 'accelerator' |
 *   'full-experience', received 'momentum'
 *
 * A $154 application, blocked, with a programmer's error message as the
 * explanation. Nothing failed, nothing was logged, and the form looked
 * perfectly healthy to anybody who tested it with the default choice.
 */
console.log('\nAND THE APPLICATION FORM OFFERS WHAT THE CATALOG SELLS')
{
  const file = 'components/forms/IntakeForm.tsx'
  const src = stripComments(readFileSync(file, 'utf8'))

  /* Reported either way round, because the first version of this printed
     "found a typed-out list" on a PASS — it was matching the perfectly
     good z.enum(['monthly','weekly']) next door. */
  const readsCatalog = /z\.enum\(\s*TIERS_ON_SALE/.test(src)
  ok(
    readsCatalog,
    `${file} takes its allowed plans from the catalog`,
    readsCatalog ? 'reads TIERS_ON_SALE' : 'the plan enum is typed out, which is what rotted last time',
  )

  /* And the radio buttons somebody actually picks from cover the same set,
     so the drift cannot simply move to the other side of the form. */
  const offered = [...src.matchAll(/value:\s*'([a-z-]+)'/g)].map((m) => m[1])
  const missing = TIERS_ON_SALE.filter((t) => offered.indexOf(t) === -1)
  ok(
    missing.length === 0,
    'and offers every one of them as a choice',
    missing.length ? `not offered: ${missing.join(', ')}` : TIERS_ON_SALE.join(', '),
  )

  /* "Tier" is the word this codebase uses. The site says plan, and the
     customer should never meet the internal one. */
  const jargon: string[] = []
  src.split('\n').forEach((line, i) => {
    /* Text the customer READS, so no braces: `>{errors.tier.message}<` is a
       field name in a JSX expression, not a word on the screen, and the
       first version of this flagged it. */
    if (/>[^<>{}]*\btiers?\b[^<>{}]*</i.test(line)) jargon.push(`${rel(file)}:${i + 1} heading`)
    /* `error` is zod 4's unified key, which replaced required_error and
       invalid_type_error. Without it here the rename would have quietly
       ended this check: the message would go unread and nothing fail. */
    if (/(?:required_error|invalid_type_error|error|message):\s*'[^']*\btiers?\b/i.test(line)) {
      jargon.push(`${rel(file)}:${i + 1} message`)
    }
  })
  ok(
    jargon.length === 0,
    'and says "plan" to the customer, never the internal word',
    jargon.join('  ') || 'no jargon in headings or messages',
  )
}

/* ---------------------------------------------------------------------------
 * EVERY LAYER THAT VALIDATES A PLAN, NOT JUST THE ONE
 *
 * The Momentum went on sale. THREE layers check the plan a person picks:
 * the form, the API route behind it, and a CHECK constraint in Postgres.
 * Only the form was updated, and this check could not see the other two:
 * `allFiles` above deliberately filters out /api/, and nothing here read
 * supabase/migrations at all.
 *
 * So this file passed, for months, on a product where choosing The Momentum
 * on the application form returned 422 and told the customer to check
 * answers that were perfectly correct. The bug it was written to catch had
 * simply moved one layer down, into the blind spot.
 *
 * A check that covers one of three layers reports the health of one third of
 * the thing. These cover the rest.
 * ------------------------------------------------------------------------ */

console.log('\nEVERY LAYER ALLOWS EVERY PLAN THAT IS ON SALE')

{
  /* 1. The API route behind the form. */
  const file = 'app/api/apply/route.ts'
  const src = stripComments(readFileSync(file, 'utf8'))
  const readsCatalog = /z\.enum\(\s*TIERS_ON_SALE/.test(src)
  ok(
    readsCatalog,
    `${file} takes its allowed plans from the catalog`,
    readsCatalog ? '' : 'the plan enum is typed out here, which is the layer that was missed last time',
  )

  /* 2. No route anywhere types out a plan list that is missing one. */
  const apiFiles = walk('app').filter((f) => rel(f).includes('/api/'))
  const stale: string[] = []
  for (const f of apiFiles) {
    const body = stripComments(readFileSync(f, 'utf8'))
    for (const m of body.matchAll(/z\.enum\(\s*\[([^\]]*)\]/g)) {
      const items = [...m[1].matchAll(/'([a-z-]+)'/g)].map((x) => x[1])
      /* Only a list that is TRYING to be the plan list: it names at least one
         plan and is not some unrelated enum like ['monthly','weekly']. */
      if (!items.some((i) => TIERS_ON_SALE.indexOf(i as never) !== -1)) continue
      const missing = TIERS_ON_SALE.filter((t) => items.indexOf(t) === -1)
      if (missing.length) stale.push(`${rel(f)} omits ${missing.join(', ')}`)
    }
  }
  ok(stale.length === 0, 'and no API route types out a plan list that is missing one', stale.join('  '))

  /* 3. Postgres. The last migration to define the constraint wins, so they are
   *    read in filename order and the final word is the one checked. */
  const migDir = 'supabase/migrations'
  const migs = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()
  let listed: string[] | null = null
  let from = ''
  for (const f of migs) {
    const sql = readFileSync(join(migDir, f), 'utf8')
    /* Anchored on the CHECK clause, not on "tier in (...)" anywhere in the
       file. The loose version matched s.tier in ('momentum', ...) inside
       the check-in entitlement function of a LATER migration, decided that
       was the applications constraint, and reported that applications for
       The Blueprint were rejected -- against a database where they are
       fine. A pattern that matches the right words in the wrong statement
       is how a check starts lying about a system that works. */
    for (const m of sql.matchAll(/check\s*\(\s*tier\s+in\s*\(([^)]*)\)/gi)) {
      listed = [...m[1].matchAll(/'([a-z-]+)'/g)].map((x) => x[1])
      from = f
    }
  }
  ok(listed !== null, 'the applications table has a plan constraint to check', listed ? '' : 'no tier CHECK found in any migration')
  if (listed) {
    const missing = TIERS_ON_SALE.filter((t) => listed!.indexOf(t) === -1)
    ok(
      missing.length === 0,
      `and Postgres accepts every plan on sale (per ${from})`,
      missing.length
        ? `the constraint rejects: ${missing.join(', ')} — an application for it fails AFTER the users row is written`
        : '',
    )
  }

  /* 4. The hand-written database types, which are what the insert is checked
   *    against at compile time. */
  const types = readFileSync('types/supabase.ts', 'utf8')
  const unions = [...types.matchAll(/tier:\s*((?:'[a-z-]+'\s*\|\s*)*'[a-z-]+')/g)].map((m) =>
    [...m[1].matchAll(/'([a-z-]+)'/g)].map((x) => x[1]),
  )
  const badUnion = unions
    .map((u) => TIERS_ON_SALE.filter((t) => u.indexOf(t) === -1))
    .filter((miss) => miss.length)
  ok(
    unions.length > 0 && badUnion.length === 0,
    'and the database types know about every plan',
    unions.length === 0 ? 'no tier union found in types/supabase.ts' : `missing: ${badUnion[0]?.join(', ')}`,
  )
}

console.log(`\n(the catalog currently sells ${TIERS_SELF_SERVE.length} plans without an application: ${TIERS_SELF_SERVE.join(', ')})`)
console.log(failed === 0 ? '\nAll buy-path checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
