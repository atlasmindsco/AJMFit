/**
 * The program health check, against every program AJM Fit ships.
 *
 * The contract: run it over all 68 seeded programs and not one WARNING may
 * fire. A check that tells a client the program their coach sold them is
 * broken has failed at something more important than being right, and it is
 * the only way to know the thresholds came from the data rather than from my
 * opinion about training.
 *
 * Needs DATABASE_URL, because the seeded content is the point. Without it the
 * synthetic half still runs and the real half is skipped loudly.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { reviewProgram, volumeOf, healthSummary, type Finding } from '../lib/program-health.ts'
import { MUSCLE_GROUPS, estimateMinutes, type LibraryExercise } from '../lib/builder-rules.ts'
import { canCloseGap, SESSION_CEILING_MINUTES } from '../lib/volume.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const g = (label: string, ok: boolean, detail = '') => {
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 56), detail)
}

const LIB: LibraryExercise[] = JSON.parse(readFileSync('public/exercises/exercises.json', 'utf8'))
const byName = new Map(LIB.map((e) => [e.name, e]))
const lookup = (n: string) => byName.get(n) ?? null

const named = (name: string, sets = 3, restSeconds = 90) => ({ exerciseName: name, sets, restSeconds })
const codes = (fs: Finding[]) => fs.map((f) => f.code).sort().join(',')

/* Real exercises, so the muscle mapping is the real one. */
const BENCH = 'Barbell Bench Press - Medium Grip'
const ROW = 'Bent Over Barbell Row'
const SQUAT = 'Barbell Squat'
const CURL = 'Barbell Curl'
const PRESS = 'Standing Military Press'
const CRUNCH = 'Crunches'
const PUSHDOWN = 'Triceps Pushdown'
const RUN = 'Trail Running/Walking'

console.log('THE LIBRARY NAMES RESOLVE\n')
for (const n of [BENCH, ROW, SQUAT, CURL, PRESS, CRUNCH, PUSHDOWN, RUN]) {
  g(`"${n.slice(0, 40)}"`, Boolean(lookup(n)))
}

console.log('\nCOUNTING THE WEEK\n')
{
  const v = volumeOf(
    { days: [{ name: 'A', exercises: [named(BENCH, 4), named(ROW, 3)] }] },
    lookup
  )
  g('chest gets the bench sets', v.setsByGroup.chest === 4, String(v.setsByGroup.chest))
  g('back gets the row sets', v.setsByGroup.back === 3, String(v.setsByGroup.back))
  g('total is every set', v.totalSets === 7, String(v.totalSets))
  // Secondary muscles must NOT be counted: a bench press would otherwise
  // credit shoulders and triceps, and then nothing ever looks undertrained.
  g('the bench does not count as shoulders', v.setsByGroup.shoulders === 0, String(v.setsByGroup.shoulders))
  g('the bench does not count as arms', v.setsByGroup.arms === 0, String(v.setsByGroup.arms))

  const v2 = volumeOf(
    { days: [{ name: 'A', exercises: [named(BENCH)] }, { name: 'B', exercises: [named(BENCH)] }] },
    lookup
  )
  g('a group trained twice lists both days', v2.daysByGroup.chest.length === 2, JSON.stringify(v2.daysByGroup.chest))

  const v3 = volumeOf({ days: [{ name: 'A', exercises: [named('Not A Real Exercise')] }] }, lookup)
  g('an unknown name counts in the total', v3.totalSets === 3)
  g('but lands in no group', Object.values(v3.setsByGroup).every((x) => x === 0))
}

