/**
 * What a home client is assumed to own, and the default that could break 34
 * programs overnight.
 *
 * The library records one equipment value per exercise. It says `dumbbell`
 * for Dumbbell Bench Press and `body only` for Pullups, so a bench and a bar
 * are invisible to every check in the app. Measured against the live library:
 * 34 of 34 home programs need a bench or an elevated surface, 31 of 34 need a
 * pull-up bar, and a client with only dumbbells loses a quarter of every home
 * program.
 *
 * The most dangerous line here is the default. If a missing answer is read as
 * "owns nothing" rather than "owns everything", every existing client wakes
 * up to a substituted program they never asked for. That is what the first
 * section checks.
 */
import { readFileSync } from 'node:fs'
import { EQUIPMENT_FILTERS } from '@/lib/builder-rules'
import {
  needs,
  swapFor,
  NEEDS,
  INSTEAD,
  REQUIRED_AT_HOME,
  ASKED_AT_HOME,
  KIT_LABELS,
  needsGym,
  GYM_ONLY_EQUIPMENT,
  type Kit,
} from '@/lib/equipment'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

console.log('AN UNANSWERED QUESTION MEANS THEY HAVE IT\n')
/* Every client on the platform right now has never been asked. None of their
   programs may change. */
for (const [label, has] of [
  ['never asked', {}],
  ['asked, said nothing', { bench: undefined }],
  ['a null from the database', { bench: null as unknown as boolean }],
] as Array<[string, Partial<Record<Kit, boolean>>]>) {
  let changed = 0
  for (const name of Object.keys(NEEDS)) if (swapFor(name, has)) changed++
  ok(changed === 0, `${label}: nothing is substituted`, `${changed} would change`)
}
ok(swapFor('Dumbbell Bench Press', { bench: true }) === null, 'and saying yes changes nothing either')

console.log('\nONLY AN EXPLICIT NO SUBSTITUTES ANYTHING\n')
const noBench = swapFor('Dumbbell Bench Press', { bench: false })
console.log(`        no bench -> ${noBench?.name}  (${noBench?.because})`)
ok(noBench != null, 'a client who said no gets a substitute')
ok(noBench?.name === 'Dumbbell Floor Press', 'and it is the floor press', noBench?.name)
ok(/bench/.test(noBench?.because ?? ''), 'and they are told why', noBench?.because)

console.log('\nEVERY BENCH EXERCISE HAS A SUBSTITUTE\n')
// A client who says no bench must still get a complete program. A slot with
// nothing in it is worse than the exercise they could not do.
const benchOnes = Object.keys(NEEDS).filter((n) => NEEDS[n] === 'bench')
ok(benchOnes.length === 6, 'there are six of them', String(benchOnes.length))
for (const name of benchOnes) {
  const swap = swapFor(name, { bench: false })
  ok(swap != null, `${name.slice(0, 44)} -> ${swap?.name ?? 'NOTHING'}`)
}

console.log('\nTHE PULL-UP BAR IS REQUIRED, NOT SUBSTITUTED\n')
/* Anthony's decision. Chin-Up and Pullups have no honest replacement: the
   only four exercises tagged `lats` a dumbbells-only client can do are all
   stretches, and the library holds no band exercises for the back at all. So
   home programs state the bar up front instead of quietly handing someone a
   row and calling it a vertical pull. */
ok(REQUIRED_AT_HOME.indexOf('pullup_bar') !== -1, 'it is stated as a requirement')
ok(ASKED_AT_HOME.indexOf('pullup_bar') === -1, 'and therefore not asked about')
for (const name of ['Chin-Up', 'Pullups', 'Inverted Row']) {
  ok(needs(name) === 'pullup_bar', `${name} needs the bar`, String(needs(name)))
  ok(
    swapFor(name, { pullup_bar: false }) === null,
    `and is never quietly swapped for something else`,
    String(swapFor(name, { pullup_bar: false })?.name)
  )
}
ok(ASKED_AT_HOME.indexOf('bench') !== -1, 'the bench is the one that gets asked')

console.log('\nINVERTED ROW IS IN THE TABLE, AND NO NAME PATTERN FINDS IT\n')
/* The reason this file is a table rather than a regex. Inverted Row is tagged
   `body only`, needs a bar or a table edge, and the name-matching I used to
   measure the problem did not flag it — so the 34-of-34 and 31-of-34 figures
   are floors, not exact counts. */
ok(needs('Inverted Row') === 'pullup_bar', 'listed explicitly', String(needs('Inverted Row')))
ok(!/pull.?up|chin.?up|bench|incline|decline/i.test('Inverted Row'), 'and its name says nothing about either')

console.log('\nEVERY SUBSTITUTE IS A REAL LIBRARY EXERCISE\n')
// Checked against public/exercises/exercises.json. A typo here puts an
// exercise in a client's program that the app cannot draw, cue or progress.
const LIBRARY_CHECKED = [
  'Dumbbell Floor Press',
  'Dumbbell Shoulder Press',
  'One-Arm Dumbbell Row',
  'Pushups',
  'Lying Dumbbell Tricep Extension',
  'Dumbbell Lying Rear Lateral Raise',
]
for (const name of Object.keys(INSTEAD)) {
  ok(LIBRARY_CHECKED.indexOf(INSTEAD[name]) !== -1, `${INSTEAD[name]} exists`, INSTEAD[name])
}

console.log('\nA SUBSTITUTE NEVER NEEDS THE THING IT REPLACED\n')
// The obvious own goal: swapping a bench exercise for another bench exercise.
for (const name of Object.keys(INSTEAD)) {
  ok(needs(INSTEAD[name]) === null, `${INSTEAD[name]} needs nothing extra`, String(needs(INSTEAD[name])))
}

