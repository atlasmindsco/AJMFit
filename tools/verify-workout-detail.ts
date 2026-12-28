/**
 * The History detail sheet: lib/workout-detail.ts and what shows it.
 *
 * The thing worth guarding is the counting rule, because it is the one that
 * is tempting to "simplify" and the one that silently loses a client's work.
 *
 *   A SET IS WHAT THE CLIENT TICKED.
 *   REPS DECIDE WHETHER IT CAN BE ADDED UP, NOT WHETHER IT HAPPENED.
 *
 * 220 of the 2,589 rows in workout_sets have a weight, are completed, and
 * have no reps. Somebody typed 85 lb, did the set, and never filled the rep
 * box. Drop them and 220 real sets disappear from somebody's history; count
 * them in the volume and the app invents reps nobody performed.
 *
 * It is also why the History list and this sheet have to count the same way.
 * They did not: the list counted every row and 48 of 157 sessions would have
 * shown one number and opened on another, once by ten sets.
 */
import { readFileSync } from 'node:fs'
import {
  groupSets,
  setLine,
  countSets,
  uncountedNote,
  techniqueLabel,
  type RawSetRow,
} from '../lib/workout-detail.ts'
import { sessionTotals } from '../lib/session-summary.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) passed++
  else failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')

const row = (o: Partial<RawSetRow> & { exercise_name: string }): RawSetRow => ({
  original_exercise_name: null,
  intensity_technique: null,
  set_number: 1,
  weight: 100,
  reps: 8,
  rir: null,
  is_intensity_set: false,
  completed: true,
  logged_at: '2026-12-20T10:00:00Z',
  ...o,
})

console.log('\nA TICKED SET IS A SET, WITH OR WITHOUT REPS\n')
{
  const ex = groupSets([
    row({ exercise_name: 'Bench', set_number: 1, weight: 135, reps: 8 }),
    row({ exercise_name: 'Bench', set_number: 2, weight: 135, reps: null }),
  ])
  ok(ex.length === 1 && ex[0].sets.length === 2, 'a set with no reps is still listed', `got ${ex[0]?.sets.length}`)
  ok(ex[0].sets[1].countsTowardTotals === false, 'but it is marked as not countable')
  ok(ex[0].sets[0].countsTowardTotals === true, 'while the one with reps is countable')

  const { ticked, counted } = countSets(ex)
  ok(ticked === 2 && counted === 1, 'ticked and counted are reported separately', `${ticked}/${counted}`)

  /* The volume must not invent reps for the row that has none. */
  const totals = sessionTotals(
    ex.flatMap((e) => e.sets.map((s) => ({ weight: s.weight, reps: s.reps, logged: true }))),
  )
  ok(totals.volume === 135 * 8, 'volume counts only the set with reps', String(totals.volume))
  ok(totals.reps === 8, 'and so does the rep total', String(totals.reps))
}

console.log('\nAN UNTICKED ROW IS THE PROGRAM TALKING, NOT THE CLIENT\n')
{
  const ex = groupSets([
    row({ exercise_name: 'Squat', set_number: 1, completed: true }),
    row({ exercise_name: 'Squat', set_number: 2, completed: false }),
    row({ exercise_name: 'Never Touched', completed: false }),
  ])
  ok(ex.length === 1, 'an exercise with nothing ticked does not appear', `${ex.length} exercises`)
  ok(ex[0].sets.length === 1, 'and an unticked set inside a done exercise does not either')
  ok(!ex.some((e) => e.name === 'Never Touched'), 'specifically, the untouched exercise is absent')
}

