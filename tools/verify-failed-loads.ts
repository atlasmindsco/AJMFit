/**
 * "Could not load" is not "you have none", and a save cut short loses nothing.
 *
 * Runs the real lib/custom-program.ts and loaders against a small in-memory
 * stand-in for the database whose connection can be cut at any call.
 */
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === '@/lib/supabase/client')
      return { url: 'data:text/javascript,export const createClient=()=>globalThis.__db', shortCircuit: true }
    return next(spec, ctx)
  },
})

type Row = Record<string, any>
let tables: Record<string, Row[]> = {}
let calls = 0
let cutAt = -1
let lostReply = false
let dead = false
let serial = 0

class Query {
  t: string; op = 'select'; body: any; filters: Array<(r: Row) => boolean> = []
  one = false; sort: string | null = null
  constructor(t: string) { this.t = t }
  select() { return this }
  insert(b: any) { this.op = 'insert'; this.body = b; return this }
  update(b: any) { this.op = 'update'; this.body = b; return this }
  delete() { this.op = 'delete'; return this }
  eq(k: string, v: any) { this.filters.push((r) => r[k] === v); return this }
  neq(k: string, v: any) { this.filters.push((r) => r[k] !== v); return this }
  is(k: string, v: any) { this.filters.push((r) => (r[k] ?? null) === v); return this }
  in(k: string, v: any[]) { this.filters.push((r) => v.includes(r[k])); return this }
  gte() { return this }
  lt() { return this }
  limit() { return this }
  order(k: string) { this.sort ??= k; return this }
  single() { this.one = true; return this }
  maybeSingle() { this.one = true; return this }
  then(ok: any, no: any) { return Promise.resolve(this.run()).then(ok, no) }
  run() {
    const n = calls++
    const lost = { data: null, error: { message: 'Failed to fetch', code: '' } }
    const cut = dead || n === cutAt
    if (cut && !lostReply) return lost
    const rows = (tables[this.t] ??= [])
    const hit = (r: Row) => this.filters.every((f) => f(r))
    let out: Row[]
    if (this.op === 'insert') {
      out = [].concat(this.body).map((b: Row) => ({ id: `n${++serial}`, ...b }))
      if (this.t === 'program_days')
        for (const o of out)
          if (rows.some((r) => r.program_id === o.program_id && r.day_index === o.day_index))
            return { data: null, error: { message: 'duplicate day_index', code: '23505' } }
      rows.push(...out)
    } else {
      out = rows.filter(hit)
      if (this.op === 'update') out.forEach((r) => Object.assign(r, this.body))
      if (this.op === 'delete') {
        tables[this.t] = rows.filter((r) => !hit(r))
        const gone = new Set(out.map((r) => r.id))
        if (this.t === 'programs') {
          const days = (tables.program_days ?? []).filter((d) => gone.has(d.program_id))
          tables.program_days = tables.program_days.filter((d) => !gone.has(d.program_id))
          days.forEach((d) => gone.add(d.id))
        }
        tables.program_exercises = (tables.program_exercises ?? []).filter((e) => !gone.has(e.program_day_id))
      }
    }
    if (this.sort) out = [...out].sort((a, b) => (a[this.sort!] > b[this.sort!] ? 1 : -1))
    if (cut) return lost
    return { data: this.one ? out[0] ?? null : out, error: null }
  }
}
;(globalThis as any).__db = { from: (t: string) => new Query(t) }

const lib = await import('../lib/custom-program.ts')
const programs = await import('../lib/programs.ts')
const blueprint = await import('../lib/blueprint.ts')
const onboarding = await import('../lib/onboarding.ts')
const scheduling = await import('../lib/scheduling.ts')
const checkIns = await import('../lib/check-ins.ts')
const workout = await import('../lib/workout.ts')

