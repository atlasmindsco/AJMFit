/* THE SKIP LINK, AND THE THREE WAYS IT PRETENDS TO WORK
 *
 * Before 12 December 2026 there was no anchor to a fragment anywhere on the
 * site. Somebody navigating by keyboard went through the logo, the nav links
 * and the menu button before reaching a word of the page, on every page.
 *
 * A skip link is easy to add and easy to add BROKENLY, in ways that all look
 * fine on screen because the thing is invisible until focused:
 *
 * 1. NOT FIRST. If anything focusable precedes it, the user tabs onto that
 *    first and the link is no longer a shortcut. It must come before Navbar
 *    in the layout, not inside it.
 *
 * 2. NO TARGET, or a target that cannot hold focus. Following #main when
 *    <main> has no tabIndex scrolls the page and leaves focus where it was,
 *    so the NEXT Tab goes straight back into the header. The link appears to
 *    work and does nothing — worse than not having one, because it looks
 *    handled.
 *
 * 3. VISIBLE ALWAYS, or never. sr-only without focus:not-sr-only is a link
 *    nobody can see even when they are on it.
 *
 * All three are checked here. What a static check cannot do is press the
 * key: that was done in a browser, and the record is that Enter put focus on
 * MAIN#main and the following Tab reached FIND MY FITNESS PLAN rather than
 * returning to the header.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-skip-link.ts
 */
import { existsSync, readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

const COMPONENT = 'components/ui/SkipLink.tsx'

/* Every layout that mounts its own chrome needs its own skip link: the 404
 * page builds Navbar and Footer by hand rather than sitting inside (site). */
const MOUNTS: ReadonlyArray<readonly [string, string]> = [
  ['app/(site)/layout.tsx', 'every marketing page'],
  ['app/not-found.tsx', 'the 404 page, which mounts its own chrome'],
]

ok(existsSync(COMPONENT), 'there is a skip link component', COMPONENT)

if (existsSync(COMPONENT)) {
  const src = readFileSync(COMPONENT, 'utf8')
  ok(/href="#main"/.test(src), 'it points at #main')
  ok(/\bsr-only\b/.test(src), 'it is out of the way until needed')
  ok(
    /focus:not-sr-only/.test(src),
    'it becomes visible when focused',
    /focus:not-sr-only/.test(src) ? '' : 'sr-only alone hides it even from the person who is on it',
  )
}

for (const [file, what] of MOUNTS) {
  if (!existsSync(file)) {
    ok(false, `${file} exists`, what)
    continue
  }
  const src = readFileSync(file, 'utf8')

  ok(src.includes('<SkipLink />'), `${what}: mounts the skip link`)

  /* (1) nothing focusable may come first. Navbar is the one that matters. */
  const skipAt = src.indexOf('<SkipLink />')
  const navAt = src.indexOf('<Navbar />')
  ok(
    skipAt !== -1 && navAt !== -1 && skipAt < navAt,
    `${what}: it comes before the header`,
    skipAt !== -1 && navAt !== -1 && skipAt > navAt
      ? 'it is after Navbar, so the header is tabbed through first and it is not a shortcut'
      : '',
  )

  /* (2) the target must be able to hold focus. */
  const main = src.match(/<main([^>]*)>/)
  const attrs = main ? main[1] : ''
  ok(!!main && /id="main"/.test(attrs), `${what}: <main> carries id="main"`)
  ok(
    !!main && /tabIndex=\{-1\}/.test(attrs),
    `${what}: <main> can actually take focus`,
    main && !/tabIndex=\{-1\}/.test(attrs)
      ? 'without tabIndex={-1} the page scrolls but focus stays put, and the next Tab returns to the header'
      : '',
  )
}

console.log(
  `\n(checked ${MOUNTS.length} layouts; the keypress itself was confirmed in a browser, not here)`,
)
console.log(failed === 0 ? '\nAll skip link checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`)
process.exit(failed === 0 ? 0 : 1)
