/**
 * Checks for lib/weigh-ins.ts and the two routes that call it.
 *
 * WHY THIS SUITE EXISTS. The adjustment engine reads body_metrics and needs
 * two weigh-ins in each of two fortnight windows. /api/nutrition/setup and
 * /api/nutrition/update wrote the weight a client typed to users.current_weight
 * and nowhere else, so the engine could not see a single weight any client had
 * ever entered. It ran for real on Monday 30 November 2026 and recorded "8
 * reviewed, 0 proposed, 0 applied, 0 escalated" -- a clean pass over eight
 * clients, none of whom it could evaluate.
 *
 * tools/verify-adjustment.ts already covers every verdict and every escalation
 * code of the engine itself, and passed throughout. That is the gap this file
 * fills: the engine's logic was never the problem, the wiring into it was, and
 * no suite looked at the wiring. So half of what follows is a source-level
 * tripwire rather than a behavioural test. A pure function cannot tell you that
 * a route stopped calling it.
 */
import { readFileSync } from 'node:fs'
import { recordWeighIn } from '../lib/weigh-ins.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0

const ok_ = (label: string, cond: boolean, detail: string) => {
  if (!cond) fail++
  console.log(W(cond ? '  ok' : '  FAIL', 7), W(label, 52), detail)
}
const eq = (label: string, got: any, want: any) => ok_(label, got === want, got === want ? String(got) : `${got}, expected ${want}`)

/** Records what was asked of the database without touching one. */
function stubAdmin(opts: { error?: any; throws?: boolean } = {}) {
  const calls: Array<{ table: string; row: any; onConflict: string | undefined }> = []
  return {
    calls,
    from(table: string) {
      return {
        upsert(row: any, options?: { onConflict?: string }) {
          if (opts.throws) throw new Error('connection reset')
          calls.push({ table, row, onConflict: options?.onConflict })
          return Promise.resolve({ error: opts.error ?? null })
        },
      }
    },
  }
}

console.log('WHAT GETS WRITTEN\n')
{
  const admin = stubAdmin()
  await recordWeighIn(admin, 'u1', 183.4, '2026-12-06')
  eq('one row written', admin.calls.length, 1)
  const c = admin.calls[0]
  eq('into body_metrics', c?.table, 'body_metrics')
  eq('for the right client', c?.row?.user_id, 'u1')
  eq('with the weight', c?.row?.weight_lb, 183.4)
  eq('dated as asked', c?.row?.recorded_on, '2026-12-06')
  // Insert would leave two conflicting rows for one day and the rolling
  // average would count both.
  eq('upsert keyed on client and day', c?.onConflict, 'user_id,recorded_on')
  // Writing nulls over a client's waist measurement because this caller does
  // not have one would be worse than not writing at all.
  ok_(
    'touches nothing it was not given',
    Object.keys(c?.row ?? {}).sort().join(',') === 'recorded_on,user_id,weight_lb',
    Object.keys(c?.row ?? {}).join(',')
  )
}

console.log('\nDEFAULTS TO TODAY WHEN NO DATE IS GIVEN\n')
{
  const admin = stubAdmin()
  await recordWeighIn(admin, 'u1', 200)
  const d = admin.calls[0]?.row?.recorded_on
  ok_('a real local date', /^\d{4}-\d{2}-\d{2}$/.test(String(d)), String(d))
}

console.log('\nWHAT MUST NOT BE RECORDED\n')
// A weigh-in is a measurement the engine reasons from. A zero, a blank field
// or a typo entering the trend would move a real client's calories.
const REJECT: Array<[string, unknown]> = [
  ['0', 0], ['-5', -5], ['null', null], ['undefined', undefined],
  ['NaN', NaN], ['Infinity', Infinity], ['empty string', ''], ['"abc"', 'abc'], ['whitespace', '  '],
]
for (const [label, bad] of REJECT) {
  const admin = stubAdmin()
  await recordWeighIn(admin, 'u1', bad as any)
  // Labelled by hand: JSON.stringify renders both NaN and Infinity as "null",
  // so the list printed "refuses null" three times and said nothing about two
  // of the cases it had actually checked.
  ok_(`refuses ${label}`, admin.calls.length === 0, `${admin.calls.length} writes`)
}
// But a weight typed as a string by a JSON body must still be recorded.
{
  const admin = stubAdmin()
  await recordWeighIn(admin, 'u1', '183.4' as any)
  eq('accepts a numeric string from a JSON body', admin.calls[0]?.row?.weight_lb, 183.4)
}