console.log('\nWHAT FIRES, AND WHAT DOES NOT\n')
{
  const empty = reviewProgram({ days: [] }, lookup)
  g('an empty program says nothing', empty.length === 0, 'canSave owns that')

  const restOnly = reviewProgram({ days: [{ name: 'Rest', exercises: [] }] }, lookup)
  g('a week of rest days says nothing', restOnly.length === 0)

  // A believable balanced week, inside every library range.
  const balanced = reviewProgram(
    {
      days: [
        { name: 'Upper A', exercises: [named(BENCH, 4, 150), named(ROW, 4, 150), named(PRESS, 3, 120), named(CURL, 3, 60)] },
        { name: 'Lower A', exercises: [named(SQUAT, 4, 150), named(CRUNCH, 3, 45)] },
        { name: 'Upper B', exercises: [named(BENCH, 3, 150), named(ROW, 4, 150), named(PUSHDOWN, 3, 60)] },
        { name: 'Lower B', exercises: [named(SQUAT, 4, 150), named(CRUNCH, 3, 45)] },
      ],
    },
    lookup
  )
  g('a balanced week is quiet', balanced.filter((f) => f.severity === 'warn').length === 0, codes(balanced))

  // Chest and no back at all.
  const noBack = reviewProgram(
    { days: [{ name: 'Push', exercises: [named(BENCH, 5, 150), named(PRESS, 4, 120), named(SQUAT, 4, 150), named(CURL, 3, 60), named(CRUNCH, 3, 45)] }] },
    lookup
  )
  g('a missing group warns', noBack.some((f) => f.code === 'missing_group'), noBack[0]?.title)
  g('and it names the group', Boolean(noBack.find((f) => f.code === 'missing_group')?.title.includes('back')))

  // Everything missing but one group is not six warnings, it is a choice.
  const armsOnly = reviewProgram({ days: [{ name: 'Arms', exercises: [named(CURL, 5, 60), named(PUSHDOWN, 5, 60)] }] }, lookup)
  g('an arms-only week still warns once', armsOnly.filter((f) => f.code === 'missing_group').length === 1, codes(armsOnly))
  g('and calls arms dominant', armsOnly.some((f) => f.code === 'dominant_group'))

  // Push/pull skew, with back present so it is a ratio not a gap.
  const skewed = reviewProgram(
    {
      days: [
        { name: 'A', exercises: [named(BENCH, 6, 150), named(PRESS, 5, 120), named(ROW, 2, 150), named(SQUAT, 5, 150), named(CURL, 3, 60), named(CRUNCH, 3, 45)] },
      ],
    },
    lookup
  )
  g('a push/pull skew warns', skewed.some((f) => f.code === 'push_pull_imbalance'), skewed.find((f) => f.code === 'push_pull_imbalance')?.title)
  g('and it is not reported as missing', !skewed.some((f) => f.code === 'missing_group'))

  // A ratio just inside the library's own worst case must stay quiet.
  const ratio24 = reviewProgram(
    { days: [{ name: 'A', exercises: [named(BENCH, 12, 150), named(ROW, 5, 150), named(SQUAT, 5), named(PRESS, 3), named(CURL, 3), named(CRUNCH, 3)] }] },
    lookup
  )
  g('a 2.4 ratio stays quiet', !ratio24.some((f) => f.code === 'push_pull_imbalance'), 'the bodybuilding split reaches 2.4')

  // Zero rest on a barbell compound.
  const noRest = reviewProgram(
    { days: [{ name: 'A', exercises: [named(SQUAT, 5, 0), named(ROW, 3, 150), named(BENCH, 3, 150), named(PRESS, 3), named(CURL, 3), named(CRUNCH, 3)] }] },
    lookup
  )
  g('no rest on a heavy lift warns', noRest.some((f) => f.code === 'no_rest_on_heavy'), noRest.find((f) => f.code === 'no_rest_on_heavy')?.title)

  // A DUMBBELL compound counts too. The first version only looked at barbells,
  // and a real client's home program — dumbbells throughout — had its rest
  // zeroed in simulation and produced nothing to flag.
  const noRestDb = reviewProgram(
    { days: [{ name: 'A', exercises: [named('Dumbbell Squat', 5, 0), named(ROW, 3, 150), named(BENCH, 3, 150), named(PRESS, 3), named(CURL, 3), named(CRUNCH, 3)] }] },
    lookup
  )
  g('no rest on a dumbbell compound warns', noRestDb.some((f) => f.code === 'no_rest_on_heavy'), noRestDb.find((f) => f.code === 'no_rest_on_heavy')?.title)

  // But a plyometric drill with no rest is correct, and the library ships one
  // the exercise data calls a compound.
  const drill = reviewProgram(
    { days: [{ name: 'Speed', exercises: [{ exerciseName: 'Linear Acceleration Wall Drill', sets: 4, restSeconds: 0 }, named(SQUAT, 4, 150), named(BENCH, 3, 150), named(ROW, 3, 150), named(PRESS, 3), named(CURL, 3), named(CRUNCH, 3)] }] },
    lookup
  )
  g('no rest on a wall drill does not warn', !drill.some((f) => f.code === 'no_rest_on_heavy'), 'the library has 56 such rows')

  // Zero rest on an isolation is a choice, not a mistake.
  const noRestIso = reviewProgram(
    { days: [{ name: 'A', exercises: [named(CURL, 3, 0), named(BENCH, 3, 150), named(ROW, 3, 150), named(SQUAT, 3), named(PRESS, 3), named(CRUNCH, 3)] }] },
    lookup
  )
  g('no rest on an isolation does not', !noRestIso.some((f) => f.code === 'no_rest_on_heavy'))

  // The same exercise twice — the bug found in the library itself.
  const dupe = reviewProgram(
    { days: [{ name: 'Push B', exercises: [named(BENCH, 3, 150), named(BENCH, 3, 150), named(ROW, 3), named(SQUAT, 3), named(PRESS, 3), named(CRUNCH, 3)] }] },
    lookup
  )
  g('a duplicate exercise warns', dupe.some((f) => f.code === 'duplicate_exercise'), dupe.find((f) => f.code === 'duplicate_exercise')?.title)
  g('and it names the day', Boolean(dupe.find((f) => f.code === 'duplicate_exercise')?.title.includes('Push B')))
  g('and points at the day index', dupe.find((f) => f.code === 'duplicate_exercise')?.dayIndex === 0)

  // A very long day.
  const long = reviewProgram(
    { days: [{ name: 'Everything', exercises: [named(SQUAT, 8, 180), named(BENCH, 8, 180), named(ROW, 8, 180), named(PRESS, 5, 150), named(CURL, 4, 60), named(CRUNCH, 4, 45)] }] },
    lookup
  )
  g('a 2-hour day is noted, not warned', long.some((f) => f.code === 'long_day' && f.severity === 'note'), long.find((f) => f.code === 'long_day')?.title)

  // A single lifting exercise vs a single cardio one.
  const oneLift = reviewProgram({ days: [{ name: 'Quick', exercises: [named(BENCH, 3, 150)] }] }, lookup)
  g('a one-lift day is noted', oneLift.some((f) => f.code === 'single_exercise_day'))
  const oneRun = reviewProgram({ days: [{ name: 'Long Run', exercises: [{ exerciseName: RUN, sets: 1, restSeconds: 0 }] }] }, lookup)
  g('a one-cardio day is not', !oneRun.some((f) => f.code === 'single_exercise_day'), 'twelve library days look like this')

  g('warnings come before notes', (() => {
    const mixed = reviewProgram(
      { days: [{ name: 'A', exercises: [named(CURL, 8, 0), named(PUSHDOWN, 8, 60)] }] },
      lookup
    )
    const firstNote = mixed.findIndex((f) => f.severity === 'note')
    const lastWarn = mixed.map((f) => f.severity).lastIndexOf('warn')
    return firstNote === -1 || lastWarn === -1 || lastWarn < firstNote
  })())

  g('the summary is null when quiet', healthSummary([]) === null)
  g('the summary counts warnings', healthSummary(noBack)?.includes('to check') === true, healthSummary(noBack) ?? '')
}

