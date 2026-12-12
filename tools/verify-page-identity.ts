/* EVERY PAGE USED TO TELL GOOGLE IT WAS THE HOMEPAGE
 *
 * Measured on the live site on 11 December 2026:
 *
 *   /              canonical https://ajmfit.com   "AJM Fit, Personal Training..."
 *   /about         canonical https://ajmfit.com   "AJM Fit, Personal Training..."
 *   /work-with-me  canonical https://ajmfit.com   "AJM Fit, Personal Training..."
 *   /apply         canonical https://ajmfit.com   "AJM Fit, Personal Training..."
 *   /find-my-plan  canonical https://ajmfit.com   "AJM Fit, Personal Training..."
 *
 * A canonical pointing somewhere else is a page asking not to be indexed as
 * itself. Four pages were asking that, the pricing page among them, so
 * somebody searching for what AJM Fit charges could not be shown the page
 * that answers it. All four also carried the site's own title, so even
 * indexed they would have been indistinguishable in a list of results.
 *
 * The cause was not a mistake on those pages. It was the root layout's
 * `alternates: { canonical: '/' }` being inherited, and the pages being
 * client components, which cannot export metadata at all. Each now has a
 * server layout beside it that does nothing but carry its identity.
 *
 * THIS CHECK IS BIDIRECTIONAL, like verify-alignment. A new public page must
 * either be in the sitemap, or declare `robots: { index: false }`, or be
 * named below with a reason. A page in none of those fails, so the decision
 * has to be made by a person on purpose. /find-my-plan -- the homepage's
 * primary call to action -- was in no sitemap at all, and nothing caught it
 * because nothing was looking.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-page-identity.ts
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

const SITE = 'app/(site)'

/* Public pages deliberately kept out of the sitemap, and why. Pages that say
 * so themselves, with robots index:false, do not need an entry here. */
const NOT_INDEXED: ReadonlyArray<readonly [string, string]> = [
  ['/members', 'the client login; robots.txt disallows it'],
  ['/members/reset', 'reached only from an emailed link'],
  ['/blog/[slug]', 'dynamic; real posts are added from Kit at build'],
]

const routes: string[] = []
const walk = (dir: string, prefix = '') => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      /* (groups) do not appear in the URL; _private folders make no route. */
      if (entry.startsWith('_')) continue
      walk(full, entry.startsWith('(') ? prefix : `${prefix}/${entry}`)
    } else if (entry === 'page.tsx') {
      routes.push(prefix === '' ? '/' : prefix)
    }
  }
}
walk(SITE)
routes.sort()

const fileOf = (route: string, name: string) => join(SITE, route.slice(1), name)

/* A page carrying robots index:false has already been decided, in the page
 * itself. That is a better record than a list in another file. */
const declaresNoIndex = (route: string): boolean =>
  route !== '/' &&
  ['page.tsx', 'layout.tsx']
    .map((n) => fileOf(route, n))
    .some((f) => existsSync(f) && /index:\s*false/.test(readFileSync(f, 'utf8')))

