/**
 * A food write that did not land must not look like one that did.
 *
 * FOUND 24 December 2026, by asking what the gym actually does to this app.
 *
 * The workout screen handles a lost connection properly. saveSet throws, the
 * set goes into a localStorage queue, the queue is retried on reconnect, and
 * a pending count is shown. Someone thought hard about one bar of signal.
 *
 * The food screen is used by the same person, on the same phone, in the same
 * gym, and did this:
 *
 *     } catch (err) {
 *       console.error('[Usual food] Failed to log:', err)
 *     } finally {
 *       setLoggingUsual(null)
 *     }
 *
 * The spinner stopped and nothing else happened. No row, no message. A tap
 * that silently did nothing was indistinguishable from a tap that worked --
 * and the comment above it even claimed the path "works offline-ish", which is
 * true of the lookup and false of the write.
 *
 * Delete was the same shape with an extra twist: it removed the row
 * optimistically and put it back on failure, with no explanation. A row that
 * reappears on its own reads as the app undoing your tap for no reason.
 *
 * WHAT THIS IS NOT: a second retry queue. Food logging deserves one, and
 * building it while the screen still lied about failing would have been the
 * wrong order. This stops the lie. The queue is a separate, larger piece of
 * work and is named in the audit rather than quietly skipped.
 */

import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}
/* CRLF first. A region slice that looks for '\n' in a CRLF file matches
   nothing and the checks that read it pass vacuously. */
const codeOnly = (src: string) =>
  src
    .replace(/\r\n/g, '\n')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')

const nutrition = codeOnly(readFileSync('app/studio/nutrition/page.tsx', 'utf8'))

console.log('\nA food log that failed says so\n')

ok(nutrition.length > 5000, 'the food screen was read (anti-vacuous)', `${nutrition.length} chars`)