console.log('\nEVERY PROGRAM AJM FIT SHIPS')
console.log('Not one warning may fire. This is the whole contract.\n')

const url = (() => {
  try {
    const raw = readFileSync('.env.local', 'utf8')
    for (const line of raw.split(/\r?\n/)) {
      const m = /^\s*DATABASE_URL\s*=\s*(.*)$/.exec(line)
      if (!m) continue
      let v = m[1].trim()
      if (v.length > 1 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) v = v.slice(1, -1)
      return v
    }
  } catch {
    /* no local env */
  }
  return process.env.DATABASE_URL ?? null
})()

if (!url) {
  console.log('  SKIPPED — no DATABASE_URL. The synthetic checks above still ran.')
} else {
  const pg = (await import('pg')).default
  const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
  await c.connect()
  const rows = await c.query(`
    select p.id, p.name, p.location, pd.day_index, pd.name day_name,
           pe.exercise_name, pe.sets, pe.rest_seconds
    from programs p
    join program_days pd on pd.program_id = p.id
    left join program_exercises pe on pe.program_day_id = pd.id
    where p.source = 'blueprint'
    order by p.id, pd.day_index, pe.order_index`)
  await c.end()

  const progs = new Map<string, { name: string; location: 'home' | 'gym' | null; days: Map<number, { name: string; exercises: Array<{ exerciseName: string; sets: number; restSeconds: number }> }> }>()
  for (const r of rows.rows as any[]) {
    let p = progs.get(r.id)
    if (!p) { p = { name: r.name, location: r.location ?? null, days: new Map() }; progs.set(r.id, p) }
    if (!p.days.has(r.day_index)) p.days.set(r.day_index, { name: r.day_name, exercises: [] })
    if (r.exercise_name) {
      p.days.get(r.day_index)!.exercises.push({
        exerciseName: r.exercise_name,
        sets: r.sets ?? 3,
        restSeconds: r.rest_seconds ?? 90,
      })
    }
  }

  g('68 programs loaded', progs.size === 68, String(progs.size))

  const offenders: string[] = []
  const noteTally: Record<string, number> = {}
  // location is passed on purpose: without it the equipment warning is skipped
  // and "no shipped program triggers a warning" would pass for the wrong
  // reason. The 34 home programs are the whole point of that check.
  let homeSeen = 0
  for (const p of progs.values()) {
    const days = [...p.days.entries()].sort((a, b) => a[0] - b[0]).map(([, d]) => d)
    if (p.location === 'home') homeSeen++
    const findings = reviewProgram({ days, location: p.location }, lookup)
    for (const f of findings) {
      if (f.severity === 'warn') offenders.push(`${p.name.slice(0, 46)} :: ${f.code} :: ${f.title}`)
      else noteTally[f.code] = (noteTally[f.code] ?? 0) + 1
    }
  }

  g('no shipped program triggers a warning', offenders.length === 0, offenders.length ? `${offenders.length} did` : '')
  for (const o of offenders.slice(0, 10)) console.log('         ' + o)
  g('and 34 of them were checked AS home programs', homeSeen === 34, `${homeSeen} were`)

  /* Every seeded program states its location, which is what makes the check
     above mean anything. Asserted rather than assumed: a seed that stopped
     setting it would turn the equipment warning off across the library and
     nothing else would notice. */
  const unlocated = [...progs.values()].filter((p) => p.location == null)
  g('every shipped program says where it is done', unlocated.length === 0, `${unlocated.length} do not`)

  /* The custom programs, REPORTED not asserted. lib/custom-program.ts never
     wrote the location column until this commit, so every one of these is
     null and every location-gated rule skipped it -- including three live
     assignments on a program whose own NAME ends in "Gym". The fix carries
     the location across when a program is copied, which only takes effect on
     the next save, so this count goes down over time rather than to zero now.
     No assertion, because the honest number today is "all of them". */
  const custom = await (async () => {
    const c2 = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
    await c2.connect()
    const r = await c2.query(
      `select p.name, p.location, p.goal, count(pa.id) assignments
       from programs p left join program_assignments pa on pa.program_id = p.id
       where p.source = 'custom' group by p.id, p.name, p.location, p.goal order by p.name`
    )
    await c2.end()
    return r.rows as Array<{ name: string; location: string | null; goal: string | null; assignments: string }>
  })()
  console.log(`\n  custom programs, and the two columns the builder never wrote (${custom.length}):`)
  for (const p of custom) {
    console.log(
      `    ${W(p.name.slice(0, 40), 42)} location ${W(p.location ?? '(null)', 8)} goal ${W(p.goal ?? '(null)', 10)} ${p.assignments} assignment(s)`
    )
  }

  console.log('\n  notes across the 68 (allowed, these are observations):')
  const entries = Object.entries(noteTally).sort((a, b) => b[1] - a[1])
  if (entries.length === 0) console.log('    none at all')
  for (const [code, n] of entries) console.log(`    ${W(code, 24)} ${n}`)

  // The home full-body threes have no vertical pull: a pulldown needs a bar
  // and the home library is dumbbells. A sensible constraint, so it is a note
  // and it must stay one. If this count moves, something in the catalog or
  // the pattern table changed and somebody should know which.
  g(
    'exactly three shipped programs are missing a movement pattern',
    (noteTally.missing_pattern ?? 0) === 3,
    `${noteTally.missing_pattern ?? 0} are`
  )

  /* ── The library against the hypertrophy volume evidence ─────────────── *
   *
   * RES-001 in lib/research.ts, the ACSM 2026 position stand, puts hypertrophy
   * at >=10 sets per week per muscle group. This is the measurement that was
   * missing when that gap was first recorded: it had been inferred from the
   * SHIPPED_FLOOR constants, which describe the thinnest program in the
   * library rather than what any program actually carries.
   *
   * The real numbers are below, and they say the gap is not in a threshold.
   * Every one of the 68 falls short somewhere, so no check could fire on it
   * without telling every client the program Anthony sold them is deficient.
   * Closing it means adding sets to the programs, which is a decision about
   * the product.
   *
   * Reported, never failed. The day somebody rebuilds the library this is the
   * before-and-after.
   *
   * Core is excluded from the comparison on purpose. The ACSM figure is a
   * HYPERTROPHY target and core work is not prescribed for hypertrophy by
   * anyone, here or elsewhere; holding it to that number is a category error
   * rather than a finding. Its real spread is printed anyway.
   */
  const TARGET = 10
  const HYPERTROPHY_GROUPS = ['chest', 'back', 'shoulders', 'arms', 'legs']
  const setsByGroup: Record<string, number[]> = {}
  for (const grp of MUSCLE_GROUPS) setsByGroup[grp.key] = []
  let programsShort = 0

  for (const p of progs.values()) {
    const days = [...p.days.entries()].sort((a, b) => a[0] - b[0]).map(([, d]) => d)
    const vol = volumeOf({ days }, lookup)
    let short = false
    for (const grp of MUSCLE_GROUPS) {
      const s = vol.setsByGroup[grp.key] ?? 0
      setsByGroup[grp.key].push(s)
      if (HYPERTROPHY_GROUPS.indexOf(grp.key) !== -1 && s > 0 && s < TARGET) short = true
    }
    if (short) programsShort++
  }

  console.log(`\n  weekly SETS per muscle group across the 68, against RES-001's >=${TARGET}:`)
  console.log('    ' + W('group', 12) + W('min', 6) + W('median', 8) + W('max', 6) + 'below target')
  for (const grp of MUSCLE_GROUPS) {
    const v = setsByGroup[grp.key].slice().sort((a, b) => a - b)
    const below = v.filter((x) => x > 0 && x < TARGET).length
    const note = HYPERTROPHY_GROUPS.indexOf(grp.key) === -1 ? `${below}  (not a hypertrophy target)` : String(below)
    console.log('    ' + W(grp.key, 12) + W(v[0], 6) + W(v[Math.floor(v.length / 2)], 8) + W(v[v.length - 1], 6) + note)
  }
  console.log(`\n    ${programsShort} of ${progs.size} programs fall below ${TARGET} sets on at least one`)
  console.log('    muscle group trained for size. Legs clear it everywhere; the upper body')
  console.log('    does not.')

  /* ── Which of those shortfalls are worth closing ─────────────────────── *
   *
   * The gap is a function of training frequency, not of the threshold. Five
   * groups at ten weekly sets is fifty working sets, which is 25 a session at
   * two days a week and 8.3 at six. Measured here, closing it takes a 2-day
   * program from 38 minutes a session to about 71, and a 6-day one from 34 to
   * 37.
   *
   * So the 51 split into two piles that want different answers: the ones
   * where this is a few minutes, and the ones where it is a different product
   * sold to somebody who said they have two days a week. canCloseGap in
   * lib/volume.ts draws the line, at a session ceiling that is a stated
   * product decision rather than a measurement.
   */
  const closeable: Array<{ name: string; days: number; short: number; added: number; at: number }> = []
  const tooCostly: Array<{ name: string; days: number; short: number; at: number; why: string }> = []

  for (const p of progs.values()) {
    const days = [...p.days.entries()].sort((a, b) => a[0] - b[0]).map(([, d]) => d)
    const training = days.filter((d) => d.exercises.length > 0)
    const vol = volumeOf({ days }, lookup)
    let short = 0
    for (const grp of HYPERTROPHY_GROUPS) {
      const s = vol.setsByGroup[grp] ?? 0
      if (s > 0 && s < TARGET) short += TARGET - s
    }
    if (short === 0) continue
    const mins = training.map((d) => estimateMinutes(d.exercises))
    const avg = mins.reduce((a, b) => a + b, 0) / Math.max(1, mins.length)
    const c = canCloseGap(short, training.length, avg)
    if (c.fits) closeable.push({ name: p.name, days: training.length, short, added: c.addedMinutesPerSession, at: c.minutesAtTarget })
    else tooCostly.push({ name: p.name, days: training.length, short, at: c.minutesAtTarget, why: c.blockedBy ?? '?' })
  }

  console.log(`\n  CLOSEABLE inside a ${SESSION_CEILING_MINUTES}-minute session: ${closeable.length} programs`)
  const byDays: Record<number, { n: number; sets: number; added: number }> = {}
  for (const r of closeable) {
    const b = (byDays[r.days] ??= { n: 0, sets: 0, added: 0 })
    b.n++; b.sets += r.short; b.added += r.added
  }
  console.log('    ' + W('days/wk', 9) + W('programs', 10) + W('sets to add', 13) + 'avg added per session')
  for (const d of Object.keys(byDays).map(Number).sort()) {
    const b = byDays[d]
    console.log('    ' + W(d, 9) + W(b.n, 10) + W(b.sets, 13) + (b.added / b.n).toFixed(1) + ' min')
  }
  console.log(`    total sets to add across these: ${closeable.reduce((a, b) => a + b.short, 0)}`)

  console.log(`\n  WOULD CHANGE THE PRODUCT: ${tooCostly.length} programs`)
  for (const r of tooCostly.sort((a, b) => b.short - a.short)) {
    console.log('    ' + W(r.days + ' days', 8) + W(r.short + ' sets short', 15) + W('-> ' + r.at + ' min/session', 22) + W('(' + r.why + ')', 10) + r.name.slice(0, 40))
  }
  console.log('\n    These are not defects. A client with two or three days a week is better')
  console.log('    served by sensible sessions than by the arithmetic of a weekly target,')
  console.log('    and RES-001 does not say what to do when frequency makes it impractical.')
  console.log('\n    Editing any of this writes to programs clients are running. AGENTS.md')
  console.log('    requires a confirmed write, so nothing here changes the database.')

  g('no muscle group is left untrained in any shipped program',
    MUSCLE_GROUPS.every((grp) => setsByGroup[grp.key].every((s) => s > 0)),
    'every group gets something in all 68')
  g('legs clear the hypertrophy target throughout',
    setsByGroup.legs.every((s) => s >= TARGET),
    `min ${Math.min(...setsByGroup.legs)} sets`)
}

