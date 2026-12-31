/**
 * Opening a screen asks who you are once, not once per screen.
 *
 * On 31 Dec 2026 Today made about nine trips to the database one after
 * another. Four of them were the same question asked twice.
 */
import { readFileSync } from 'node:fs'

let fail = 0
const ok = (cond: boolean, label: string, detail = '') => {
  if (!cond) fail++
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${detail ? `  (${detail})` : ''}`)
}

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://localhost:1'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'x'
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 86400
let cookie = ''
const signIn = (who: string) => {
  cookie = 'sb-localhost-auth-token=base64-' + b64({
    access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: who, exp })}.c2ln`,
    refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id: who },
  })
}
const g = globalThis as any
g.document = { get cookie() { return cookie }, set cookie(v: string) { if (/Max-Age=0/i.test(v)) cookie = '' }, addEventListener() {}, visibilityState: 'visible' }
g.window = { document: g.document, addEventListener() {}, removeEventListener() {}, location: { href: 'http://localhost/' } }

const asked: string[] = []
let down = false
g.fetch = async (url: any) => {
  const u = new URL(String(url?.url ?? url))
  asked.push(u.pathname)
  await new Promise((r) => setTimeout(r, 5))
  const who = u.searchParams.get('auth_id')?.replace('eq.', '')
  const [body, status] = down ? [{ message: 'gone' }, 500] : [[{ id: `row-of-${who}` }], 200]
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

const { getCurrentUserId, rememberUserId, signOut } = await import('../lib/current-user.ts')

console.log('ASKING WHO YOU ARE\n')
ok((await getCurrentUserId()) === null && asked.length === 0, 'signed out: nobody, and nothing asked')
signIn('ann')
down = true
ok((await getCurrentUserId()) === null, 'a failed lookup answers nobody')
down = false
asked.length = 0
const both = await Promise.all([getCurrentUserId(), getCurrentUserId()])
ok(both.every((x) => x === 'row-of-ann'), 'and is not remembered: the next try works')
ok(asked.length === 1, 'two screens at once ask one question', `${asked.length}`)
await getCurrentUserId()
ok(asked.length === 1, 'and the next screen asks none')
ok(!asked.some((p) => p.includes('/auth/')), 'the sign-in is read off the device')
signIn('ben')
ok((await getCurrentUserId()) === 'row-of-ben', 'a second person on the same phone is never taken for the first')
rememberUserId('ann', 'row-of-ann')
ok((await getCurrentUserId()) === 'row-of-ben', 'even when somebody else is the one remembered')
await signOut().catch(() => undefined)
ok((await getCurrentUserId()) === null, 'signed out again: nobody')

console.log('\nTHE CHECKS THAT KEEP STRANGERS OUT ARE STILL THERE\n')
ok(/await supabase\.auth\.getUser\(\)/.test(readFileSync('lib/supabase/middleware.ts', 'utf8')), 'the server still verifies the sign-in on every page load')
ok(!/getSession/.test(readFileSync('lib/api-auth.ts', 'utf8')), 'and no server route trusts an unverified session')

console.log('\nTODAY LOADS TOGETHER, NOT IN A QUEUE\n')
const today = readFileSync('app/studio/page.tsx', 'utf8')
const loader = today.slice(today.indexOf('const id = await getCurrentUserId()'), today.indexOf('[Dashboard] Failed to load'))
// The two `void` blocks fill in a line each when they can. Nothing waits on them.
const load = loader.replace(/void \(async \(\) => \{[\s\S]*?\n {8}\}\)\(\)/g, '')
const waits = (load.match(/\bawait /g) ?? []).length - 1 // less the id itself
ok(load.length > 1000 && waits === 2, 'one batch, then only the session it already started', `${waits} waits`)
ok(load.indexOf('fetchTrainedDays(id)') < load.indexOf('fetchWorkoutsThisWeek(id)'), "today's session starts first")
ok(/preconnect\(/.test(readFileSync('app/studio/layout.tsx', 'utf8')), 'the line to the database opens while the code downloads')
for (const f of ['layout', 'page', 'community/page', 'schedule/page'])
  ok(!/auth\.getUser\(/.test(readFileSync(`app/studio/${f}.tsx`, 'utf8')), `studio/${f} makes no extra trip to ask who you are`)

console.log(fail ? `\n*** ${fail} FAILURES ***` : '\nAll checks passed.')
process.exit(fail ? 1 : 0)
