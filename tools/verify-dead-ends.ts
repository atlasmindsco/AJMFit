/* WHAT A WRONG ADDRESS AND A BROKEN PAGE ACTUALLY GAVE SOMEBODY
 *
 * Measured on ajmfit.com, 11 December 2026. A wrong address returned
 * Next.js's stock page: the words "404 This page could not be found." and,
 * counted from the live DOM, ZERO links, ZERO images, no navigation, no
 * logo. Somebody following an old link off Instagram landed on a white page
 * with no route back to the site and nothing saying they were in the right
 * place. A thrown error gave the same nothing, because no error boundary
 * existed anywhere in the app.
 *
 * Neither was a styling problem. Both were dead ends, and dead ends are
 * invisible to everybody who already knows the URLs — which is everybody
 * who builds the site and nobody who visits it by accident.
 *
 * THE RULE: every way of arriving at nothing has to offer a way onward.
 * app/not-found.tsx carries the site's own chrome, because the marketing
 * layout does not wrap it and without that it would be the same dead end in
 * better type. app/error.tsx deliberately does NOT mount that chrome: if
 * the thing that threw lives in the shared components, rendering them again
 * inside the fallback throws again and the boundary loops.
 *
 * Both were verified by observation — the 404 at a made-up address, the
 * error page by making a route throw on purpose in development, watching it
 * render at HTTP 500, then deleting the route. The throw was never
 * committed.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-dead-ends.ts
 */
import { readFileSync, existsSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

const links = (src: string): string[] => {
  const out: string[] = []
  for (const m of src.matchAll(/href=["'](\/[a-z0-9/-]*)["']/gi)) out.push(m[1])
  for (const m of src.matchAll(/href=["'](mailto:[^"']+)["']/gi)) out.push(m[1])
  return [...new Set(out)]
}

console.log('A WRONG ADDRESS OFFERS A WAY ONWARD')
const NF = 'app/not-found.tsx'
ok(existsSync(NF), 'the site has its own not-found page', NF)
const nf = existsSync(NF) ? readFileSync(NF, 'utf8') : ''
const nfLinks = links(nf)
ok(nfLinks.includes('/'), 'it links home')
ok(nfLinks.filter((l) => l.startsWith('/')).length >= 2, 'and somewhere else to go', nfLinks.join(' '))
ok(nfLinks.some((l) => l.startsWith('mailto:')), 'and a person to ask')

/* The root not-found is NOT wrapped by the marketing layout, so it has to
   bring the navigation itself or it is the old dead end in better type. */
ok(/<Navbar\b/.test(nf), 'it mounts the navbar itself, which its layout does not give it')
ok(/<Footer\b/.test(nf), 'and the footer')
ok(
  /pt-\[calc\(2\.25rem\+5rem\)\]/.test(nf),
  'and clears the fixed chrome by the two bar heights added',
  'the same arithmetic as CheckoutNotice: 36px bar + 80px navbar',
)

console.log('\nAND SO DOES A BROKEN PAGE')
const ER = 'app/error.tsx'
ok(existsSync(ER), 'the site has its own error boundary', ER)
const er = existsSync(ER) ? readFileSync(ER, 'utf8') : ''
ok(/'use client'/.test(er), "it is a client component, which an error boundary must be")
ok(/\breset\b/.test(er), 'it offers to try again, which fixes a transient failure')
const erLinks = links(er)
ok(erLinks.includes('/'), 'it links home')
ok(erLinks.some((l) => l.startsWith('mailto:')), 'and a person to ask')
ok(
  /Nothing has been charged/i.test(er),
  'and says the money is safe, because this is what follows a pressed buy button',
)

/* A fallback that renders the component that threw will throw again. */
ok(
  !/<Navbar\b/.test(er) && !/<Footer\b/.test(er),
  'and does NOT mount the shared chrome, which could be what threw',
  'rendering it inside the fallback would loop the boundary',
)

console.log(
  failed === 0 ? '\nAll dead-end checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`,
)
process.exit(failed === 0 ? 0 : 1)
