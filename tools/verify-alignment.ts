/* WHICH SECTIONS ARE CENTRED, AND WHY IT IS NOT ALL OF THEM
 *
 * On 11 December 2026 every one of the homepage's seven sections was
 * centred, each announcing itself the same way: small eyebrow, big heading,
 * content, centred bar. Section after section with the same rhythm, so
 * nothing on the page felt like a change of gear and nothing claimed to
 * matter more than anything else.
 *
 * The obvious cure — left-align the page — would have been wrong. Five of
 * those seven sections EARN their centring. The hero is a poster. The
 * scripture is a pull quote. The testimonial is somebody speaking. The
 * newsletter and the final call to action each ask for exactly one thing.
 * Centring a single statement is right, and stripping it out would have
 * cost the page its character to satisfy a scorecard.
 *
 * The two that did not earn it were the two you SCAN: the problem cards and
 * the pricing table. Both had a centred header sitting over left-aligned
 * cards, so the header and the content under it disagreed about where the
 * section's edge was.
 *
 * THE RULE: a section that makes ONE statement is centred. A section you
 * scan and compare within is left-aligned, sharing its left edge with the
 * cards beneath it.
 *
 * This check defends the rule in BOTH directions on purpose. A check that
 * only stopped centring from coming back would leave the opposite drift
 * wide open — somebody tidying up by left-aligning the lot, which is the
 * mistake this rule exists to prevent. So the statement sections are
 * asserted to KEEP their centring, and a new section that is in neither
 * list fails rather than being quietly skipped: the rule should have to be
 * applied to it, by a person, on purpose.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-alignment.ts
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

const DIR = 'components/sections'

/* Sections that make one statement. Centring is correct here. */
const STATEMENT = [
  ['Hero.tsx', 'a poster: one headline, one choice'],
  ['Scripture.tsx', 'a pull quote'],
  ['Testimonial.tsx', 'somebody speaking'],
  ['Newsletter.tsx', 'asks for one thing, an email address'],
  ['FinalCTA.tsx', 'asks for one thing, the first session'],
] as const

/* Sections you scan and compare within. These align left with their cards. */
const SCANNING = [
  ['PainSection.tsx', 'four problems to recognise yourself in'],
  ['Pricing.tsx', 'four plans to compare'],
] as const

const read = (f: string) => readFileSync(join(DIR, f), 'utf8')

/* The section HEADER is the block that holds the <h2>. Centring further
   down — a badge on a card, the payoff line the problem cards arrive at —
   is a different decision and is not what this rule is about. */
const headerBlock = (src: string): string => {
  const h2 = src.indexOf('<h2')
  if (h2 === -1) return ''
  const from = src.lastIndexOf('<motion.div', h2)
  return src.slice(from === -1 ? 0 : from, h2)
}

console.log('SECTIONS THAT MAKE ONE STATEMENT KEEP THEIR CENTRING')
for (const [file, why] of STATEMENT) {
  const src = read(file)
  ok(/text-center/.test(src), `${file} is still centred`, why)
}

console.log('\nAND SECTIONS YOU SCAN ALIGN WITH THE CARDS UNDER THEM')
for (const [file, why] of SCANNING) {
  const header = headerBlock(read(file))
  ok(header !== '', `${file} has a header to check`, why)
  ok(
    !/text-center/.test(header),
    `${file} header is not centred over its left-aligned cards`,
    header === '' ? 'no header found' : why,
  )
}

/* A new section must be given the rule rather than slipping past it. */
console.log('\nAND EVERY SECTION HAS BEEN GIVEN THE RULE')
const known = new Set<string>([...STATEMENT, ...SCANNING].map(([f]) => f))
const present = readdirSync(DIR).filter((f) => f.endsWith('.tsx'))
const unruled = present.filter((f) => !known.has(f))
ok(
  unruled.length === 0,
  'no section is missing from both lists in this file',
  unruled.length ? `decide and list: ${unruled.join(', ')}` : `${present.length} sections, all placed`,
)

console.log(
  `\n(${STATEMENT.length} statement sections centred, ${SCANNING.length} scanning sections aligned left)`,
)

console.log(failed === 0 ? '\nAll alignment checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`)
process.exit(failed === 0 ? 0 : 1)
