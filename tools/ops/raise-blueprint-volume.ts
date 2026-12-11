/**
 * Raise weekly volume on the blueprint programs that can take it.
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs \
 *     tools/ops/raise-blueprint-volume.ts [--only=<text>] [--max=N] [--confirm]
 *
 * WHY THIS IS .ts WHEN EVERY OTHER OPS SCRIPT IS .mjs. It has to agree exactly
 * with the report in tools/verify-program-health.ts, which means using the
 * same volumeOf and the same canCloseGap rather than a second implementation
 * of the grouping rule. Two implementations of "which muscle group does this
 * exercise count toward" would drift, and the first symptom would be this
 * script writing sets the report did not ask for. So it imports them, and it
 * takes the strip-types invocation the 71 verifiers already use. _lib.mjs
 * imports fine from here.
 *
 * WHAT IT DOES. RES-001 in lib/research.ts puts hypertrophy at >=10 weekly
 * sets per muscle group. 51 of the 68 blueprint programs are below that on at
 * least one group trained for size. Forty of them can close the gap inside a
 * 60-minute session without the session growing by more than half -- see
 * canCloseGap -- and this adds the sets to those forty only. The other eleven
 * are all two- and three-day programs where closing it would mean selling
 * somebody a different commitment than the one they agreed to; it leaves them
 * alone and says so.
 *
 * HOW IT ADDS THEM. By raising `sets` on exercises that ALREADY train the
 * short group, never by adding exercises. That keeps exercise selection,
 * equipment, day structure and session shape exactly as a coach built them --
 * the only thing that changes is a number. Sets are distributed round-robin
 * across the eligible exercises so no single prescription takes the whole
 * increase.
 *
 * THE PER-EXERCISE CAP IS 5, and it is measured rather than chosen: across the
 * library's 1,502 prescriptions, 3 sets is 61%, 4 is 18%, 5 is 6% and 6 is
 * 0.8% -- twelve rows. Capping at 5 keeps every edited prescription inside
 * what the library already ships. Where the cap binds before the gap closes,
 * the program is reported as PARTIAL rather than quietly left short.
 *
 * SAFETY. Dry run unless --confirm, per tools/ops/_lib.mjs. It prints every
 * single exercise it would touch, with its before and after, because twelve
 * clients are currently assigned one of these programs and AGENTS.md requires
 * a confirmed write. --only takes a substring to do one program at a time and
 * --max limits how many programs are touched in a run; both exist because
 * "never bulk-write from an unreviewed query" is easier to honour when the
 * tool makes a small run possible.
 *
 * It does NOT touch: workout history, program assignments, any program whose
 * source is not 'blueprint', reps, rest, exercise names, or day structure.
 */
import { parseArgs, supa, requireConfirm, logAction } from './_lib.mjs'
import { volumeOf } from '../../lib/program-health.ts'
import {
  canCloseGap,
  distributeSets,
  SESSION_CEILING_MINUTES,
  MAX_SESSION_GROWTH,
  HYPERTROPHY_SETS_PER_WEEK,
} from '../../lib/volume.ts'
import { MUSCLE_GROUPS, estimateMinutes } from '../../lib/builder-rules.ts'
import { mechanicOf } from '../../lib/exercise-mechanics.ts'
import { readFileSync } from 'node:fs'

const TARGET = HYPERTROPHY_SETS_PER_WEEK
/** Core is not a hypertrophy target; see the note in verify-program-health. */
const GROUPS = ['chest', 'back', 'shoulders', 'arms', 'legs']
/** Measured from the library: 5 is its 99th percentile prescription. */
const MAX_SETS_PER_EXERCISE = 5

/**
 * How much one prescription may rise in a single pass.
 *
 * The first version had only the absolute cap, and the dry run showed what
 * that produces: "Dumbbell Bicep Curl 2 → 5 sets", tripling a curl. Every one
 * of those lands inside the library's normal range and none of them is
 * something a coach would do -- faced with needing more arm volume they add an
 * exercise, they do not treble one.
 *
 * Two sets. From the library's modal 3 that is 3 → 5, and from a 2 it is
 * 2 → 4, both ordinary prescriptions. A product decision, not a measurement:
 * nothing in lib/research.ts speaks to how fast volume may be raised, so this
 * is restraint rather than evidence.
 */
const MAX_SET_INCREASE = 2

const args = parseArgs()
const only = typeof args.only === 'string' ? args.only.toLowerCase() : null

/**
 * `--max` must carry a number.
 *
 * parseArgs gives `true` for a bare `--max`, and the first version treated
 * anything non-string as Infinity -- so typing `--max` to be careful meant all
 * forty programs, the exact opposite of the intent. A flag that silently means
 * "no limit" when somebody reaches for it to impose one is a footgun, so it is
 * now an error.
 */
