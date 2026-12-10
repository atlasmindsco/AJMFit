/**
 * The coach's dashboard says what it means.
 *
 * WHY THIS SUITE EXISTS. `relativeTime(null)` returned `', '` -- a bare comma
 * -- for five months, and it rendered in the Last Active column of the trainer
 * dashboard on every client who had not trained yet. Three of them were on
 * screen the day this was found, each row reading "," under a heading that
 * asked when they were last active.
 *
 * It was never written that way. Commit 716fac2 on 10 July 2026, "strip em/en
 * dashes site-wide", was a cosmetic find-and-replace, and it reached inside a
 * string literal and turned the `'\u2014'` placeholder into a comma. Every
 * verifier passed, before and after, because nothing imported this function.
 *
 * So the point of this file is narrow and specific: a formatting helper whose
 * whole job is to produce words for people to read owes a test that reads
 * them. The last assertion is the one that matters -- it fails if the empty
 * value ever becomes punctuation again, whatever well-meant sweep does it.
 *
 * admin.ts pulls in the browser Supabase client at module load. These are
 * throwaway values purely so the module graph resolves; nothing here touches a
 * network.
 */
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:54321'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'test-anon-key'

const { relativeTime } = await import('../lib/admin.ts')

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const g = (label: string, ok: boolean, detail = '') => {
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 54), detail)
}
const eq = (label: string, got: string, want: string) =>
  g(label, got === want, got === want ? `"${got}"` : `got "${got}", expected "${want}"`)

const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR

console.log('\nTHE EMPTY VALUE IS A WORD, NOT A PUNCTUATION MARK\n')

const none = relativeTime(null)
eq('a client who has never trained', none, 'Never')

/* The assertion that would have caught the regression. A placeholder made only
   of punctuation and spaces is not an answer to "last active" -- it is what is
   left when a replace runs over a string nobody meant it to touch. */
g('and it is not punctuation', !/^[\s,.\-\u2013\u2014_;:]*$/.test(none), JSON.stringify(none))
g('and it is not empty', none.trim().length > 0, JSON.stringify(none))
g('it contains a letter', /[a-z]/i.test(none), JSON.stringify(none))

console.log('\nTHE REAL ELAPSED TIMES STILL READ CORRECTLY\n')

eq('a few seconds back', relativeTime(ago(5000)), 'Just now')
eq('under an hour', relativeTime(ago(7 * MIN)), '7 min ago')
eq('the hour boundary', relativeTime(ago(59 * MIN)), '59 min ago')
eq('just over an hour', relativeTime(ago(61 * MIN)), '1h ago')
eq('most of a day', relativeTime(ago(23 * HOUR)), '23h ago')
eq('just over a day', relativeTime(ago(25 * HOUR)), '1d ago')
eq('most of a week', relativeTime(ago(6 * DAY)), '6d ago')

/* Past a week it becomes a date, which is locale-formatted, so this checks the
   shape rather than one fixed string. */
const old = relativeTime(ago(40 * DAY))
g('past a week it becomes a date', /[A-Za-z]{3}\s\d{1,2}/.test(old), `"${old}"`)
g('and a date is never the empty placeholder', old !== none, `"${old}"`)

console.log('\nEVERY BRANCH RETURNS SOMETHING A PERSON CAN READ\n')

for (const [label, value] of [
  ['null', null],
  ['just now', ago(0)],
  ['minutes', ago(30 * MIN)],
  ['hours', ago(5 * HOUR)],
  ['days', ago(3 * DAY)],
  ['long ago', ago(200 * DAY)],
] as Array<[string, string | null]>) {
  const out = relativeTime(value)
  g(`${label} reads as words or a date`, /[A-Za-z0-9]/.test(out) && out.trim() === out.replace(/\s+$/, ''), `"${out}"`)
}

console.log('\n' + (fail === 0 ? 'ALL ADMIN FORMAT CHECKS PASSED' : `*** ${fail} FAILURES ***`))
if (fail > 0) process.exitCode = 1
