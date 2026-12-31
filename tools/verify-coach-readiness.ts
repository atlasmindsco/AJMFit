/**
 * An empty coach queue says which kind of empty it is.
 *
 * WHAT THIS STOPS COMING BACK. app/luffy/nutrition/page.tsx told Anthony, with
 * an empty queue: "Clients on track never appear here." Measured 29 Dec 2026,
 * nutrition_adjustments had never held a single row -- the engine needs four
 * weigh-ins per client (MIN_WEIGH_INS in each of two windows) and the whole
 * database holds seven across eighteen clients, thirteen of whom have never
 * weighed in at all. The queue was empty because nothing could reach it, and
 * the screen read that as sixteen people eating well.
 *
 * An empty queue that looks calm is indistinguishable from a healthy one. The
 * same mistake was found in the community analytics, where a table with zero
 * rows made every downstream zero look like a choice. Zero out of zero is
 * never zero per cent.
 *
 * Thresholds are restated as literals; importing a constant to compare it to
 * itself is not a check.
 */
import { readFileSync } from 'node:fs'
import {
  readinessOf,
  missingFor,
  explainEmptyQueue,
  WEIGH_INS_NEEDED,
  SPAN_NEEDED,
  type ClientEvidence,
} from '../lib/coach-nutrition-readiness.ts'
import { MIN_DAYS, MIN_WEIGH_INS } from '../lib/nutrition-adjustment.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) {
    passed++
    console.log(`  ✓ ${label}${extra ? `  (${extra})` : ''}`)
  } else {
    failed++
    console.log(`  ✖ ${label}${extra ? `  [${extra}]` : ''}`)
  }
}

const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

const client = (o: Partial<ClientEvidence> = {}): ClientEvidence => ({
  weighIns: 4,
  weighInSpanDays: 30,
  checkIns: 0,
  substantialLogDays: 0,
  hasTarget: true,
  ...o,
})

console.log('\ncoach queue: an empty one says which kind of empty\n')

// --- 1. The thresholds come from the engine ------------------------------
console.log('  -- the bar is the engine\'s own, not a second opinion --')

ok(MIN_WEIGH_INS === 2, 'the engine needs 2 weigh-ins per window')
ok(MIN_DAYS === 13, 'separated by 13 days')
/*
 * FOUR, NOT TWO. The engine checks MIN_WEIGH_INS against the recent window AND
 * the prior one, so a client needs two of each. A readiness panel quoting two
 * would tell Anthony a client was ready when the engine would still refuse.
 */
ok(WEIGH_INS_NEEDED === 4, 'so a client needs four in total', String(WEIGH_INS_NEEDED))
ok(WEIGH_INS_NEEDED === MIN_WEIGH_INS * 2, 'which equals the engine figure doubled')
ok(SPAN_NEEDED === MIN_DAYS, 'and the span equals the engine\'s own figure')

/*
 * DERIVED, NOT MERELY EQUAL -- and this needs reading the source, which is the
 * only way to tell the difference.
 *
 * FOUND BY MUTATION TESTING. Replacing `MIN_WEIGH_INS * 2` with a plain `4`,
 * and `MIN_DAYS` with a plain `13`, passed every check above: 2 x 2 is 4 and
 * 13 is 13, so nothing behavioural changes TODAY. What is lost is the only
 * thing these constants exist for. The moment somebody tunes the engine, a
 * retyped figure would keep telling Anthony a client needs four weigh-ins
 * while the engine quietly wanted six -- a readiness panel that lies is worse
 * than no readiness panel, because he would act on it.
 *
 * This is the "pin literals, not constants" rule running the other way: here
 * the property IS that the literal is absent.
 */
const readiness = read('lib/coach-nutrition-readiness.ts')
ok(/export const WEIGH_INS_NEEDED = MIN_WEIGH_INS \* 2/.test(readiness),
  'the weigh-in bar is written as the engine constant doubled')
ok(/export const SPAN_NEEDED = MIN_DAYS/.test(readiness),
  'and the span as the engine constant itself')
ok(/import \{ MIN_DAYS, MIN_WEIGH_INS \} from '@\/lib\/nutrition-adjustment'/.test(readiness),
  'both imported from the engine')
/* No hand-written copy of either figure anywhere in the module. */
const bare4 = (readiness.match(/= 4\b/g) ?? []).length
const bare13 = (readiness.match(/\b13\b/g) ?? []).length
ok(bare4 === 0, 'the number four is never assigned by hand', `${bare4} occurrences`)
ok(bare13 === 0, 'nor thirteen', `${bare13} occurrences`)
/* And no .ts-extension sibling import, which passes here and breaks the build. */
const tsExt = readiness.match(/^import .* from '\.[^']*\.ts'/gm) ?? []
ok(tsExt.length === 0, 'and the import survives a real build', tsExt.join(' '))