console.log('\nAND NOTHING ELSE IN THE LIBRARY IS TOUCHED\n')
for (const name of ['Barbell Squat', 'Dumbbell Lunges', 'Plank', 'Side Lateral Raise', '']) {
  ok(needs(name) === null, `${name || '(empty name)'} needs nothing`, String(needs(name)))
  ok(swapFor(name, { bench: false, pullup_bar: false }) === null, `and is never swapped`)
}

console.log('\nEVERY KIT HAS WORDS A CLIENT CAN READ\n')
for (const kit of ['bench', 'pullup_bar'] as Kit[]) {
  ok(Boolean(KIT_LABELS[kit]), kit, KIT_LABELS[kit])
}


console.log('\nTHE OTHER DIRECTION: A GYM LIFT IN A HOME PROGRAM\n')
/* needsGym reads the library's equipment FIELD. lib/program-match.ts decided
   this by testing the exercise NAME against ten substrings until this commit,
   which is the fourth place in the codebase where code guessed at a field
   instead of reading it. */
const LIB = JSON.parse(readFileSync('public/exercises/exercises.json', 'utf8')) as Array<{
  name: string
  equipment: string
}>
const byName = new Map(LIB.map((e) => [e.name, { equipment: e.equipment }]))
const look = (n: string) => byName.get(n) ?? null

for (const [name, want] of [
  ['Barbell Squat', true],
  ['Barbell Bench Press - Medium Grip', true],
  ['Cable Crossover', true],
  ['Barbell Curl', true],
  ['Dumbbell Bench Press', false],
  ['Pushups', false],
  ['Side Lateral Raise', false],
  ['Rope Jumping', false],
] as Array<[string, boolean]>) {
  const got = needsGym(name, look)
  ok(got === want, `${name} ${want ? 'needs a gym' : 'does not'}`, `${got} (${look(name)?.equipment})`)
}

console.log('\nWHAT THE NAME HEURISTIC GOT WRONG\n')
/* The one case that proves the field read is not cosmetic. Tagged
   `medicine ball`, no gym word anywhere in the name, and it sits in two of
   the 34 home programs. A substring list cannot reach it. */
const mb = 'Chest Push (multiple response)'
ok(look(mb) !== null, `${mb} is in the library`, String(look(mb)?.equipment))
ok(
  !needsGym(mb, look),
  'and a medicine ball is NOT gym-only',
  'about $20, and flagging it would warn on two correct home programs'
)
const OLD_HEURISTIC = ['barbell', 'smith machine', 'cable', 'lat pulldown', 'leg press', 'hack squat', 'pec deck', 'leg extension', 'leg curl', 'machine']
ok(
  !OLD_HEURISTIC.some((g) => mb.toLowerCase().includes(g)),
  'the old substring list could never have seen it either way',
  'which is the point: a name is not a field'
)
/* And the reverse: a dumbbell press on a bench. No substring list separates
   this from a barbell one without a table of names, which is what the top
   half of this file is. */
ok(
  !needsGym('Dumbbell Bench Press', look) && needs('Dumbbell Bench Press') === 'bench',
  'a dumbbell bench press needs a BENCH, not a gym',
  'two different problems, and the field tells them apart'
)

console.log('\nUNKNOWN NAMES SAY NOTHING\n')
/* An unresolvable name is already its own finding in lib/program-health.ts.
   Saying it twice in different words helps nobody. */
for (const n of ['Not A Real Exercise', '']) {
  ok(!needsGym(n, look), `${n || '(empty name)'} is not called a gym lift`)
}

console.log('\nTHE GYM-ONLY LIST IS THE ONE THE PROGRAMS NEED\n')
/* Measured, not chosen. These four are exactly the values the 34 gym programs
   use that the 34 home programs do not. */
ok(GYM_ONLY_EQUIPMENT.length === 4, 'four values', GYM_ONLY_EQUIPMENT.join(', '))
for (const v of ['barbell', 'e-z curl bar', 'machine', 'cable']) {
  ok(GYM_ONLY_EQUIPMENT.includes(v), `${v} needs a gym`)
}
for (const v of ['body only', 'dumbbell', 'bands', 'kettlebells', 'medicine ball', 'exercise ball', 'foam roll', 'other']) {
  ok(!GYM_ONLY_EQUIPMENT.includes(v), `${v} does not`, 'a thing a person can keep in a room')
}
/* Every value in the list is one the library actually uses. A typo here would
   be a check that silently never fires. */
const used = new Set(LIB.map((e) => e.equipment))
for (const v of GYM_ONLY_EQUIPMENT) {
  ok(used.has(v), `"${v}" is spelled the way the library spells it`)
}

console.log('\nAND IT AGREES WITH THE FILTERS CLIENTS ALREADY USE\n')
/* lib/builder-rules.ts EQUIPMENT_FILTERS is the existing precedent for
   grouping barbell with e-z curl bar and machine with cable. If the two ever
   disagree, the picker offers a filter the health check contradicts. */
const filterValues = new Set(
  EQUIPMENT_FILTERS.filter((f) => f.key === 'barbell' || f.key === 'machine').flatMap(
    (f) => f.equipment ?? []
  )
)
ok(
  GYM_ONLY_EQUIPMENT.every((v) => filterValues.has(v)) &&
    filterValues.size === GYM_ONLY_EQUIPMENT.length,
  'the barbell and machine filters cover exactly these four',
  Array.from(filterValues).sort().join(', ')
)

console.log(failed === 0 ? '\nAll equipment checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