/* ── A target that cannot be reached by editing sets ────────────────────── */
{
  console.log('\nUNREACHABLE VOLUME TARGETS\n')
  const ex = (exerciseName: string, sets: number) => ({ exerciseName, sets, restSeconds: 90 })
  const run = (exercises: Array<{ exerciseName: string; sets: number; restSeconds: number }>) =>
    reviewProgram({ days: [{ name: 'Day 1', exercises }] }, lookup)
  // Scoped per group on purpose. A one-day synthetic week is short on nearly
  // everything, so an unscoped search for the code finds whichever group
  // happens to be thin and proves nothing about the one under test.
  const noteFor = (fs: Finding[], group: string) =>
    fs.find((f) => f.code === 'unreachable_target' && new RegExp('^' + group, 'i').test(f.title))

  // One shoulder exercise caps the group at 5 weekly sets. No edit reaches 10.
  const oneShoulder = run([ex('Standing Military Press', 3), ex('Barbell Squat', 4)])
  const note = noteFor(oneShoulder, 'shoulders')
  g('one exercise for a group is flagged', note != null, note?.title ?? 'not flagged')
  g('  and it is a note, never a warning', note?.severity === 'note', note?.severity ?? '-')
  g('  it names the ceiling, not a set count to add',
    /capped at 5 sets/.test(note?.title ?? '') && /adding another/.test(note?.detail ?? ''),
    note?.detail?.slice(0, 64) ?? '-')

  // Two exercises reach 10, so there is nothing to say.
  const twoShoulders = run([
    ex('Standing Military Press', 3),
    ex('Side Lateral Raise', 3),
    ex('Barbell Squat', 4),
  ])
  g('two exercises can reach the target, so it is silent',
    noteFor(twoShoulders, 'shoulders') == null,
    '2 x 5 = 10')

  // A group already at the target is silent even though its nominal ceiling is
  // 5: the ceiling only matters when the group is short.
  const alreadyThere = run([ex('Barbell Squat', 10)])
  g('a group already at the target is silent',
    noteFor(alreadyThere, 'legs') == null,
    '10 sets from one exercise is over the cap but not a problem to report')

  // Core is excluded on purpose: 10 sets is a hypertrophy figure and nobody
  // programs core for size, so every program in the library would trip it.
  const coreOnly = run([ex('Crunches', 3), ex('Barbell Squat', 4)])
  g('core is never flagged for it', noteFor(coreOnly, 'core') == null, '3 sets, one exercise')

  // An untrained group is a different finding and must not double-report.
  const noShoulders = run([ex('Barbell Bench Press - Medium Grip', 3), ex('Barbell Squat', 4)])
  g('a group with nothing at all is not called unreachable',
    noteFor(noShoulders, 'shoulders') == null,
    'zero sets is missing_group territory, not a ceiling problem')
}

