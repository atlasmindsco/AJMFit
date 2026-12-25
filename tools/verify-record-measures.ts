/**
 * The generated measure lists still match the library they came from.
 *
 * lib/record-measures.ts exists because public/exercises/exercises.json is
 * 1.18 MB and the progress screen has no other reason to download it. Two
 * facts are lifted out of it -- which movements are held, and which are done
 * with your own body -- and a copy of a fact is a fact that can go stale. So
 * both lists are re-derived here from the library on every run.
 */
import { readFileSync } from 'fs'
import {
  HELD_MOVEMENTS,
  OWN_BODYWEIGHT_MOVEMENTS,
  measureOf,
} from '../lib/record-measures.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}

type LibEntry = { name: string; force?: string | null; equipment?: string | null }
const lib = JSON.parse(readFileSync('public/exercises/exercises.json', 'utf8')) as LibEntry[]

console.log('\nThe library is there to check against')
ok(lib.length > 800, 'the exercise library loaded', `${lib.length} entries`)
ok(lib.every((e) => typeof e.name === 'string'), 'every entry has a name')

const heldFromLib = lib.filter((e) => e.force === 'static').map((e) => e.name).sort()
const ownFromLib = lib
  .filter((e) => e.equipment === 'body only' && e.force !== 'static')
  .map((e) => e.name)
  .sort()

console.log('\nThe generated lists match it exactly')
ok(heldFromLib.length > 0, 'the library has held movements in it', `${heldFromLib.length}`)
ok(ownFromLib.length > 0, 'and movements done with your own body', `${ownFromLib.length}`)
const held = [...HELD_MOVEMENTS].sort()
const own = [...OWN_BODYWEIGHT_MOVEMENTS].sort()
ok(held.length === heldFromLib.length, 'the held list is the same length', `${held.length} vs ${heldFromLib.length}`)
ok(own.length === ownFromLib.length, 'and so is the bodyweight list', `${own.length} vs ${ownFromLib.length}`)
const missingHeld = heldFromLib.filter((n) => !held.includes(n))
const extraHeld = held.filter((n) => !heldFromLib.includes(n))
ok(missingHeld.length === 0, 'no held movement is missing from it', missingHeld.slice(0, 5).join(', '))
ok(extraHeld.length === 0, 'and none was invented', extraHeld.slice(0, 5).join(', '))
const missingOwn = ownFromLib.filter((n) => !own.includes(n))
const extraOwn = own.filter((n) => !ownFromLib.includes(n))
ok(missingOwn.length === 0, 'no bodyweight movement is missing', missingOwn.slice(0, 5).join(', '))
ok(extraOwn.length === 0, 'and none was invented', extraOwn.slice(0, 5).join(', '))

console.log('\nThe two lists do not overlap')
/* A held movement done with your own body -- 63 of them, the Plank included --
   is a HOLD. Seconds beat reps, so it must not fall through to the bodyweight
   branch and be read as a rep count. */
/* THE ORDER OF THE TWO LINES INSIDE measureOf DOES NOT PROTECT THIS -- the
   lists being disjoint does. Flipping them changes nothing while
   OWN_BODYWEIGHT_MOVEMENTS excludes held movements, which is why a mutation
   that flips them is correctly not caught: there is no defect to catch. The
   real risk is the generator dropping that filter, and this is the check for
   it. */
const both = held.filter((n) => own.includes(n))
ok(both.length === 0, 'nothing is listed as held AND as bodyweight', both.slice(0, 5).join(', '))
const heldBodyweight = lib.filter((e) => e.force === 'static' && e.equipment === 'body only')
ok(heldBodyweight.length > 0, 'there are movements that are both, so the order matters', `${heldBodyweight.length}`)
ok(
  heldBodyweight.every((e) => measureOf(e.name) === 'hold'),
  'and every one of them reads as a hold, not as reps',
)

console.log('\nmeasureOf answers for the movements that hold real records')
/* Named here because these are the exercise_prs rows in production. */
ok(measureOf('Plank') === 'hold', 'a Plank is held')
ok(measureOf('plank') === 'hold', 'and the match ignores case')
ok(measureOf('  Plank  ') === 'hold', 'and surrounding space')
ok(measureOf('Barbell Squat') === 'load', 'a Barbell Squat is loaded')
ok(measureOf('Leg Press') === 'load', 'and so is a Leg Press')
ok(measureOf('Decline Push-Up') === 'bodyweight', 'a push-up is your own body')
ok(measureOf('Inverted Row') === 'bodyweight', 'and so is an inverted row')
/* Four of the exercises holding records are not in the library at all, having
   come from an older seed. Their rows were written as weight x reps. */
ok(measureOf('Something That Does Not Exist') === 'load', 'an unknown movement falls back to loaded')

console.log('\nNo record type the app cannot fill')
const src = readFileSync('lib/record-measures.ts', 'utf8')
ok(!/'distance'/.test(src), 'there is no distance measure, because nothing writes a distance')
ok(/GENERATED/.test(src), 'and the file says it is generated')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