if (args.max === true) {
  console.error('--max needs a number, e.g. --max=1. Bare --max is refused: it used to mean no limit at all.')
  process.exit(1)
}
const max = typeof args.max === 'string' ? parseInt(args.max, 10) : Infinity
if (typeof args.max === 'string' && (!Number.isFinite(max) || max < 1)) {
  console.error(`--max=${args.max} is not a positive number.`)
  process.exit(1)
}

const W = (s, n) => String(s).padEnd(n)

/* ── The exercise library, for muscle grouping ─────────────────────────── */
const exdb = JSON.parse(readFileSync('public/exercises/exercises.json', 'utf8'))
const byName = {}
for (const e of exdb) byName[e.name.toLowerCase()] = e
const lookup = (n) => byName[String(n).toLowerCase()] ?? null

/** The group this exercise counts toward, by the same rule volumeOf uses. */
const groupOf = (name) => {
  const e = lookup(name)
  if (!e) return null
  for (const g of MUSCLE_GROUPS) {
    if (e.primaryMuscles.some((m) => g.muscles.includes(m))) return g.key
  }
  return null
}

/* ── Load the library ──────────────────────────────────────────────────── */
const db = supa()
const { data: rows, error } = await db
  .from('programs')
  .select('id, name, source, program_days(id, day_index, name, program_exercises(id, order_index, exercise_name, sets, rest_seconds))')
  .eq('source', 'blueprint')
if (error) throw new Error(error.message)

/* ── Who is actually on these programs ─────────────────────────────────── *
 *
 * The first version of this script did not ask, and the first run it did
 * happened to pick a program nobody is assigned. That was luck. With twelve
 * clients spread over eight programs, a later run would have hit a live one
 * without saying so.
 */
const { data: assignments, error: aErr } = await db
  .from('program_assignments')
  .select('program_id, users(name)')
  .is('ended_at', null)
if (aErr) throw new Error(aErr.message)

// Only blueprint ids can match below, but the SUMMARY must not count
// assignments to custom programs as if they were ours: the query returns every
// open assignment, and the first version reported 13 across 9 when the
// blueprint figure is lower.
const blueprintIds = new Set(rows.map((r) => r.id))
const clientsOn = {}
const namesOn = {}
for (const a of assignments ?? []) {
  if (!blueprintIds.has(a.program_id)) continue
  clientsOn[a.program_id] = (clientsOn[a.program_id] ?? 0) + 1
  // Named, not counted. AGENTS.md: list the affected clients before a write
  // that touches more than one, because "3 clients" is not something anybody
  // can sanity-check and "Dana Whitfield twice" is.
  ;(namesOn[a.program_id] ??= []).push(a.users?.name ?? '(unnamed)')
}
const blueprintAssignments = Object.values(clientsOn).reduce((x, y) => x + y, 0)

console.log(`Loaded ${rows.length} blueprint programs.`)
console.log(
  `${blueprintAssignments} active assignment${blueprintAssignments === 1 ? '' : 's'} across ${Object.keys(clientsOn).length} of them` +
    ` (${(assignments?.length ?? 0) - blueprintAssignments} more are on custom programs and are not touched).`
)
console.log(`Target: ${TARGET} weekly sets per group trained for size (${GROUPS.join(', ')}).`)
console.log(`Cap: ${MAX_SETS_PER_EXERCISE} sets per exercise. Ceiling: ${SESSION_CEILING_MINUTES} min, growth limit ${MAX_SESSION_GROWTH * 100}%.`)

/* ── Build the plan ────────────────────────────────────────────────────── */
let plan = []
const skipped = []