const sitemapSrc = existsSync('app/sitemap.ts') ? readFileSync('app/sitemap.ts', 'utf8') : ''
const listed = [...sitemapSrc.matchAll(/\$\{SITE_URL\}([a-z0-9/-]*)`/g)].map((m) => m[1] || '/')

ok(sitemapSrc.length > 0, 'the sitemap is generated', 'app/sitemap.ts')

const excluded = [...NOT_INDEXED.map(([r]) => r), ...routes.filter(declaresNoIndex)]

const unruled = routes.filter((r) => listed.indexOf(r) === -1 && excluded.indexOf(r) === -1)
ok(
  unruled.length === 0,
  'every public page is in the sitemap or deliberately kept out',
  unruled.length ? `decide and list: ${unruled.join(', ')}` : `${routes.length} pages, all placed`,
)

const contradictory = excluded.filter((r) => listed.indexOf(r) !== -1)
ok(contradictory.length === 0, 'nothing is both kept out and listed', contradictory.join(', '))

/* THE ONE THAT MATTERS: no indexable page may claim to be the homepage. */
const canonicalOf = (route: string): string | null => {
  if (route === '/') return '/'
  for (const f of [fileOf(route, 'layout.tsx'), fileOf(route, 'page.tsx')]) {
    if (!existsSync(f)) continue
    const m = readFileSync(f, 'utf8').match(/canonical:\s*'([^']*)'/)
    if (m) return m[1]
  }
  return null /* inherits the root's '/' */
}

const indexable = routes.filter((r) => excluded.indexOf(r) === -1)
const impostors = indexable
  .filter((r) => r !== '/')
  .map((r) => [r, canonicalOf(r)] as const)
  .filter(([r, c]) => c === null || c !== r)
  .map(([r, c]) => `${r} says ${c === null ? "nothing, so inherits '/'" : `'${c}'`}`)
ok(
  impostors.length === 0,
  'no page tells Google it is the homepage',
  impostors.length ? impostors.join('; ') : `${indexable.length} pages each claim their own URL`,
)

const claims = indexable.map((r) => canonicalOf(r) ?? '/')
const dupes = [...new Set(claims.filter((c, i) => claims.indexOf(c) !== i))]
ok(dupes.length === 0, 'no two pages claim the same URL', dupes.join(', '))

/* Each indexable page needs its own title, or results look identical. */
const titleless = indexable
  .filter((r) => r !== '/')
  /* A server page can carry its own metadata; a client page needs the
   * layout beside it. Either is fine -- what matters is that one of them
   * names the page. /blog does it in page.tsx and was wrongly flagged. */
  .filter((r) =>
    !['layout.tsx', 'page.tsx']
      .map((n) => fileOf(r, n))
      .some((f) => existsSync(f) && /title:\s*'/.test(readFileSync(f, 'utf8'))),
  )
ok(titleless.length === 0, 'each page carries its own title', titleless.join(', '))

/* The count in the copy must match the plans actually rendered. */
const wwm = join(SITE, 'work-with-me', 'page.tsx')
if (existsSync(wwm)) {
  const raw = readFileSync(wwm, 'utf8')
  /* Counted by the id each plan carries, not by line shape: a count that
   * depends on formatting misses a plan added on one line, which is exactly
   * how this check first failed its own regression test. */
  const plans = (raw.match(/\bid:\s*'[a-z-]+'/g) || []).length
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }
  const claimed = raw.match(/\b(One|Two|Three|Four|Five|Six)\s+(?:plans?|tiers?)\b/i)
  ok(
    !claimed || words[claimed[1].toLowerCase()] === plans,
    'the page says how many plans it actually shows',
    claimed ? `copy says "${claimed[0]}", page renders ${plans}` : 'no count in the copy',
  )

  /* Comments blanked, newlines kept, so line numbers stay true. */
  const prose = raw
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead: string) => lead + ' '.repeat(m.length - lead.length))
  /* Only text between JSX tags reaches a screen. `const tiers = []` does not,
   * and reading code as copy is a mistake this suite has already made twice. */
  const onScreen = prose
    .split('\n')
    .map((line, i) => [line, i + 1] as const)
    .filter(([line]) => /<[^<>]*>[^<>{}]*\btiers?\b[^<>{}]*</i.test(line) || /^[^<>{}]*\btiers?\b[^<>{}]*<\//i.test(line.trim()))
    .map(([, n]) => `${wwm}:${n}`)
  ok(
    onScreen.length === 0,
    'the word on the screen is plans, not the internal one',
    onScreen.length ? onScreen.join(', ') : 'no customer-facing "tier"',
  )
}

console.log(
  `\n(${routes.length} public pages: ${indexable.length} indexable, ${excluded.length} held back on purpose)`,
)
console.log(failed === 0 ? '\nAll page identity checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`)
process.exit(failed === 0 ? 0 : 1)