console.log('\nA SET TAKEN TO FAILURE IS NOT A SET SOMEBODY FORGOT\n')
{
  /* Every one of the 218 rep-less sets in production is an intensity set.
     The logger for those offers Weight and Fail and never asks for reps,
     because all three techniques are prescribed to failure. Calling that
     "reps not recorded" tells a client they forgot something the app never
     asked them for. */
  const drop = groupSets([
    row({ exercise_name: 'Leg Press', weight: 250, reps: null, is_intensity_set: true, intensity_technique: 'dropset' }),
  ])[0].sets[0]
  ok(setLine(drop) === '250 lb · to failure', 'an intensity set reads as to failure', setLine(drop))
  ok(!/not recorded/.test(setLine(drop)), 'and never as missing data')
  ok(!/× \?|× 0/.test(setLine(drop)), 'and never as a question mark or a zero')
  ok(techniqueLabel(drop) === 'Drop Set', 'the technique is named', String(techniqueLabel(drop)))

  const rp = groupSets([row({ exercise_name: 'A', reps: null, is_intensity_set: true, intensity_technique: 'restpause' })])[0].sets[0]
  ok(techniqueLabel(rp) === 'Rest-Pause', 'rest-pause too', String(techniqueLabel(rp)))
  const pa = groupSets([row({ exercise_name: 'A', reps: null, is_intensity_set: true, intensity_technique: 'partial' })])[0].sets[0]
  ok(techniqueLabel(pa) === 'Partials', 'and partials', String(techniqueLabel(pa)))
  const unknown = groupSets([row({ exercise_name: 'A', reps: null, is_intensity_set: true, intensity_technique: null })])[0].sets[0]
  ok(techniqueLabel(unknown) === 'Intensity', 'an unnamed technique still marks the set', String(techniqueLabel(unknown)))
  const plain = groupSets([row({ exercise_name: 'A', reps: 8 })])[0].sets[0]
  ok(techniqueLabel(plain) === null, 'and a plain set carries no marker')

  /* A PLAIN set with no reps is still a gap, and must keep saying so. */
  const gap = groupSets([row({ exercise_name: 'A', weight: 135, reps: null })])[0].sets[0]
  ok(setLine(gap) === '135 lb · reps not recorded', 'a plain set with no reps still reads as a gap', setLine(gap))

  /* Neither counts toward the totals: no rep count, no volume. */
  ok(drop.countsTowardTotals === false, 'a to-failure set is still not totalled')
}

console.log('\nWORK DONE AFTER THE LAST WORKING SET IS SHOWN AFTER IT\n')
{
  /* An intensity set's set_number restarts at 1, so sorting on the number
     alone puts a drop set between working sets 1 and 2 -- the opposite of
     what happened. */
  const sets = groupSets([
    row({ exercise_name: 'Leg Press', set_number: 1, weight: 347, reps: 6 }),
    row({ exercise_name: 'Leg Press', set_number: 2, weight: 407, reps: 5 }),
    row({ exercise_name: 'Leg Press', set_number: 1, weight: 250, reps: null, is_intensity_set: true, intensity_technique: 'dropset' }),
  ])[0].sets
  ok(sets.length === 3, 'all three sets are listed')
  ok(
    sets[2].isIntensitySet === true,
    'the drop set comes last, not between working sets 1 and 2',
    sets.map((s) => (s.isIntensitySet ? 'drop' : 'set' + s.setNumber)).join(','),
  )
  ok(sets[0].setNumber === 1 && sets[1].setNumber === 2, 'and the working sets keep their order')

  const two = groupSets([
    row({ exercise_name: 'A', set_number: 1, reps: 8 }),
    row({ exercise_name: 'A', set_number: 2, weight: 60, reps: null, is_intensity_set: true, intensity_technique: 'dropset' }),
    row({ exercise_name: 'A', set_number: 1, weight: 80, reps: null, is_intensity_set: true, intensity_technique: 'dropset' }),
  ])[0].sets
  ok(
    two[1].weight === 80 && two[2].weight === 60,
    'and intensity sets keep their own numbering among themselves',
    two.map((s) => String(s.weight)).join(','),
  )
}

