/* DOES THE SITE ACTUALLY STOP MOVING WHEN SOMEBODY ASKS IT TO
 *
 * app/globals.css has carried a `@media (prefers-reduced-motion: reduce)`
 * block for a long time, zeroing animation-duration and transition-duration
 * on everything, with a comment that said Framer Motion was "already
 * handled: it reads this same media query and the components here opt into
 * that."
 *
 * Neither half was true, and the comment is why nobody checked.
 *
 * Framer Motion animates by writing inline transforms from JavaScript. A
 * CSS rule about transition-duration never touches it. And it does not read
 * the query by default — from its own source, 11.18.2:
 *
 *     this.shouldReduceMotion =
 *         this.reducedMotionConfig === "never"
 *             ? false                          // the default
 *             : this.reducedMotionConfig === "always"
 *                 ? true
 *                 : prefersReducedMotion.current
 *
 * With the default "never" it is hard-coded false and never consults the
 * preference at all. Nothing in this repository had opted in: no
 * MotionConfig, no useReducedMotion, anywhere. So every entrance on the
 * site kept sliding for the person who had told their operating system to
 * stop exactly that, which is the one group the setting exists for.
 *
 * THE RULE: the CSS block covers what CSS animates, and a root-level
 * <MotionConfig reducedMotion="user"> covers what Framer Motion animates.
 * Both halves, or the site only looks like it complies.
 *
 * NOT VERIFIED BY OBSERVATION: nothing here, and no browser available to
 * this repository's tooling, can turn the operating system's reduced-motion
 * setting on. The fault and the fix were both read from the library's
 * source rather than watched on a screen. That is weaker than measuring it
 * and is recorded as such in docs/DESIGN_SCORECARD.md.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-reduced-motion.ts
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

const WRAPPER = 'components/ui/ReducedMotion.tsx'
const ROOT = 'app/layout.tsx'
const CSS = 'app/globals.css'

console.log('THE JAVASCRIPT HALF, WHICH IS THE ONE THAT WAS MISSING')

const hasWrapper = existsSync(WRAPPER)
ok(hasWrapper, 'a reduced-motion wrapper exists', hasWrapper ? WRAPPER : 'nothing wraps Framer Motion')

const wrapper = hasWrapper ? readFileSync(WRAPPER, 'utf8') : ''
ok(/<MotionConfig\b/.test(wrapper), 'it uses MotionConfig')
ok(
  /reducedMotion=["']user["']/.test(wrapper),
  'set to "user", so it follows the operating system',
  /reducedMotion=["'](never|always)["']/.test(wrapper)
    ? 'found "never" or "always" — one ignores the person, the other ignores everyone else'
    : '',
)

const root = readFileSync(ROOT, 'utf8')
ok(/ReducedMotion/.test(root), `${ROOT} mounts it`)
ok(
  /<ReducedMotion>\s*\{children\}\s*<\/ReducedMotion>/.test(root),
  'wrapping {children}, so nothing renders outside it',
)

/* One root layout means one place to get this right. A second <html> would
   be a second tree, and the wrapper would not reach it. */
const roots = readdirSync('app', { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => join('app', e.name, 'layout.tsx'))
  .filter((p) => existsSync(p))
  .filter((p) => /<html\b/.test(readFileSync(p, 'utf8')))
ok(roots.length === 0, 'no other layout starts its own <html> tree', roots.length ? roots.join(', ') : 'only the root')

console.log('\nAND THE CSS HALF, WHICH COVERS WHAT CSS ANIMATES')
const css = readFileSync(CSS, 'utf8')
ok(/@media \(prefers-reduced-motion: reduce\)/.test(css), 'the media block is still there')
ok(
  !/Framer Motion'?s? own transforms are already handled/.test(css),
  'and no longer claims Framer Motion handles itself',
  'that sentence was false and is why this went unnoticed',
)

/* If a future version of the library changes its default, this tells us
   instead of letting us carry an opt-in we no longer understand. */
console.log('\nAND THE OPT-IN IS STILL REQUIRED')
const LIB = 'node_modules/framer-motion/dist/cjs/index.js'
if (existsSync(LIB)) {
  const lib = readFileSync(LIB, 'utf8')
  ok(
    /reducedMotion: "never"/.test(lib),
    'framer-motion still defaults to "never", so opting in is still necessary',
    'if this ever fails, re-read the library before removing anything',
  )
} else {
  console.log('  ..   framer-motion not installed here, skipping the library check')
}

console.log(
  failed === 0 ? '\nAll reduced-motion checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`,
)
process.exit(failed === 0 ? 0 : 1)
