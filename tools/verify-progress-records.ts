/**
 * Records say what they measure, and the progress screen counts rather than
 * estimates.
 *
 * Two things went wrong before phase 5 and both are pinned here.
 *
 * ONE. A record was one number, a heavier top set, whatever the movement was.
 * The logger learned that a held exercise has no weight record, stopped
 * SHOWING the banner -- and went on writing the row, because the write sat
 * outside the guard. A 130 lb Plank record was written on 22 December, after
 * the "fix". Suppressing a symptom is not fixing a cause.
 *
 * TWO. The progress screen fetched 122 personal records and three hundred
 * workouts on every load and drew neither. It showed bodyweight and nothing
 * else, and counted the workouts with `.length` -- including the sessions a
 * client opened and walked away from.
 */
import { readFileSync } from 'fs'
import { judgeHold, implausibleHold, formatRecord, estimate1RM } from '../lib/records.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}
/* Comments stripped before any scan for a banned word: the doc comment on the
   progress page explains WHY there is no lean-mass figure, and a scan that
   reads its own explanation as the offence fails on the thing that proves it
   is right. Blanked rather than removed, so line numbers survive. */
const stripComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, (c) => c.replace(/[^\n]/g, ' '))
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const page = read('app/studio/progress/page.tsx')
const workout = read('lib/workout.ts')
const logger = read('app/studio/programs/page.tsx')

console.log('\nA held record reads as a duration, never as a weight')
/* The three Plank rows in production, exactly as stored. */
const plankA = { exercise_name: 'Plank', weight: 130, reps: 20 }
const plankB = { exercise_name: 'Plank', weight: 45, reps: 60 }
const plankC = { exercise_name: 'Plank', weight: 1, reps: 60 }
for (const [row, want] of [[plankA, '20 sec'], [plankB, '1 min'], [plankC, '1 min']] as const) {
  const out = formatRecord(row, 'hold')
  ok(out.headline === want, `${row.weight} x ${row.reps} reads as "${want}"`, out.headline)
  ok(!out.headline.includes('lb'), 'and never mentions pounds')
  ok(out.detail === null, 'and carries no second line to put them in')
}

console.log('\nA bodyweight record leads with reps and does not interpret the weight')
const pushup = formatRecord({ exercise_name: 'Decline Push-Up', weight: 170, reps: 40 }, 'bodyweight')
ok(pushup.headline === '40 reps', 'forty push-ups read as "40 reps"', pushup.headline)
ok(pushup.detail === '170 lb logged', 'and the 170 is shown as logged, not as load', String(pushup.detail))
/* Saying "bodyweight" would be a claim: nobody can tell from the row whether
   170 was the client or a dip belt. */
ok(!/bodyweight/i.test(pushup.detail ?? ''), 'and is not called bodyweight')
ok(formatRecord({ exercise_name: 'Pull-Up', weight: 0, reps: 1 }, 'bodyweight').headline === '1 rep',
  'one rep is singular')
ok(formatRecord({ exercise_name: 'Pull-Up', weight: 0, reps: 12 }, 'bodyweight').detail === null,
  'and no weight means no second line')

console.log('\nA loaded record keeps weight, reps and an estimate')
const squat = formatRecord({ exercise_name: 'Barbell Squat', weight: 225, reps: 8 }, 'load')
ok(squat.headline === '225 lb × 8', 'a squat reads as weight by reps', squat.headline)
ok(squat.detail === `${estimate1RM(225, 8)} lb estimated max`, 'with the estimate beside it', String(squat.detail))
ok(/estimated/.test(squat.detail ?? ''), 'and the estimate says it is one')
/* Epley drifts badly past about 12 reps, so there is deliberately no estimate
   on a 30-rep set rather than a wrong one. */
ok(formatRecord({ exercise_name: 'Calf Raise', weight: 60, reps: 30 }, 'load').detail === null,
  'a 30-rep set gets no estimated max rather than a bad one')

console.log('\nA hold record has to be a real improvement')
ok(judgeHold(60, 45) !== null, 'sixty seconds beats forty-five')
ok(judgeHold(45, 60) === null, 'and forty-five does not beat sixty')
ok(judgeHold(60, 60) === null, 'equalling it is not a record')
ok(judgeHold(60, null) === null, 'and a first-ever hold is a baseline, not a record')
ok(judgeHold(60, 0) === null, 'nor is one measured against nothing')
ok(judgeHold(1, null) === null, 'a one-second mis-tap is not a record')
ok(judgeHold(4000, 60) === null, 'and neither is a timer left running')
ok(judgeHold(Number.NaN, 60) === null, 'a non-number is not a record')
const hit = judgeHold(90, 60)
ok(hit?.kind === 'hold', 'a hold record knows what kind it is', String(hit?.kind))
ok(hit?.text.includes('1 min 30 sec') === true, 'and says the duration in words', hit?.text)
ok(/lb/.test(hit?.text ?? '') === false, 'and never says pounds')
ok(implausibleHold(1) !== null && implausibleHold(4000) !== null && implausibleHold(60) === null,
  'the plausible window is three seconds to thirty minutes')

console.log('\nThe write path judges a hold on seconds, not on weight')
ok(/const measure = input\.measure \?\? measureOf\(input\.exerciseName\)/.test(workout),
  'upsertPR works out what it is measuring')