console.log('\nTHE GAP IS EXPLAINED, NOT LEFT TO BE NOTICED\n')
{
  const none = groupSets([row({ exercise_name: 'Row', reps: 10 })])
  ok(uncountedNote(none) === null, 'no note when every set has reps')

  const one = groupSets([
    row({ exercise_name: 'Row', set_number: 1, reps: 10 }),
    row({ exercise_name: 'Row', set_number: 2, reps: null }),
  ])
  const n1 = uncountedNote(one)
  ok(n1 !== null && /^One set has no reps recorded/.test(n1), 'one missing set reads in words, not "1"', String(n1))

  const many = groupSets([
    row({ exercise_name: 'Row', set_number: 1, reps: 10 }),
    row({ exercise_name: 'Row', set_number: 2, reps: null }),
    row({ exercise_name: 'Row', set_number: 3, reps: null }),
  ])
  const n2 = uncountedNote(many)
  ok(n2 !== null && n2.startsWith('2 sets'), 'more than one is counted', String(n2))
  ok(n2 !== null && /not in the totals/i.test(n2), 'and says what the consequence is')

  /* The two reasons do not share a sentence. */
  const fail = uncountedNote(groupSets([
    row({ exercise_name: 'Row', set_number: 1, reps: 10 }),
    row({ exercise_name: 'Row', set_number: 1, reps: null, is_intensity_set: true, intensity_technique: 'dropset' }),
  ]))
  ok(fail !== null && /taken to failure/.test(fail), 'a to-failure set is described as that', String(fail))
  ok(fail !== null && !/no reps recorded/.test(fail), 'and not as reps somebody failed to record', String(fail))

  const both = uncountedNote(groupSets([
    row({ exercise_name: 'Row', set_number: 1, reps: 10 }),
    row({ exercise_name: 'Row', set_number: 2, reps: null }),
    row({ exercise_name: 'Row', set_number: 1, reps: null, is_intensity_set: true, intensity_technique: 'partial' }),
  ]))
  ok(both !== null && /taken to failure/.test(both) && /no reps recorded/.test(both), 'both reasons appear when both apply', String(both))
  ok(both !== null && /^[A-Z]/.test(both), 'the sentence starts with a capital whichever clause is first', String(both))
  ok(both !== null && !/, and [A-Z]/.test(both), 'and the second clause does not', String(both))
}

console.log('\nEACH KIND OF SET IS WRITTEN THE WAY THAT KIND IS WRITTEN\n')
{
  const loaded = groupSets([row({ exercise_name: 'A', weight: 135, reps: 8 })])[0].sets[0]
  ok(setLine(loaded) === '135 lb × 8', 'a loaded set', setLine(loaded))

  const bw = groupSets([row({ exercise_name: 'A', weight: null, reps: 12 })])[0].sets[0]
  ok(setLine(bw) === '× 12', 'bodyweight has no load to print', setLine(bw))
  ok(!setLine(bw).includes('0 lb'), 'and specifically never reads "0 lb"')

  const zero = groupSets([row({ exercise_name: 'A', weight: 0, reps: 12 })])[0].sets[0]
  ok(setLine(zero) === '× 12', 'a stored zero is bodyweight too', setLine(zero))

  const noReps = groupSets([row({ exercise_name: 'A', weight: 85, reps: null })])[0].sets[0]
  ok(/reps not recorded/i.test(setLine(noReps)), 'a missing rep count says so', setLine(noReps))
  ok(!/×\s*0|x 0/.test(setLine(noReps)), 'rather than printing zero reps, which would be a lie')
  ok(setLine(noReps).includes('85 lb'), 'and still shows the weight that was typed')
}

console.log('\nIT READS BACK IN THE ORDER IT WAS DONE\n')
{
  /* Names chosen so performed order, alphabetical order and query order are
     three DIFFERENT answers. With names like First/Second/Third the first two
     coincide and the check proves nothing. */
  const ex = groupSets([
    row({ exercise_name: 'Zercher Squat', logged_at: '2026-12-20T09:00:00Z' }),
    row({ exercise_name: 'Arnold Press', logged_at: '2026-12-20T11:00:00Z' }),
    row({ exercise_name: 'Machine Fly', logged_at: '2026-12-20T10:00:00Z' }),
  ])
  const got = ex.map((e) => e.name).join(',')
  ok(got === 'Zercher Squat,Machine Fly,Arnold Press', 'exercises come back in the order they were performed', got)
  ok(got !== 'Arnold Press,Machine Fly,Zercher Squat', 'not alphabetically', got)
  ok(got !== 'Zercher Squat,Arnold Press,Machine Fly', 'and not in the order the rows arrived', got)

  const sets = groupSets([
    row({ exercise_name: 'A', set_number: 3, logged_at: '2026-12-20T09:00:00Z' }),
    row({ exercise_name: 'A', set_number: 1, logged_at: '2026-12-20T09:05:00Z' }),
    row({ exercise_name: 'A', set_number: 2, logged_at: '2026-12-20T09:10:00Z' }),
  ])[0].sets
  ok(
    sets.map((s) => s.setNumber).join(',') === '1,2,3',
    'sets go by the client\u2019s own numbering, not by when they were saved',
    sets.map((s) => s.setNumber).join(','),
  )
}

