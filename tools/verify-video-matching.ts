/**
 * A video filename never lands on the wrong exercise.
 *
 * The matcher's job is not to match as many as possible. It is to be right
 * about the ones it claims and to hand back the rest. A client who opens
 * "Barbell Squat" and is shown a leg press learns the wrong movement, and
 * nothing on the screen tells them it is wrong -- the video looks exactly
 * as authoritative as a correct one would.
 *
 * So the checks that matter most here are the REFUSALS.
 */
import { readFileSync } from 'node:fs'
import { matchExerciseName, type NameMatch } from '@/lib/match-exercise-name'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) console.log(`  ok   ${label}`)
  else {
    failed++
    console.log(`  FAIL  ${label}${extra ? `  — ${extra}` : ''}`)
  }
}

const library = JSON.parse(readFileSync('public/exercises/exercises.json', 'utf8'))
const names: string[] = (Array.isArray(library) ? library : library.exercises).map(
  (e: { name: string }) => e.name,
)
const libSet = new Set(names)

/* The exercises that appear in somebody's program. Taken from the file the
   page reads rather than typed out, so it cannot drift. */
const preferred = new Set(names)

const m = (f: string): NameMatch => matchExerciseName(f, names, preferred)
const got = (f: string): string | null => {
  const r = m(f)
  return r.kind === 'exact' || r.kind === 'confident' ? r.exercise : null
}

console.log('\nTHE NAME HE ACTUALLY TYPED STILL FINDS THE EXERCISE\n')

for (const [file, want] of [
  ['barbell squat.mp4', 'Barbell Squat'],
  ['Barbell_Squat_demo.MOV', 'Barbell Squat'],
  ['barbell-squat-v2.mp4', 'Barbell Squat'],
  ['Barbell Squat final copy.mov', 'Barbell Squat'],
  ['Romanian Deadlift 2026-11-04.mp4', 'Romanian Deadlift'],
  ['plank.mov', 'Plank'],
  ['side lateral raise.mp4', 'Side Lateral Raise'],
] as const) {
  ok(got(file) === want, `"${file}" finds ${want}`, `got ${got(file)}`)
}

console.log('\nGYM SHORTHAND IS UNDERSTOOD\n')

ok(got('DB bench press.MOV') === 'Dumbbell Bench Press', '"DB" means dumbbell', `got ${got('DB bench press.MOV')}`)
ok(got('RDL.mp4') === 'Romanian Deadlift', '"RDL" means Romanian deadlift', `got ${got('RDL.mp4')}`)

console.log('\nIT REFUSES RATHER THAN GUESSES — THE CHECKS THAT MATTER\n')

for (const junk of ['IMG_4821.mov', 'untitled.mp4', 'video 3.mp4', '20261104.mp4', '.mp4']) {
  ok(m(junk).kind === 'none', `"${junk}" is refused, not attached to something`, `got ${m(junk).kind}`)
}

for (const vague of ['press.mp4', 'curl.mp4', 'row.mp4', 'raise.mp4']) {
  const r = m(vague)
  ok(
    r.kind === 'unsure' || r.kind === 'none',
    `"${vague}" is handed back rather than guessed`,
    `claimed ${r.kind === 'exact' || r.kind === 'confident' ? r.exercise : r.kind}`,
  )
}

console.log('\nIT NEVER SWAPS THE IMPLEMENT\n')

/* The failure that would actually hurt: a dumbbell video on a barbell
   exercise, or the reverse. Both names exist in the library and share two
   of three words, which is exactly the case a loose matcher gets wrong. */
const dumbbell = got('dumbbell bench press.mp4')
const barbell = got('barbell bench press.mp4')
ok(dumbbell === null || /dumbbell/i.test(dumbbell), 'a dumbbell video never lands on a barbell exercise', `got ${dumbbell}`)
ok(barbell === null || /barbell/i.test(barbell), 'a barbell video never lands on a dumbbell exercise', `got ${barbell}`)

const seated = got('seated cable row.mp4')
ok(seated === null || /row/i.test(seated), 'a row stays a row', `got ${seated}`)

console.log('\nIT NEVER INVENTS AN EXERCISE\n')

let invented = 0
const probes = [
  'barbell squat.mp4', 'DB bench press.MOV', 'RDL.mp4', 'plank.mov',
  'press.mp4', 'curl.mp4', 'IMG_4821.mov', 'something made up entirely.mp4',
]
for (const p of probes) {
  const r = m(p)
  if (r.kind === 'exact' || r.kind === 'confident') {
    if (!libSet.has(r.exercise)) invented++
  }
  if (r.kind === 'unsure') {
    for (const c of r.candidates) if (!libSet.has(c)) invented++
  }
}
ok(invented === 0, 'every name it offers exists in the library', `${invented} invented`)

console.log('\nA CONFIDENT MATCH IS CLEARLY AHEAD OF THE NEXT ONE\n')

/* If two exercises score the same, the filename genuinely does not say
   which. Claiming one of them is a coin toss presented as a fact. */
let coinTosses = 0
for (const f of ['press.mp4', 'curl.mp4', 'extension.mp4', 'raise.mp4', 'fly.mp4']) {
  const r = m(f)
  if (r.kind === 'confident' || r.kind === 'exact') coinTosses++
}
ok(coinTosses === 0, 'a one-word filename is never claimed as a confident match', `${coinTosses} claimed`)

console.log(
  failed === 0
    ? `\nAll video matching checks passed.\n(matched against the real 873-exercise library; no video file was read)\n`
    : `\n${failed} CHECKS FAILED\n`,
)
process.exit(failed === 0 ? 0 : 1)