const engine = read('lib/nutrition-adjustment.ts')
ok(/export const MIN_WEIGH_INS/.test(engine), 'the engine exports it, so drift is impossible')
ok(/export const MIN_DAYS/.test(engine), 'and the day threshold too')
ok(/i\.weighInsInWindow < MIN_WEIGH_INS \|\| i\.priorWeighInsInWindow < MIN_WEIGH_INS/.test(engine),
  'and really does check both windows, which is why four is the number')

// --- 2. One client at a time ---------------------------------------------
console.log('\n  -- per client --')

ok(readinessOf(client()) === 'assessable', 'four weigh-ins over 30 days is assessable')
ok(readinessOf(client({ weighIns: 3 })) === 'needs_more_weigh_ins',
  'three is not', readinessOf(client({ weighIns: 3 })))
ok(readinessOf(client({ weighIns: 0, weighInSpanDays: 0 })) === 'never_weighed_in',
  'none at all is its own case, because it needs a different nudge')
ok(readinessOf(client({ hasTarget: false })) === 'no_target',
  'and a client with no target has nothing to adjust')
/* No target beats everything: adjusting a target that does not exist is not a
   thing the engine can be waiting to do. */
ok(readinessOf(client({ hasTarget: false, weighIns: 0 })) === 'no_target',
  'no target is reported ahead of no weigh-ins')

/* THE SPAN MATTERS SEPARATELY FROM THE COUNT. Four weigh-ins in one week is
   four readings of the same morning. */
ok(readinessOf(client({ weighIns: 4, weighInSpanDays: 12 })) === 'needs_more_weigh_ins',
  'four weigh-ins only 12 days apart is still refused')
ok(readinessOf(client({ weighIns: 4, weighInSpanDays: 13 })) === 'assessable',
  'and 13 days apart clears it')
ok(/only 12 days apart/.test(missingFor(client({ weighIns: 4, weighInSpanDays: 12 })) ?? ''),
  'with the span named rather than the count', 
  missingFor(client({ weighIns: 4, weighInSpanDays: 12 })) ?? '')
ok(/needs 4/.test(missingFor(client({ weighIns: 1 })) ?? ''),
  'while a short count names the count', missingFor(client({ weighIns: 1 })) ?? '')
ok(missingFor(client()) === null, 'an assessable client is missing nothing')

// --- 3. The whole roster --------------------------------------------------
console.log('\n  -- the roster, and what silence means --')

/* THE REAL ROSTER AS MEASURED: 13 never weighed in, 5 with too few, 0 ready. */
const liveShape = [
  ...Array.from({ length: 13 }, () => client({ weighIns: 0, weighInSpanDays: 0 })),
  ...Array.from({ length: 4 }, () => client({ weighIns: 1, weighInSpanDays: 0 })),
  client({ weighIns: 3, weighInSpanDays: 25 }),
]
const live = explainEmptyQueue(liveShape)
ok(live.total === 18, 'eighteen clients', String(live.total))
ok(live.assessable === 0, 'none of them assessable', String(live.assessable))
ok(live.neverWeighedIn === 13, 'thirteen have never weighed in', String(live.neverWeighedIn))
ok(live.needsMoreWeighIns === 5, 'five have some but not enough', String(live.needsMoreWeighIns))

/*
 * THE CHECK THIS FILE EXISTS FOR. With nobody assessable, silence is not
 * evidence of anything, and the copy must not imply it is.
 */
ok(live.silenceIsMeaningful === false,
  'so silence from the queue is NOT meaningful')
/*
 * FORBID THE CLAIM, NOT THE WORDS. This first tested for the absence of "on
 * track" anywhere, and failed on correct copy -- the sentence that does the
 * work is "does NOT mean they are on track", which contains the phrase in
 * order to deny it. A blanket ban on a substring cannot tell an assertion from
 * its negation, so the affirmative forms are named instead.
 */
