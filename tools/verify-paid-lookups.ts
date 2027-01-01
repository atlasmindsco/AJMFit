/* A STRANGER CANNOT SPEND OUR MONEY
 *
 * Found 1 January 2027: /api/analyze-food and /api/lookup-food both reach
 * OpenAI, which bills per call, and neither asked who was calling. middleware.ts
 * covers /studio and /luffy but not /api, so the screens were locked and the
 * routes behind them were not.
 *
 * This CALLS the real routes, as a stranger and as a member, with sign-in and
 * the food lookup swapped for stand-ins. Searching the source for "getUser"
 * would stay green with the check deleted from the one line that matters.
 * No network, no account and no cost.
 *
 * The last part is a tripwire: any NEW route that reaches the food AI must be
 * added to the list here, so it gets called as a stranger too.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-paid-lookups.ts
 */
import { registerHooks } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

let passed = 0
let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { failed++; console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`) }
}

type World = { user: { id: string } | null; paidCalls: number; bodyReads: number }
const world: World = { user: null, paidCalls: 0, bodyReads: 0 }
;(globalThis as unknown as { __world: World }).__world = world

const standIn = (code: string) => ({ url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true })
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@/lib/supabase/server') {
      return standIn(`export const createClient = async () => ({ auth: { getUser: async () => ({ data: { user: globalThis.__world.user } }) } })`)
    }
    if (specifier === '@/lib/food-recognition') {
      return standIn(`const paid = async () => { globalThis.__world.paidCalls++; return { foodName: 'Test food' } }
        export const analyzeFood = paid; export const lookupTypedFood = paid`)
    }
    if (specifier === 'next/server') return next('next/server.js', context)
    return next(specifier, context)
  },
})

/* Counts any attempt to read what was sent. */
const watched = (req: Request): Request =>
  new Proxy(req, {
    get(target, key) {
      if (key === 'formData' || key === 'json' || key === 'text' || key === 'arrayBuffer' || key === 'body') world.bodyReads++
      const value = Reflect.get(target, key, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

const photo = () => {
  const form = new FormData()
  form.append('image', new File([new Uint8Array([1, 2, 3])], 'lunch.jpg', { type: 'image/jpeg' }))
  return new Request('http://localhost/api/analyze-food', { method: 'POST', body: form })
}
const typed = () =>
  new Request('http://localhost/api/lookup-food', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'two eggs' }),
  })

const PAID: Record<string, () => Request> = { 'analyze-food': photo, 'lookup-food': typed }

for (const [name, request] of Object.entries(PAID)) {
  console.log(`\n${name}\n`)
  const { POST } = (await import(`../app/api/${name}/route.ts`)) as { POST: (r: Request) => Promise<Response> }

  Object.assign(world, { user: null, paidCalls: 0, bodyReads: 0 })
  const no = await POST(watched(request()))
  ok(no.status === 401, 'a stranger is turned away', `status ${no.status}`)
  ok(world.paidCalls === 0, 'and costs nothing', `${world.paidCalls} paid calls`)
  ok(world.bodyReads === 0, 'and what they sent is never read', `${world.bodyReads} reads`)
  const said = ((await no.json()) as { error?: string }).error ?? ''
  ok(/sign in/i.test(said), 'the message says what to do, because the photo screen shows it', said)

  Object.assign(world, { user: { id: 'member-1' }, paidCalls: 0, bodyReads: 0 })
  const yes = await POST(watched(request()))
  ok(yes.status === 200, 'a signed-in member still gets an answer', `status ${yes.status}`)
  ok(world.paidCalls === 1, 'from exactly one lookup', `${world.paidCalls}`)
  ok(((await yes.json()) as { foodName?: string }).foodName === 'Test food', 'and the food comes back')
  ok(world.bodyReads > 0, 'the read counter does count (anti-vacuous)')
}

console.log('\nNO OTHER ROUTE REACHES THE FOOD AI UNLISTED\n')
{
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name)
      return e.isDirectory() ? walk(p) : e.name === 'route.ts' ? [p] : []
    })
  const users = walk('app/api')
    .filter((f) => /\b(analyzeFood|lookupTypedFood)\b/.test(readFileSync(f, 'utf8')))
    .map((f) => path.basename(path.dirname(f)))
    .sort()
  ok(users.join() === Object.keys(PAID).sort().join(), 'every route that uses it is called above', users.join(', '))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