for (const p of rows) {
  if (only && !String(p.name).toLowerCase().includes(only)) continue

  const days = (p.program_days ?? [])
    .slice()
    .sort((a, b) => a.day_index - b.day_index)
    .map((d) => ({
      name: d.name,
      exercises: (d.program_exercises ?? [])
        .slice()
        .sort((a, b) => a.order_index - b.order_index)
        .map((e) => ({
          id: e.id,
          exerciseName: e.exercise_name,
          sets: e.sets ?? 3,
          restSeconds: e.rest_seconds ?? 90,
        })),
    }))

  const training = days.filter((d) => d.exercises.length > 0)
  if (training.length === 0) continue

  const vol = volumeOf({ days }, lookup)
  const short = {}
  let totalShort = 0
  for (const g of GROUPS) {
    const s = vol.setsByGroup[g] ?? 0
    if (s > 0 && s < TARGET) { short[g] = TARGET - s; totalShort += TARGET - s }
  }
  if (totalShort === 0) continue

  const mins = training.map((d) => estimateMinutes(d.exercises))
  const avgMin = mins.reduce((a, b) => a + b, 0) / mins.length
  const close = canCloseGap(totalShort, training.length, avgMin)
  if (!close.fits) {
    skipped.push({ name: p.name, days: training.length, short: totalShort, at: close.minutesAtTarget, why: close.blockedBy })
    continue
  }

  // Distribute each group's shortfall round-robin across the exercises that
  // already train it, capped per exercise.
  const edits = []
  const unresolved = {}
  for (const [g, needed] of Object.entries(short)) {
    const eligible = []
    for (const d of days) for (const e of d.exercises) if (groupOf(e.exerciseName) === g) eligible.push(e)
    if (eligible.length === 0) { unresolved[g] = needed; continue }

    // The allocation itself lives in lib/volume.ts and is covered by
    // tools/verify-volume.ts, because it decides what gets written.
    const { allocations, unplaced } = distributeSets(needed, eligible, MAX_SETS_PER_EXERCISE, MAX_SET_INCREASE)
    if (unplaced > 0) unresolved[g] = unplaced
    for (const a of allocations) {
      const e = eligible.find((x) => x.id === a.id)
      edits.push({
        id: a.id,
        group: g,
        name: e.exerciseName,
        from: a.from,
        to: a.to,
        mechanic: mechanicOf({ name: e.exerciseName, mechanic: lookup(e.exerciseName)?.mechanic }),
      })
    }
  }

  if (edits.length === 0) continue
  plan.push({
    id: p.id,
    name: p.name,
    days: training.length,
    short: totalShort,
    addedMinutes: close.addedMinutesPerSession,
    atMinutes: close.minutesAtTarget,
    edits,
    unresolved,
    // A program can be closeable on TIME and still not closeable in PLACE:
    // one shoulder exercise caps at 5 weekly shoulder sets and can never
    // reach 10 by raising sets alone. canCloseGap only ever knew about
    // minutes, so this is the distinction it could not make.
    fullyCloses: Object.keys(unresolved).length === 0,
    clients: clientsOn[p.id] ?? 0,
    clientNames: namesOn[p.id] ?? [],
  })
}

/**
 * Safest and cleanest first, so --max=N is a graduated rollout.
 *
 * The first version sorted by shortfall descending, which took the HARDEST
 * cases first: the program the first run picked stays short on two groups even
 * after the change, and the next one it would have picked was another like it.
 * If the point of --max=1 is a step you can judge before widening, it should
 * be a program that actually reaches the target and that nobody is on.
 *
 *   1. nobody assigned, before programs clients are running
 *   2. fully closes, before the ones that stay short
 *   3. biggest shortfall, so among equals the change is worth most
 */
plan.sort(
  (a, b) =>
    a.clients - b.clients ||
    Number(b.fullyCloses) - Number(a.fullyCloses) ||
    b.short - a.short
)

if (args['unassigned-only'] && args['assigned-only']) {
  console.error('--unassigned-only and --assigned-only are opposites. Pick one.')
  process.exit(1)
}
if (args['unassigned-only']) {
  const before = plan.length
  plan = plan.filter((p) => p.clients === 0)
  console.log(`\n--unassigned-only: ${before - plan.length} programs with clients on them excluded.`)
}
// The mirror image, so the programs people are training can be done as their
// own deliberate step rather than swept along with the rest. Without it the
// only way to reach them is to run the whole plan, which would also take
// another throttled pass at the unassigned ones.
if (args['assigned-only']) {
  const before = plan.length
  plan = plan.filter((p) => p.clients > 0)
  console.log(`\n--assigned-only: ${before - plan.length} programs with nobody on them excluded.`)
}

const limited = plan.slice(0, max)

/* ── Show it all ───────────────────────────────────────────────────────── */
console.log(`\n${'='.repeat(78)}`)
console.log(`PLAN: ${limited.length} program${limited.length === 1 ? '' : 's'} to change${limited.length < plan.length ? ` (of ${plan.length}, limited by --max)` : ''}`)
console.log('='.repeat(78))

let setsAdded = 0
let rowsTouched = 0
for (const p of limited) {
  console.log(`\n${p.name}`)
  console.log(
    `  ${p.days} training days · ${p.short} sets short · +${p.addedMinutes} min/session → ${p.atMinutes} min` +
      ` · ${p.fullyCloses ? 'reaches the target' : 'STAYS SHORT'}` +
      ` · ${p.clients === 0 ? 'no client assigned' : `⚠ ${p.clients} CLIENT${p.clients === 1 ? '' : 'S'} TRAINING THIS`}`
  )
  if (p.clientNames.length) console.log(`    affects: ${p.clientNames.join(', ')}`)
  for (const e of p.edits) {
    console.log(`    ${W(e.group, 10)}${W(e.name.slice(0, 44), 46)}${e.from} → ${e.to} sets${e.mechanic === 'isolation' ? '  (isolation)' : ''}`)
    setsAdded += e.to - e.from
    rowsTouched++
  }
  const un = Object.entries(p.unresolved)
  if (un.length) {
    console.log(`    PARTIAL: still short after the ${MAX_SETS_PER_EXERCISE}-set cap — ${un.map(([g, n]) => `${g} ${n}`).join(', ')}`)
  }
}