ok(!/(?:is|are|’re|'re) on track/.test(live.detail.replace(/does NOT mean they are on track/g, '')),
  'and nothing in the wording asserts that anyone is on track',
  live.detail.slice(0, 50))
ok(!/never appear here|doing well|all good/i.test(live.detail),
  'nor implies it another way')
ok(/does NOT mean they are on track/.test(live.detail),
  'it says the opposite outright')
ok(/nothing has been measured/.test(live.detail), 'and names the real reason')
ok(live.headline !== 'Nothing waiting',
  'the headline is not the reassuring one', live.headline)
ok(/cannot run/.test(live.headline), 'it says the review cannot run', live.headline)

/* AND WHEN SOMEBODY IS ASSESSABLE, SILENCE DOES MEAN SOMETHING. The fix must
   not turn into a permanent warning that Anthony learns to ignore. */
const mixed = explainEmptyQueue([client(), client(), client({ weighIns: 0, weighInSpanDays: 0 })])
ok(mixed.silenceIsMeaningful === true, 'two assessable clients make silence meaningful')
ok(mixed.headline === 'Nothing waiting', 'and the headline goes back to the calm one',
  mixed.headline)
ok(/2 of 3/.test(mixed.detail), 'while still saying how many could be judged',
  mixed.detail.slice(0, 44))
ok(/says nothing about them/.test(mixed.detail),
  'and that the rest are not covered by it')

/* One assessable client is enough, and the grammar has to hold. */
const one = explainEmptyQueue([client(), client({ weighIns: 0, weighInSpanDays: 0 })])
ok(one.silenceIsMeaningful === true, 'one assessable client is enough')
ok(/1 of 2 client has/.test(one.detail), 'with singular grammar', one.detail.slice(0, 30))

/* An empty roster is not the same as a blocked one. */
const none = explainEmptyQueue([])
ok(none.total === 0 && none.assessable === 0, 'an empty roster counts as empty')
ok(none.silenceIsMeaningful === false, 'and silence still means nothing')
ok(none.headline === 'No clients yet', 'but it says so differently', none.headline)
ok(!/cannot run/.test(none.headline), 'not blaming a review nobody needs yet')

/* Every count finite, and the parts add up to the whole. */
for (const m of [live, mixed, one, none]) {
  ok(
    Number.isFinite(m.assessable) &&
      m.assessable + m.needsMoreWeighIns + m.neverWeighedIn + m.noTarget === m.total,
    'the four buckets add up to the roster',
    `${m.assessable}+${m.needsMoreWeighIns}+${m.neverWeighedIn}+${m.noTarget} = ${m.total}`
  )
}

// --- 4. It reaches the screen --------------------------------------------
console.log('\n  -- and it reaches the screen --')

const page = read('app/luffy/nutrition/page.tsx')
ok(!/Clients on track never appear here/.test(page),
  'the false reassurance is gone from the page')
ok(/readiness \? readiness\.headline/.test(page), 'the headline comes from the module')
ok(/readiness\s*\?\s*readiness\.detail/.test(page) || /\? readiness\.detail/.test(page),
  'and so does the detail')
ok(/silenceIsMeaningful/.test(page), 'the page reads whether silence means anything')
ok(/Getting clients weighing in is what unblocks this/.test(page),
  'and says what would unblock it')
/*
 * THE GUARD IS THE POINT, not the text. Reading source proves the sentence
 * exists, never that it renders, so the condition itself is pinned.
 */
ok(/!readiness\.silenceIsMeaningful && readiness\.total > 0/.test(page),
  'shown only when nobody is assessable and there are clients')
/* The detail is a sentence, so it must be body size. */
const emptyBlock = page.slice(page.indexOf('rows.length === 0'), page.indexOf(') : ('))
ok(emptyBlock.length > 100, 'the empty-state block is located', `${emptyBlock.length} chars`)
ok(!/text-label font-body mt-1\.5">\s*\{readiness/.test(emptyBlock),
  'the detail is not at label size')
ok(/text-body font-body mt-1\.5/.test(emptyBlock), 'it is at text-body, being a sentence')

const route = read('app/api/admin/nutrition-adjustment/route.ts')
ok(/readiness: explainEmptyQueue\(evidence\)/.test(route),
  'the route computes it server-side')
ok(/from\('body_metrics'\)/.test(route), 'reading the weigh-ins it needs')
ok(/\.not\('weight_lb', 'is', null\)/.test(route),
  'and counting only weigh-ins that carry a weight')
ok(/requireTrainer\(\)/.test(route), 'behind the trainer check, like the rest of the route')
/* The roster must be every client, not only those already in the queue.
 *
 * THIS USED TO PIN THE SELECT STRING VERBATIM. It read
 * `.select('id, daily_cal_target, custom_cal_target')` and failed on 29 Dec
 * when the macro target columns were added for the coach override panel --
 * correct code, broken check. The property is that the roster read is
 * UNFILTERED and still carries the target columns, so that is what it asks
 * now. Pinning the column list froze an implementation detail; the thing that
 * would actually break readiness is a filter.
 */
const rosterRead = route.slice(route.indexOf("const { data: roster, error: rosterErr }"))
ok(rosterRead.length > 0, 'the roster read is findable')
const rosterCall = rosterRead.slice(0, rosterRead.indexOf('rosterIds'))
ok(
  /\.from\('users'\)/.test(rosterCall),
  'the roster comes from the users table'
)
ok(
  /daily_cal_target/.test(rosterCall) && /custom_cal_target/.test(rosterCall),
  'and carries both target columns readiness needs'
)
ok(
  !/\.in\(|\.eq\(|\.limit\(/.test(rosterCall),
  'over the whole roster rather than only clients with proposals'
)

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED (${passed} passed)\n`
)
process.exit(failed === 0 ? 0 : 1)
