/**
 * Null the confidence on food log rows whose source did not estimate anything.
 *
 * WHY THERE IS ANYTHING TO CLEAR. food_logs.confidence is a report from
 * whatever worked the numbers out, so it only means something for a model
 * estimate. lib/nutrition.ts carried that rule as a COMMENT -- "A USDA row has
 * no confidence to report and storing 'high' for one would imply the pipeline
 * said so" -- above a line that wrote input.confidence straight through. On
 * 7 Dec 2026 a client scanned a barcode and the row landed as source 'off'
 * with confidence 'high', because the barcode handler captures the analyser's
 * confidence alongside every lookup and a product label has no model
 * confidence to give. The rule is now enforced in confidenceFor(), so no new
 * row can look like this; this script fixes the ones already written.
 *
 * It was found by tools/verify-food-log-quality.ts failing against the live
 * table, a day after that suite was committed green. The rows that broke it
 * did not exist when it was written.
 *
 * WHAT IT DOES NOT TOUCH. Only the confidence column, and only where the
 * source's trust is 'database' or 'inherited'. No calorie, macro, name or
 * source is altered: those are the client's own entry. Dry run by default.
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/ops/clear-lookup-confidence.mjs
 *   ... --confirm
 */
import { parseArgs, requireConfirm, supa, logAction } from './_lib.mjs'
import { trustOf } from '../../lib/food-log-quality.ts'

const args = parseArgs()
const db = supa()

const { data: rows, error } = await db
  .from('food_logs')
  .select('id, food_name, source, confidence, date')
  .not('source', 'is', null)
  .not('confidence', 'is', null)
if (error) {
  console.error('could not read food_logs:', error.message)
  process.exit(1)
}

// The invariant, stated the same way the verifier states it.
const offenders = rows.filter((r) => {
  const t = trustOf(r.source)
  return t !== 'estimated' && t !== 'partial'
})

console.log(`${rows.length} rows carry a confidence; ${offenders.length} of them should not.\n`)
if (offenders.length === 0) {
  console.log('Nothing to do.')
  process.exit(0)
}
for (const r of offenders) {
  console.log(
    `  ${r.date}  source=${String(r.source).padEnd(8)} trust=${String(trustOf(r.source)).padEnd(10)} ` +
      `confidence=${String(r.confidence).padEnd(7)}  ${r.food_name}`
  )
}

requireConfirm(args, `set confidence = null on ${offenders.length} food_logs row(s), changing no other column`)

let done = 0
for (const r of offenders) {
  const { error: upErr } = await db.from('food_logs').update({ confidence: null }).eq('id', r.id)
  if (upErr) {
    console.error(`  ✖ ${r.id}: ${upErr.message}`)
    continue
  }
  done++
}

console.log(`\nCleared confidence on ${done} of ${offenders.length} rows.`)

await logAction({
  action: 'food_log.clear_lookup_confidence',
  target: `${done} rows`,
  summary: `Nulled food_logs.confidence on ${done} row(s) whose source is a lookup, not an estimate`,
  detail: {
    reason:
      'confidence is a model self-report; a USDA or barcode lookup has none. lib/nutrition.ts asserted this in a comment but did not enforce it until confidenceFor() was added on 7 Dec 2026.',
    rows: offenders.map((r) => ({ id: r.id, source: r.source, was: r.confidence, food_name: r.food_name })),
  },
})