let fail = 0
const ok = (cond: boolean, label: string, detail = '') => {
  if (!cond) fail++
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${detail ? `  (${detail})` : ''}`)
}
const reset = () => {
  calls = 0; cutAt = -1; lostReply = false; dead = false
  tables = {
    users: [{ id: 'u', nutrition_goal: null }],
    programs: [{ id: 'p', name: 'Mine', source: 'custom', created_by: 'u', location: 'home', goal: 'strength' }],
    program_days: [1, 2].map((i) => ({ id: `d${i}`, program_id: 'p', day_index: i, name: `Day ${i} old` })),
    program_exercises: [1, 2].map((i) => ({ id: `e${i}`, program_day_id: `d${i}`, order_index: 1, exercise_name: `old ${i}`, sets: 3, reps: '8-12' })),
    program_assignments: [{ id: 'a', user_id: 'u', program_id: 'p', ended_at: null, assigned_at: '2026-12-01' }],
    workouts: [],
  }
}
const ex = (n: string) => ({ exerciseName: n, sets: 3, reps: '8-12', restSeconds: 60 })
const edited: any = { name: 'Mine', location: 'home', goal: 'strength', days: ['A', 'B', 'C'].map((n) => ({ name: n, exercises: [ex(`new ${n}`)] })) }
const save = (programId?: string) => lib.saveCustomProgram({ userId: 'u', programId, program: edited })
const content = (id = 'p') =>
  tables.program_days.filter((d) => d.program_id === id).sort((a, b) => a.day_index - b.day_index)
    .map((d) => `${d.name}:${tables.program_exercises.filter((e) => e.program_day_id === d.id).map((e) => e.exercise_name)}`).join('|')
const OLD = 'Day 1 old:old 1|Day 2 old:old 2'
const NEW = 'A:new A|B:new B|C:new C'

console.log('A SAVE THAT WORKS\n')
reset()
await save('p')
const total = calls
ok(content() === NEW, 'replaces the old days', content())
ok(tables.program_days.map((d) => d.day_index).sort().join() === '1,2,3', 'and numbers them from one')

console.log('\nA SAVE CUT SHORT, AT EVERY STEP\n')
for (const mode of ['request lost', 'reply lost', 'offline from there']) {
  const bad: string[] = []
  let failed = 0
  for (let i = 0; i < total; i++) {
    reset()
    cutAt = i; lostReply = mode === 'reply lost'
    if (mode === 'offline from there') {
      const from = Query.prototype.run
      Query.prototype.run = function () { if (calls >= i) dead = true; return from.call(this) }
      await save('p').catch(() => failed++)
      Query.prototype.run = from
    } else await save('p').catch(() => failed++)
    // Whole old program, whole new one, or both. Never less than one of them.
    const now = content()
    if (!now.includes(OLD) && !now.includes(NEW)) bad.push(`step ${i}: ${now || 'EMPTY'}`)
    dead = false; cutAt = -1; lostReply = false
    await save('p')
    if (content() !== NEW) bad.push(`retry after step ${i}: ${content()}`)
  }
  ok(failed > 3, `${mode}: the cuts were really felt (anti-vacuous)`, `${failed} of ${total}`)
  ok(bad.length === 0, `${mode}: a whole program is always left, and Save again fixes it`, bad.join('; '))
}
{
  const left: number[] = []
  reset(); await save(); const n = calls
  ok(tables.programs.length === 2, 'a new program is created (anti-vacuous)')
  for (let i = 0; i < n; i++) {
    reset(); cutAt = i
    await save().then(() => {}, () => { if (tables.programs.length > 1) left.push(i) })
  }
  ok(left.length === 0, 'a new program that failed leaves no half-made copy', left.join())
}

console.log('\nOFFLINE IS NOT "NONE"\n')
const reads: Array<[string, () => Promise<unknown>]> = [
  ['the program', () => programs.fetchMyProgram('u')],
  ['the block', () => programs.fetchMyBlock('u')],
  ['its days and exercises', () => blueprint.loadAssignedProgram('p')],
  ['the builder copy', () => lib.loadIntoBuilder('p')],
  ['their own programs', () => lib.fetchMyCustomPrograms('u')],
  ['the program library', () => lib.fetchLibraryPrograms()],
  ['the plan they pay for', () => scheduling.fetchMyTier('u')],
  ['booked calls', () => scheduling.fetchWeekSessions('u')],
  ['the welcome call', () => scheduling.hasBookedOnboarding('u')],
  ['intake answers', () => onboarding.fetchMyOnboarding('u')],
  ["this week's check-in", () => checkIns.fetchCheckInForWeek('u', '2026-12-28')],
  ['an already open workout', () => workout.startWorkout({ userId: 'u', dayName: 'A' } as any)],
]
for (const [name, read] of reads) {
  reset()
  const online = await read().then(() => true, () => false)
  const n = calls
  let quiet = 0
  for (let i = 0; i < n; i++) { reset(); cutAt = i; await read().then(() => quiet++, () => {}) }
  ok(online && n > 0 && quiet === 0, `${name}: every lost read is reported`, `${n} read${n === 1 ? '' : 's'}`)
}

console.log('\nTWO MEMBERSHIPS\n')
{
  const row = (tier: string, status: string, created_at: string) => ({ user_id: 'u', tier, status, created_at })
  const tierFor = async (...rows: Row[]) => {
    reset()
    tables.subscriptions = rows
    tables.applications = [{ user_id: 'u', tier: 'applied', created_at: '2026-01-01' }]
    return scheduling.fetchMyTier('u')
  }
  const old = row('blueprint', 'canceled', '2026-07-01')
  const now = row('accelerator', 'active', '2026-10-01')
  ok((await tierFor(old, now)) === 'accelerator' && (await tierFor(now, old)) === 'accelerator', 'an upgrade is seen, in either order')
  ok((await tierFor(row('blueprint', 'canceled', '2026-11-01'), now)) === 'accelerator', 'a live one beats a newer ended one')
  ok((await tierFor(row('blueprint', 'active', '2026-07-01'), now)) === 'accelerator', 'two live ones: the newest')
  ok((await tierFor()) === 'applied', 'none at all still falls back to the application')
  // The stand-in cannot refuse two rows the way the real one does, so pin it.
  for (const f of ['lib/scheduling.ts', 'app/api/studio/blueprint/assign/route.ts'])
  {
    const query = readFileSync(f, 'utf8').split("from('subscriptions')")[1]?.split(/\n\s*if \(/)[0] ?? ''
    ok(/user_id/.test(query) && !/ingle\(\)/.test(query), `${f} does not ask for a single row`)
  }
}

console.log('\nTHE SCREENS SAY SO\n')
for (const f of ['page', 'programs/page', 'check-in/page', 'onboarding/page', 'schedule/page']) {
  const src = readFileSync(`app/studio/${f}.tsx`, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
  ok(/catch[\s\S]{0,200}setLoadFailed\(true\)/.test(src) && /if \(loadFailed\) return <LoadFailed/.test(src), `studio/${f}`)
}

console.log(fail ? `\n*** ${fail} FAILURES ***` : '\nAll checks passed.')
if (fail) process.exitCode = 1
