/**
 * The coach's screens and the automatic emails read everything, or say so.
 *
 * On 30 Dec 2026 the reminder job was reading 1,000 of the logged sets and
 * drawing conclusions from them, and every dropped read on this side of the
 * app counted as "none".
 */
import { readFileSync } from 'node:fs'
import { readAllRows, readOrThrow, partialLoad } from '../lib/read-rows.ts'
import { evaluateClient, applyAdjustment, resolveTiers } from '../lib/nutrition-evaluate.ts'

let fail = 0
const ok = (cond: boolean, label: string, detail = '') => {
  if (!cond) fail++
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${detail ? `  (${detail})` : ''}`)
}
const quick = { waitMs: 0 }
const throws = (p: Promise<unknown>) => p.then(() => false, () => true)

console.log('READING ROWS\n')
{
  const rows = Array.from({ length: 2500 }, (_, i) => i)
  // Like the real one: never more than 1,000, and no mention of it.
  const page = async (a: number, b: number) => ({ data: rows.slice(a, Math.min(b + 1, a + 1000)), error: null })
  ok((await readAllRows('x', page)).length === 2500, 'reads past the 1,000-row limit')
  let n = 0
  const third = async (a: number, b: number) => (++n >= 3 ? { data: null, error: { message: 'gone' } } : page(a, b))
  ok(await throws(readAllRows('x', third, quick)), 'a page that fails is not a shorter list')
  let tries = 0
  const blip = async () => (++tries < 3 ? { data: null, error: { message: 'blip' } } : { data: ['a'], error: null })
  ok(((await readOrThrow('x', blip, quick)) as string[])[0] === 'a' && tries === 3, 'a blip is tried again')
  const load = partialLoad()
  const got = await load.part('check-ins', Promise.reject(new Error('gone')), [] as string[])
  ok(got.length === 0 && load.missing.join() === 'check-ins', 'a screen is told which part is missing')
}

console.log('\nTHE NUTRITION ENGINE, WITH A READ LOST\n')
{
  let reads = 0
  let cut = ''
  let cutWrite = ''
  let writes: Array<{ t: string; op: string; body: any }> = []
  const DAY = 86400000
  const day = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10)
  const tables: Record<string, any> = {
    body_metrics: [1, 4, 8, 12, 15, 18, 22, 26].map((n) => ({ recorded_on: day(n), weight_lb: 200, waist_in: null })),
    check_ins: [{ nutrition_adherence: 5, energy: 4, hunger: 2, sleep_quality: 4, training_performance: 4 }],
    nutrition_target_history: [{ created_at: new Date(Date.now() - 60 * DAY).toISOString() }],
    nutrition_adjustments: [],
    users: { custom_cal_target: null },
  }
  const admin = {
    from(t: string) {
      let op = 'select', body: any = null
      const q: any = new Proxy({}, {
        get(_, k) {
          if (k === 'then') return (y: any, n: any) => {
            if (op === 'select') reads++
            const bad = op === 'select' ? t === cut : `${t}.${op}` === cutWrite
            if (op !== 'select' && !bad) writes.push({ t, op, body })
            const data = op === 'insert' ? { id: 'new' } : tables[t] ?? []
            return Promise.resolve(bad ? { data: null, error: { message: 'gone' } } : { data, error: null }).then(y, n)
          }
          return (...a: any[]) => { if (['insert', 'update', 'delete'].includes(String(k))) { op = String(k); body = a[0] } return q }
        },
      })
      return q
    },
  }
  const user = {
    id: 'u', name: 'x', tier: 'blueprint', nutrition_goal_setup_complete: true, nutrition_goal: 'lose_fat',
    current_weight: 200, goal_weight: 170, height: 70, age: 35, sex: 'male', activity_level: 'moderate',
    daily_cal_target: 2200, protein_target: 180, carb_target: 200, fat_target: 70, health_screen: {},
  }
  const run = () => { writes = []; reads = 0; return evaluateClient(admin, user) }
  const moved = () => writes.some((w) => w.t === 'users' && w.op === 'update')
  const good = await run()
  ok(good.applied && moved(), 'with everything read, this client does get a change (anti-vacuous)', good.result.verdict)
  for (const t of ['body_metrics', 'check_ins', 'nutrition_target_history', 'nutrition_adjustments']) {
    cut = t
    ok((await throws(run())) && writes.length === 0, `${t} unread: nothing is changed or recorded`)
    cut = ''
  }
  cutWrite = 'nutrition_adjustments.insert'
  ok((await throws(run())) && !moved(), 'a change that cannot be recorded is not made')
  cutWrite = 'users.update'
  ok(
    (await throws(run())) && !writes.some((w) => w.t === 'nutrition_target_history') &&
      writes.some((w) => w.op === 'update' && w.body.status === 'superseded' && w.t === 'nutrition_adjustments' ) ,
    'a change that did not land is not written down as if it had'
  )
  ok(await throws(applyAdjustment(admin, 'u', { newCalories: 2000 } as any, 'coach')), 'and approving one says it failed')
  cutWrite = ''
  cut = 'subscriptions'
  ok(await throws(resolveTiers(admin, ['u'])), 'an unread membership is not taken for self-guided')
  cut = ''
}

console.log('\nWHERE IT IS USED\n')
const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
for (const job of ['reminders', 'digest']) {
  const src = code(`app/api/cron/${job}/route.ts`)
  ok(/return await run\(request\)/.test(src) && src.includes(`job: '${job}', summary: \`stopped`), `${job}: a failed read stops it, and is recorded`)
  /* Settings, the paid-twice check and the subject comparison may fail: none
     of them says anything about a client who is not there. */
  const dropped = (src.match(/const \{ data: \w+ \} = await/g) ?? []).join()
  ok(dropped.replace('const { data: priorRuns } = await', '') === '', `${job}: no read drops its error`, dropped)
}
ok(/workout_sets!inner\(id\)/.test(code('app/api/cron/reminders/route.ts')), 'reminders: the database decides which sessions were real')
for (const f of ['page', 'clients/page', 'check-ins/page']) {
  const src = code(`app/luffy/${f}.tsx`)
  ok(/<PartlyLoaded missing=\{missing\}/.test(src) && /if \(loadFailed\) return <LoadFailed/.test(src), `luffy/${f} names what did not load`)
  ok(!/fetch\w+\(\)\.catch\(\(\) =>/.test(src), `luffy/${f} has no silent empty list`)
}
const admin = code('lib/admin.ts')
ok(!/const \{ data(: \w+)? \} = await/.test(admin), 'no coach loader drops its error')
ok(/fetch\('\/api\/admin\/nutrition-adjustment'\)/.test(admin) && !/'proposed'/.test(admin), 'waiting nutrition changes come from the route that may read them')
ok(/error\?\.code === '23505'/.test(code('lib/notify-client.ts')), 'only a duplicate counts as "already sent"')

console.log(fail ? `\n*** ${fail} FAILURES ***` : '\nAll checks passed.')
if (fail) process.exitCode = 1