/* The state exists and reaches the screen. */
ok(/const \[logError, setLogError\] = useState/.test(nutrition), 'there is somewhere to put the failure')
ok(/\{logError && \(/.test(nutrition), 'and it is actually rendered, not just stored')
ok(/text-state-danger/.test(nutrition), 'rendered in the danger colour, not as a quiet note')

/* Every catch that swallows a write must set it. Checked by walking the
   handlers rather than counting, so a new silent handler cannot slip in
   beside a noisy one. */
const HANDLERS = [
  { name: 'handleLogUsual', marker: "console.error('[Usual food] Failed to log:'" },
  { name: 'handleDeleteFood', marker: "console.error('[Delete food] Failed:'" },
]
for (const h of HANDLERS) {
  const at = nutrition.indexOf(h.marker)
  ok(at > 0, `${h.name}'s failure path was found (anti-vacuous)`)
  if (at < 0) continue
  const block = nutrition.slice(at, at + 420)
  ok(/setLogError\(/.test(block), `${h.name} tells the client it failed`)
}

/* A stale message outliving the problem is its own lie. */
const usualAt = nutrition.indexOf('setLoggingUsual(key)')
ok(usualAt > 0, 'the retry path was found (anti-vacuous)')
const beforeBusy = nutrition.slice(Math.max(0, usualAt - 200), usualAt)
ok(/setLogError\(null\)/.test(beforeBusy), 'trying again clears the old message first')

/* The message must tell them what to DO. "Something went wrong" is not help
   when you are standing in a gym with one bar. */
/* Non-greedy to the matching delimiter. The first version excluded a
   double quote from the contents, which is fine for the double-quoted message
   and wrong for the template literal, whose text starts with one. It found one
   message of two and only failed loudly because of the count check below. */
const messages = Array.from(
  nutrition.matchAll(/setLogError\(\s*(["`])([\s\S]*?)\1\s*\)/g),
).map((m) => m[2])
ok(messages.length >= 2, 'the failure messages were found (anti-vacuous)', `${messages.length}`)
for (const m of messages) {
  ok(/again/.test(m), 'the message says to try again', m.slice(0, 70))
  ok(!/error|failed|unexpected/i.test(m), 'and does not just say "error"', m.slice(0, 70))
}

/* The workout queue must stay wired. It is the thing this screen is being
   measured against, and a silent regression there would be worse. */
const programs = codeOnly(readFileSync('app/studio/programs/page.tsx', 'utf8'))
ok(/enqueue\(slot, payload\)/.test(programs), 'the workout screen still queues a failed set')
ok(/flushQueue\(/.test(programs), 'and still retries the queue')

/* THE COLOUR, WHICH IS NOT A DETAIL.
 *
 * The banner was first written with text-state-danger, the obvious token. On
 * the 10% danger tint these messages sit on, #EF4444 measures 4.11:1 against
 * the resolved background -- AA wants 4.5 for text this size. On plain dark it
 * is 4.53:1, a pass by three hundredths, which is why nobody had caught it.
 *
 * Two places in the app were already failing the same way, found by sweeping
 * for the combination rather than by looking at this one screen:
 *   - the "End session" button on the active workout bar, on a 20% tint, at
 *     3.63:1, tapped at the end of every session
 *   - the error message on the onboarding screen
 *
 * state.dangerlight (#F87171) exists for this: 5.59:1 and 4.94:1 on those two
 * backgrounds. The 19 other uses of text-state-danger on dark surfaces sit on
 * untinted backgrounds, pass, and were deliberately left alone -- a blanket
 * sweep is the tempting fix that breaks the light-background cases.
 *
 * A missing token does not error. It falls through to the body colour, which
 * is navy, on near-black. That was observed in the browser while building this
 * -- the first render after adding the token read rgb(27,45,80), because the
 * dev server had not reloaded the Tailwind config. Unreadable, and silent. */
const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (hi + 0.05) / (lo + 0.05)
}
const over = (fg: number[], alpha: number, bg: number[]) =>
  fg.map((c, i) => Math.round(alpha * c + (1 - alpha) * bg[i]))

const RAISED = [28, 28, 28]
const DANGER = [239, 68, 68]
const LIGHT = [248, 113, 113]

const config = readFileSync('tailwind.config.ts', 'utf8')
ok(/dangerlight: '#F87171'/.test(config), 'the dark-surface red exists as a token')

for (const alpha of [0.1, 0.2]) {
  const bg = over(DANGER, alpha, RAISED)
  ok(
    contrast(LIGHT, bg) >= 4.5,
    `dangerlight passes AA on a ${alpha * 100}% danger tint`,
    `${contrast(LIGHT, bg).toFixed(2)}:1`,
  )
  /* The companion. If this ever stops being true the token is pointless and
     the comment above is a lie. */
  ok(
    contrast(DANGER, bg) < 4.5,
    `and plain danger still fails there, which is why it exists`,
    `${contrast(DANGER, bg).toFixed(2)}:1`,
  )
}

/* The three places that were failing must use it. Named individually, because
   "no text-state-danger on a tint anywhere" would also forbid the 19 correct
   untinted uses if the sweep window ever widened. */
const TINTED = [
  ['app/studio/nutrition/page.tsx', 'the food failure banner'],
  ['components/studio/ActiveWorkoutBar.tsx', 'the End session button'],
  ['app/studio/onboarding/page.tsx', 'the onboarding error'],
]
for (const [file, what] of TINTED) {
  const src = codeOnly(readFileSync(file, 'utf8'))
  const lines = src.split('\n')
  let bad = 0
  lines.forEach((line, i) => {
    if (!/text-state-danger\b/.test(line)) return
    const window = lines.slice(Math.max(0, i - 4), i + 4).join(' ')
    if (/bg-state-danger\/\d+/.test(window)) bad++
  })
  ok(bad === 0, `${what} uses the dark-surface red on its tint`, `${bad} still plain`)
}

console.log(failed === 0 ? `\nAll checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