ok(/\.select\('id, weight, reps'\)/.test(workout), 'and reads the stored seconds to compare against')
ok(/if \(measure === 'hold'\)/.test(workout), 'and takes a separate path for a hold')
ok(/if \(existing && Number\(existing\.reps\) >= seconds\) return/.test(workout),
  'which compares seconds')
ok(/implausibleHold\(seconds\)/.test(workout), 'and refuses an implausible one')
/* The weight column is left exactly as found on an update. It is noise, but it
   is recorded noise, and overwriting it would rewrite history for nothing. */
const holdBranch = workout.slice(workout.indexOf("if (measure === 'hold')"), workout.indexOf("if (existing && Number(existing.weight)"))
ok(!/weight: input\.weight/.test(holdBranch), 'a hold update never writes a weight')
ok(/weight: 0/.test(holdBranch), 'and a brand-new hold record stores none')

console.log('\nThe logger no longer writes a weight record for a hold')
ok(/const hit = hold\s*\n\s*\? judgeHold\(r, best \? best\.reps : null\)/.test(logger),
  'a hold is judged with judgeHold')
ok(/const beatsStored = hold\s*\n\s*\? !best \|\| r > best\.reps/.test(logger),
  'and the stored best moves on seconds')
ok(/measure: hold \? 'hold' : measureOf\(displayName\)/.test(logger),
  'and the write is told which it is')
/* The bug: the guard stopped the banner and the write ran anyway. */
ok(!/const hit = hold \? null : judgeSet/.test(logger),
  'the old suppress-the-banner-and-write-anyway line is gone')
ok(/if \(!row\.warmup && r && \(hold \|\| \(w && needsWeight\)\)\) \{/.test(logger),
  'and a plank with no weight typed still reaches the record path')
/* The warm-up guard is part of that same condition and is checked here
   rather than separately, because the two cannot be allowed to drift: a
   future edit that drops "!row.warmup" has to fail SOMETHING, and this is
   the line that already pins the condition's exact shape. */
ok(/if \(!row\.warmup &&/.test(logger),
  'and a warm-up never reaches it at all')

console.log('\nThe celebration says what was achieved')
ok(!/\{weight\} lbs<\/p>/.test(logger), 'it no longer prints a number of pounds whatever the record was')
ok(/achievement: formatRecord\(/.test(logger), 'the phrase comes from formatRecord')
ok(/achievement: string/.test(logger), 'and the component takes a phrase')

console.log('\nThe progress screen draws the data it was already fetching')
/* Read the list itself, not the whole file. Searching the page for 'History'
   passes while the section is gone from the switcher, because the block below
   still says `section === 'History'` -- a dropped section would have left dead
   markup nobody could reach and nothing would have said so. */
const sectionsLine = page.match(/const SECTIONS = \[([^\]]*)\] as const/)?.[1] ?? ''
const sections = Array.from(sectionsLine.matchAll(/'([^']+)'/g)).map((m) => m[1])
ok(sections.length === 5, 'there are five sections', sections.join(', '))
for (const s of ['Overview', 'Strength', 'History', 'Body', 'Photos']) {
  ok(sections.includes(s), `one of them is ${s}`, sections.join(', '))
}
/* And every section in the switcher has something to draw. */
for (const s of sections) {
  ok(new RegExp(`section === '${s}'`).test(page), `and ${s} renders something`)
}
ok(/formatRecord\(p, measure\)/.test(page), 'records are formatted by their measure')
ok(/measureOf\(p\.exercise_name\)/.test(page), 'which is looked up per record')
ok(/text-brand-gold/.test(page), 'and records are gold')
const goldCount = (page.match(/text-brand-gold/g) ?? []).length
ok(goldCount === 1, 'gold appears once, on the record figure and nothing else', `${goldCount}`)

console.log('\nFilters, and a workout that counts')
ok(/days: 30/.test(page) && /days: 90/.test(page) && /days: null/.test(page),
  'thirty days, ninety days and all time')
ok(/w\.ended_at != null && w\.set_count > 0/.test(page),
  'an abandoned session is not history')
ok(/workoutCount: real\.length/.test(page),
  'and the milestones count the real ones, not every row fetched')
ok(!/workoutCount: hist\.length/.test(page), 'the raw count is gone')

console.log('\nNothing on the screen is invented')
/* body_metrics has six rows, all bodyweight, and not one tape measurement.
   There is nothing to compute a composition figure from. */
const pageCode = stripComments(page)
for (const banned of ['body fat', 'bodyfat', 'lean mass', 'muscle mass', 'projected', 'on track to']) {
  ok(!new RegExp(banned, 'i').test(pageCode), `nothing on screen says ${banned}`)
}
/* And the scan has to be able to see: a word that IS on the screen must trip it. */
ok(/Records/i.test(pageCode), 'the banned-word scan is looking at the real markup')
ok(/No tape-measure readings recorded yet/.test(page),
  'an empty measurement history says so in words rather than drawing an empty chart')
ok(/One weigh-in so far/.test(page),
  'and a single weigh-in is called a single weigh-in, not a trend')
ok(/pts\.length < 2\) return null/.test(page), 'the line needs two points to exist')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