console.log('\nA FAILED WEIGH-IN MUST NOT BREAK THE THING THAT CHANGED THE WEIGHT\n')
// The client's targets have already been saved by the time this is called.
// Throwing here would show them an error for a save that succeeded.
{
  const admin = stubAdmin({ error: { message: 'permission denied' } })
  let threw = false
  try {
    await recordWeighIn(admin, 'u1', 183)
  } catch {
    threw = true
  }
  ok_('a database error is swallowed', !threw, threw ? 'threw' : 'logged and returned')
}
{
  const admin = stubAdmin({ throws: true })
  let threw = false
  try {
    await recordWeighIn(admin, 'u1', 183)
  } catch {
    threw = true
  }
  ok_('a thrown client is swallowed', !threw, threw ? 'threw' : 'logged and returned')
}

console.log('\nTHE ROUTES STILL CALL IT\n')
// The tripwire. Both of these wrote current_weight and nothing else for
// months, under a suite that was entirely green.
const ROUTES = ['app/api/nutrition/setup/route.ts', 'app/api/nutrition/update/route.ts']
for (const r of ROUTES) {
  const src = readFileSync(r, 'utf8')
  ok_(`${r.split('/').slice(-2)[0]} imports recordWeighIn`, /import\s*\{[^}]*recordWeighIn[^}]*\}\s*from\s*'@\/lib\/weigh-ins'/.test(src), 'import present')
  const call = src.match(/await\s+recordWeighIn\(([^)]*)\)/)
  ok_(`  and calls it`, call !== null, call ? call[0] : 'NO CALL -- the weight reaches users.current_weight and nowhere else')
  if (call) {
    // The weight written must be the one the client just submitted, not the
    // stored column, or the trend records the old value as a new measurement.
    ok_('  with the submitted weight', /setup\.currentWeight/.test(call[1]), call[1].trim())
  }
  // Both routes gate on the health screen before prescribing. A weigh-in
  // written above that gate would record a measurement for a client the screen
  // then refuses to give targets to.
  const screenAt = src.indexOf('screenHealth(')
  const weighAt = src.indexOf('recordWeighIn(admin')
  ok_('  after the health screen, not before', screenAt !== -1 && weighAt > screenAt, `screen@${screenAt} weigh@${weighAt}`)
}

console.log('\nTHE MODULE STAYS SERVER-SAFE\n')
{
  const src = readFileSync('lib/weigh-ins.ts', 'utf8')
  // This function lived in lib/body-metrics.ts for one commit. That module
  // opens with `import { supabase } from '@/lib/supabase'`, a browser client
  // built at import time, which an API route importing it would pull into the
  // server bundle -- and which made it impossible to test this at all.
  // Anchored to a statement, not to the string anywhere in the file: the
  // header above explains the problem by quoting the very import it forbids,
  // and an unanchored pattern failed on that comment.
  ok_('imports no browser Supabase client', !/^import .*'@\/lib\/supabase'/m.test(src), 'no browser client')
  const imports = [...src.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1])
  // A set, not one hardcoded string. @/lib/reminders replaced @/lib/dates on
  // 24 Dec: this module runs only from API routes, so localDate() was giving
  // it the server's UTC day and filing evening weigh-ins under tomorrow.
  // reminders is the safer dependency of the two -- it imports nothing at all.
  // Membership is still exact, so an unexpected import fails here as before.
  const PURE = ['@/lib/dates', '@/lib/reminders', '@/lib/weight-plausibility']
  ok_(
    'imports only what it needs',
    imports.length > 0 && imports.every((i) => PURE.includes(i)),
    imports.join(',') || '(none)'
  )
  ok_(
    'body-metrics still points here',
    /lib\/weigh-ins\.ts/.test(readFileSync('lib/body-metrics.ts', 'utf8')),
    'pointer comment present'
  )
}

console.log('\n' + (fail === 0 ? 'ALL WEIGH-IN PATH CHECKS PASSED' : `*** ${fail} FAILURES ***`))
process.exit(fail === 0 ? 0 : 1)