console.log('\nA SWAP IS NAMED\n')
{
  const ex = groupSets([
    row({ exercise_name: 'Smith Calf Raise', original_exercise_name: 'Standing Calf Raises' }),
  ])
  ok(ex[0].swappedFrom === 'Standing Calf Raises', 'the exercise it replaced is kept', String(ex[0].swappedFrom))

  const same = groupSets([row({ exercise_name: 'Bench', original_exercise_name: 'Bench' })])
  ok(same[0].swappedFrom === null, 'a row naming itself is not a swap')

  const blank = groupSets([row({ exercise_name: 'Bench', original_exercise_name: '  ' })])
  ok(blank[0].swappedFrom === null, 'and neither is whitespace')
}

console.log('\nNUMBERS SURVIVE THE WIRE\n')
{
  /* numeric() comes back from PostgREST as a string. */
  const ex = groupSets([row({ exercise_name: 'A', weight: '77.50', reps: '10', set_number: '2', rir: '2' })])
  const s = ex[0].sets[0]
  ok(s.weight === 77.5, 'a numeric weight arrives as a string and is still a number', String(s.weight))
  ok(s.reps === 10, 'so do reps', String(s.reps))
  ok(s.setNumber === 2, 'and the set number', String(s.setNumber))
  ok(s.rir === 2, 'and RIR', String(s.rir))
  ok(setLine(s) === '77.5 lb × 10', 'and it prints without a stray zero', setLine(s))

  const empty = groupSets([row({ exercise_name: 'A', rir: '' })])[0].sets[0]
  ok(empty.rir === null, 'an empty string is absent, not zero', String(empty.rir))
}

console.log('\nTHE LIST AND THE SHEET COUNT THE SAME WAY\n')
{
  const workout = read('lib/workout.ts')
  const historyFn = workout.slice(
    workout.indexOf('export async function fetchWorkoutHistory'),
    workout.indexOf('export async function fetchWorkoutDetail'),
  )
  ok(historyFn.length > 0, 'found fetchWorkoutHistory to inspect')
  ok(
    /\.select\('workout_id, weight, reps, completed'\)/.test(historyFn),
    'the list reads the completed flag',
  )
  ok(
    /if \(!s\.completed\) continue/.test(historyFn),
    'and skips a row the client never ticked',
    'otherwise the list says 18 and the sheet opens on 8',
  )
}

console.log('\nA SESSION IS READ AS ITS OWNER, NOT BY UUID ALONE\n')
{
  const workout = read('lib/workout.ts')
  const at = workout.indexOf('export async function fetchWorkoutDetail')
  const fn = at < 0 ? '' : workout.slice(at, workout.indexOf('\n}', at))
  ok(fn.length > 0, 'found fetchWorkoutDetail to inspect')
  ok(/userId: string/.test(fn), 'it takes the user it is reading for')

  const workoutRead = fn.slice(fn.indexOf(".from('workouts')"), fn.indexOf('.maybeSingle()'))
  ok(
    /\.eq\('user_id', userId\)/.test(workoutRead),
    'and the session read is scoped to them, not matched on a uuid alone',
    'RLS covers this today; a reader that only matches an id is one policy change from an enumeration hole',
  )
  ok(/\.eq\('id', workoutId\)/.test(workoutRead), 'as well as to the session asked for')
  ok(
    /\.eq\('user_id', userId\)/.test(fn.slice(fn.indexOf("from('exercise_prs')"))),
    'and so is the record count',
  )
}