/* ── A gym lift in a home program ───────────────────────────────────────── */
{
  console.log('\nEQUIPMENT AGAINST THE STATED LOCATION\n')
  const ex = (exerciseName: string) => ({ exerciseName, sets: 3, restSeconds: 90 })
  const run = (names: string[], location?: 'home' | 'gym' | null) =>
    reviewProgram({ location, days: [{ name: 'Day 1', exercises: names.map(ex) }] }, lookup)
  const equip = (fs: Finding[]) => fs.find((f) => f.code === 'gym_equipment_at_home')

  const athome = run(['Barbell Squat', 'Dumbbell Bench Press'], 'home')
  const f = equip(athome)
  g('a barbell lift in a home program is flagged', f != null, f?.title ?? 'not flagged')
  g('  as a WARNING, not a note', f?.severity === 'warn', f?.severity ?? '-')
  g('  and it names the exercise', /Barbell Squat/.test(f?.detail ?? ''), f?.detail?.slice(0, 70) ?? '-')
  g('  but not the dumbbell one beside it',
    !/Dumbbell Bench Press/.test(f?.detail ?? ''),
    'a dumbbell press is fine at home; it needs a bench, which is a different finding')

  g('the same program in a gym says nothing', equip(run(['Barbell Squat', 'Dumbbell Bench Press'], 'gym')) == null)

  /* THE CASE THAT IS MOST OF PRODUCTION. Every custom program has location
     null, because lib/custom-program.ts never wrote the column. A null must
     stay silent rather than defaulting either way: guessing 'home' would warn
     on three live assignments that are correct, and guessing 'gym' would say
     nothing about a barbell lift in somebody's living room. */
  g('an unset location is silent, not assumed', equip(run(['Barbell Squat'], null)) == null, 'null')
  g('  and so is an absent one', equip(run(['Barbell Squat'])) == null, 'undefined')

  /* Counted and worded per exercise, not per prescription. The same lift on
     three days is one problem to solve. */
  const many = reviewProgram(
    {
      location: 'home',
      days: [
        { name: 'A', exercises: [ex('Barbell Squat'), ex('Cable Crossover')] },
        { name: 'B', exercises: [ex('Barbell Squat'), ex('Barbell Curl')] },
      ],
    },
    lookup
  )
  const fm = equip(many)
  g('a lift on two days counts once', /^3 exercises need a gym$/.test(fm?.title ?? ''), fm?.title ?? '-')

  const one = equip(run(['Barbell Squat', 'Pushups'], 'home'))
  g('and one reads as one', /^1 exercise needs a gym$/.test(one?.title ?? ''), one?.title ?? '-')

  /* A home program of dumbbells and bodyweight is the normal case and must be
     quiet, medicine ball included — two of the 34 use one. */
  g('dumbbells, bodyweight and a medicine ball are fine at home',
    equip(run(['Dumbbell Bench Press', 'Pushups', 'Rope Jumping', 'Chest Push (multiple response)'], 'home')) == null,
    'nothing here needs a gym')
}