if (skipped.length) {
  console.log(`\n${'-'.repeat(78)}`)
  console.log(`LEFT ALONE: ${skipped.length} programs where closing the gap would change the product`)
  for (const s of skipped.sort((a, b) => b.short - a.short)) {
    console.log(`  ${W(s.days + ' days', 8)}${W(s.short + ' short', 11)}${W('→ ' + s.at + ' min', 13)}${W('(' + s.why + ')', 11)}${s.name.slice(0, 40)}`)
  }
}

const full = limited.filter((p) => p.fullyCloses).length
const partial = limited.length - full
console.log(`\n${'='.repeat(78)}`)
console.log(`TOTAL: ${setsAdded} sets across ${rowsTouched} prescriptions in ${limited.length} programs.`)
console.log(`  ${full} reach the ${TARGET}-set target on every group trained for size.`)
console.log(`  ${partial} get closer but stay short: raising sets alone cannot place enough,`)
console.log(`  because a group with one or two exercises caps out before ${TARGET}. Those need an`)
console.log(`  exercise added, which is a coaching decision this script deliberately will not make.`)
console.log(`Nothing else changes: no exercise added or removed, no reps, no rest, no day structure.`)
const liveCount = limited.reduce((a, b) => a + b.clients, 0)
if (liveCount === 0) {
  console.log(`No client is currently assigned any program in this run.`)
} else {
  console.log(`⚠ ${liveCount} client assignment${liveCount === 1 ? '' : 's'} across this run. Those people are training these programs now.`)
}
console.log(`Ordered safest first: unassigned before assigned, reaching the target before staying short.`)
console.log('='.repeat(78))

if (limited.length === 0) {
  console.log('\nNothing to do.')
  process.exit(0)
}

requireConfirm(args, `add ${setsAdded} sets across ${rowsTouched} prescriptions in ${limited.length} blueprint programs`)

/* ── Apply ─────────────────────────────────────────────────────────────── */
let written = 0
for (const p of limited) {
  for (const e of p.edits) {
    const { error: upErr } = await db.from('program_exercises').update({ sets: e.to }).eq('id', e.id)
    if (upErr) {
      console.error(`✗ ${p.name} · ${e.name}: ${upErr.message}`)
      console.error(`  Stopping. ${written} prescriptions were already updated and are NOT rolled back.`)
      process.exit(1)
    }
    written++
  }
  console.log(`✓ ${p.name} — ${p.edits.length} prescriptions`)
}

console.log(`\nUpdated ${written} prescriptions.`)
await logAction({
  action: 'raise_blueprint_volume',
  target: `${limited.length} programs`,
  summary: `Added ${setsAdded} weekly sets across ${written} prescriptions in ${limited.length} blueprint programs, toward RES-001's ${TARGET} sets/week per muscle group.`,
  // An OBJECT, not JSON.stringify of one. ops_action_log.detail is jsonb and
  // the other ops script passes an object; stringifying first stores a jsonb
  // STRING SCALAR, so `detail->'undo'` comes back null and the audit trail
  // cannot be queried, only parsed. The two rows already written this session
  // have string detail and stay that way: the log is append-only by design and
  // revoked from every role including service_role, so they are not editable
  // and the data in them is recoverable with `detail #>> '{}'`.
  detail: {
    target: TARGET,
    capPerExercise: MAX_SETS_PER_EXERCISE,
    maxIncrease: MAX_SET_INCREASE,
    sessionCeiling: SESSION_CEILING_MINUTES,
    growthLimit: MAX_SESSION_GROWTH,
    programs: limited.map((p) => ({
      name: p.name,
      clients: p.clients,
      sets: p.edits.reduce((a, b) => a + (b.to - b.from), 0),
      partial: Object.keys(p.unresolved).length > 0,
    })),
    leftAlone: skipped.map((s) => ({ name: s.name, why: s.why })),
    /**
     * Every prescription touched, with the value it had before.
     *
     * Without this the log says a change happened and not how to undo it, and
     * recomputing the before-values afterwards means trusting that the
     * library has not moved since. The action log is append-only, so this is
     * the durable record: `update program_exercises set sets = <from> where
     * id = <id>` over this list puts the library back exactly.
     */
    undo: limited.flatMap((p) => p.edits.map((e) => ({ id: e.id, from: e.from, to: e.to }))),
  },
})