console.log('\nTHE SHEET DOES NOT INVENT A SECOND SET OF NUMBERS\n')
{
  const sheet = read('components/studio/WorkoutDetailSheet.tsx')
  ok(/from '@\/lib\/session-summary'/.test(sheet), 'it imports the shared totals')
  ok(/sessionTotals\(/.test(sheet), 'and uses sessionTotals for the figures')
  ok(/exerciseLines\(/.test(sheet), 'and exerciseLines for the share card')
  ok(
    !/volume\s*\+=|reduce\(\(.*w\s*\*\s*r/.test(sheet),
    'and does no volume arithmetic of its own',
    'a second definition is how a history row ends up contradicting the day',
  )
  ok(
    /import ShareSheet from '@\/components\/studio\/ShareSheet'/.test(sheet),
    'sharing a past session reuses the completion screen\u2019s sheet',
  )
  ok(/<ShareSheet\b/.test(sheet), 'and actually renders it, rather than only naming it')
  ok(/uncountedNote\(/.test(sheet), 'and the gap sentence is shown')

  /* The set row itself. Bounded to the row, for the reason given below. */
  const rowAt = sheet.indexOf('{setLine(s)}')
  const setRow = rowAt < 0 ? '' : sheet.slice(sheet.lastIndexOf('<div key={j}', rowAt), sheet.indexOf('</div>', rowAt + 400))
  ok(rowAt >= 0 && setRow.length > 0, 'found the set row to inspect')
  /* Raised from 1800 when the warm-up marker was added to the row. Still a
     bound, not a removal: the point is that the slice is the ROW and not the
     whole sheet, so a wrong anchor fails instead of matching anywhere. */
  ok(setRow.length < 2200, 'and the slice is the row, not the whole sheet', `${setRow.length} chars`)
  ok(/s\.isWarmup && \(/.test(setRow), 'and a warm-up is marked as one in the row')

  ok(
    /\{techniqueLabel\(s\)\}/.test(setRow),
    'the marker prints the technique name',
    'a hardcoded "intensity" loses which technique the client actually chose',
  )
  ok(
    /s\.isIntensitySet \? '' :/.test(setRow),
    'and an intensity set shows no set number',
    'its numbering restarts at 1, so "Set 1" under working Set 2 reads as a repeat',
  )
  ok(/Set \$\{s\.setNumber\}/.test(setRow), 'while a working set still shows its number')

  const progress = read('app/studio/progress/page.tsx')

  /* Bound the slice to the row itself. Running it to end-of-file was the
     bug in the first draft of this guard: the error dialog further down has
     its own <button> and its own min-h-tap, so deleting BOTH from the
     history row still passed. Three mutations walked through it. */
  const mapAt = progress.indexOf('historyShown.map')
  const rowBlock = mapAt < 0 ? '' : progress.slice(mapAt, progress.indexOf('))}', mapAt))
  ok(mapAt >= 0 && rowBlock.length > 0, 'found the history row to inspect', String(rowBlock.length))
  ok(rowBlock.length < 2500, 'and the slice is the row, not half the screen', `${rowBlock.length} chars`)

  ok(/<button/.test(rowBlock), 'a history row is a button')
  ok(/onClick=\{\(\) => openDetail\(w\.id\)\}/.test(rowBlock), 'which opens that session')
  ok(/min-h-tap/.test(rowBlock), 'at a real tap size')
  /* The attribute's OWN value, not the rest of the row. Slicing from
     aria-label= to the end let the row's visible {w.day_name} satisfy this
     while the label itself said only "Open". */
  const labelAt = rowBlock.indexOf('aria-label=')
  const labelValue = labelAt < 0 ? '' : rowBlock.slice(labelAt, rowBlock.indexOf('\n', labelAt))
  ok(labelAt >= 0, 'and says what it opens to a screen reader')
  ok(
    /w\.day_name/.test(labelValue),
    'naming the session, not just "open"',
    labelValue.trim(),
  )
  ok(
    /see every set|every set/i.test(labelValue),
    'and saying what opening it gives you',
    labelValue.trim(),
  )
}

console.log(`\n${failed === 0 ? `All ${passed} checks passed.` : `${failed} CHECKS FAILED`}\n`)
process.exit(failed === 0 ? 0 : 1)