/* ── The pattern check itself ───────────────────────────────────────────── */
{
  console.log('\nMOVEMENT PATTERNS\n')
  const ex = (exerciseName: string) => ({ exerciseName, sets: 3, restSeconds: 90 })
  const run = (names: string[]) =>
    reviewProgram({ days: [{ name: 'Day 1', exercises: names.map(ex) }] }, lookup)
  const codes = (names: string[]) => run(names).map((f) => f.code)

  const complete = [
    'Barbell Bench Press - Medium Grip',
    'Standing Military Press',
    'Bent Over Barbell Row',
    'Wide-Grip Lat Pulldown',
    'Barbell Squat',
    'Romanian Deadlift',
  ]
  g('a week covering all six essentials says nothing', !codes(complete).includes('missing_pattern'))

  const noHinge = complete.filter((n) => n !== 'Romanian Deadlift')
  const f = run(noHinge).find((x) => x.code === 'missing_pattern')
  g('dropping the hinge is noticed', Boolean(f), f?.title ?? 'not noticed')
  g('and it is a note, never a warning', f?.severity === 'note', f?.severity ?? '-')

  // Muscle volume cannot see this: a pulldown and a row are both "back".
  const rowsOnly = complete.filter((n) => n !== 'Wide-Grip Lat Pulldown')
  const f2 = run(rowsOnly).find((x) => x.code === 'missing_pattern')
  g('all-horizontal pulling is noticed, which volume alone cannot see', Boolean(f2), f2?.title ?? '')

  // An empty shell is an unfinished program, not a programming opinion.
  g('a week missing everything says nothing about patterns', !codes(['Plank']).includes('missing_pattern'))
}

