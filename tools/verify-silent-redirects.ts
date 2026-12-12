/* DOES ANY API ROUTE SEND SOMEBODY BACK WITH A MESSAGE NOBODY READS
 *
 * `app/api/stripe/checkout-blueprint/route.ts` gives up in three different
 * ways and all three finish the same: a 303 back to the marketing site
 * carrying `?checkout=unavailable`. Nothing in `app/(site)` or `components`
 * read that parameter. Grep the whole marketing site for `searchParams` and
 * the only hit was `blueprint/welcome` reading `session_id`.
 *
 * So the sequence on 11 December 2026 was: a visitor presses the button on
 * a paid plan, Stripe cannot be reached or the tier has no live price, the
 * page reloads, the page looks completely normal, and a word they will
 * never see is added to the address bar. From their side it is not an
 * error. It is a button that does nothing, on the one page where the
 * business takes money.
 *
 * That fault is invisible to every other check in this repository. It is
 * not a contrast ratio, not a tap target, not a type error, and no page
 * renders wrongly — the information simply is not there. Only the pairing
 * of two files reveals it, which is what this reads.
 *
 * THE RULE: if an API route redirects to a page with a query parameter,
 * some component has to read that parameter. Setting one and reading none
 * is a message written to nobody.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-silent-redirects.ts
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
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

console.log('\nREDIRECTS THAT CARRY A MESSAGE')

/* Only redirects back into the site count. An external one (Stripe's own
   checkout URL) is not ours to render. */
const apiFiles = walk('app/api')
type Found = { param: string; value: string; where: string }
const set: Found[] = []

for (const file of apiFiles) {
  const src = readFileSync(file, 'utf8')
  const lines = src.split('\n')
  lines.forEach((line, i) => {
    if (!/redirect\(/.test(line)) return
    /* `${origin}/work-with-me?checkout=unavailable` — take the query off a
       template literal that starts at our own origin. */
    const m = line.match(/\$\{origin\}[^`'"]*\?([a-zA-Z0-9_]+)=([a-zA-Z0-9_-]+)/)
    if (m) set.push({ param: m[1], value: m[2], where: `${rel(file)}:${i + 1}` })
  })
}

const params = [...new Set(set.map((s) => s.param))]
ok(set.length > 0, 'found redirects that add a query parameter', `${set.length} of them, ${params.length} distinct name(s)`)
for (const s of set) console.log(`         ${s.where.padEnd(52)} ?${s.param}=${s.value}`)

/* Who reads them. A component reads a parameter either through the
   useSearchParams hook or through the server `searchParams` prop. Both end
   up naming the parameter as a string, which is what is searched for. */
const uiFiles = walk('app').filter((f) => !rel(f).includes('/api/')).concat(walk('components'))

/* The first version of this asked only whether the parameter's name appeared
   anywhere in a file that mentioned searchParams. Deleting the component
   that renders the message left the check GREEN, because
   `blueprint/welcome/page.tsx` contains `.checkout` — as in
   `session.checkout`, a property on a Stripe object, nothing to do with a
   query string. A check that survives the removal of the thing it checks is
   worse than no check, because it is believed. So the name now has to appear
   in one of the shapes that actually reads a parameter. */
const readsParam = (src: string, param: string): boolean => {
  // useSearchParams().get('checkout') — the client form.
  if (new RegExp(`\\bget\\(\\s*['"\`]${param}['"\`]`).test(src)) return true
  // searchParams.checkout / searchParams: { checkout?: string } / const { checkout } = searchParams
  if (new RegExp(`searchParams[^\\n]{0,60}\\b${param}\\b`).test(src)) return true
  if (new RegExp(`\\b${param}\\b[^\\n]{0,60}searchParams`).test(src)) return true
  return false
}

console.log('\nAND WHO READS THEM')
for (const param of params) {
  const readers = uiFiles.filter((f) => readsParam(readFileSync(f, 'utf8'), param))
  ok(
    readers.length > 0,
    `?${param}= is read by something the visitor can see`,
    readers.length ? readers.map(rel).join('  ') : 'NOBODY READS IT — the redirect is silent',
  )
}

console.log(failed === 0 ? '\nAll silent-redirect checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