/* ── Who actually reads any of this ─────────────────────────────────────── *
 *
 * A tripwire on a fact, not on behaviour. Every check in this file verifies
 * that the findings are RIGHT; none of them could notice that nobody with the
 * authority to act on them ever sees one.
 *
 * On 6 Dec 2026 I wrote in a commit message that the unreachable_target note
 * reaches Anthony "every time he opens the builder". I had checked that it
 * rendered and not who was looking at it. reviewProgram has one caller, in
 * the CLIENT app, and nothing on the trainer side imports this module — so
 * the claim was false and no verifier here was capable of saying so.
 *
 * This one is. If the import list below ever grows a trainer surface, the
 * check fails and tells whoever did it to go and read the module header,
 * because that is the day an override record starts being worth building.
 */
console.log('\nWHO READS THESE FINDINGS\n')
{
  const importers: string[] = []
  const roots = ['app', 'components', 'lib']
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`
      if (e.isDirectory()) walk(p)
      else if (/\.tsx?$/.test(e.name)) {
        const src = readFileSync(p, 'utf8')
        // The module itself is not an importer of itself.
        if (p.endsWith('lib/program-health.ts')) continue
        if (/from '@\/lib\/program-health'|from '\.\.\/lib\/program-health/.test(src)) importers.push(p)
      }
    }
  }
  for (const r of roots) walk(r)

  /* Importing the Finding TYPE is not reading a finding. ProgramReview.tsx
     does exactly that and renders what it is handed, which is why the
     assertion is about who CALLS reviewProgram -- my first draft said
     "exactly one file imports this" and failed on its own second importer. */
  const callers = importers.filter((p) => /\breviewProgram\s*\(/.test(readFileSync(p, 'utf8')))
  for (const p of importers.sort()) {
    console.log(`        ${p}${callers.includes(p) ? '   <- calls reviewProgram' : '   (type only)'}`)
  }
  g('exactly one file calls reviewProgram', callers.length === 1, `${callers.length} do`)
  g('  and it is the client-facing builder',
    callers[0] === 'components/studio/builder/ProgramBuilder.tsx',
    callers[0] ?? 'none')
  const trainerSide = importers.filter((p) => p.includes('/luffy/') || p.includes('components/admin'))
  g('  nothing on the trainer side sees a finding', trainerSide.length === 0,
    trainerSide.length
      ? `${trainerSide.join(', ')} -- read the module header, this changes what an override log is worth`
      : 'which is why no override record was built; see ALIGNMENT in lib/research.ts')
}

console.log(fail === 0 ? '\nAll health checks passed.' : `\n${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
