/**
 * Has anybody actually used Kid Striker, and what did the gate say?
 *
 * THE QUESTION THIS EXISTS TO ANSWER. Until 8 Dec 2026 it was unanswerable.
 * The assistant panel is not a route, so public.screen_views never logged it,
 * and conversations lived in React state and vanished when the panel closed.
 * A whole phase of work was built on top of an assistant with no way to tell
 * whether a single client had ever opened it. public.assistant_exchanges now
 * records one row per question; this reads it.
 *
 * READ ONLY. Writes nothing, sends nothing to OpenAI.
 *
 *   node tools/ops/assistant-usage-report.mjs
 *   ... --flagged     only the exchanges the safety gate did not pass
 *   ... --days=30     window, default 30
 */
import { parseArgs, supa } from './_lib.mjs'

const args = parseArgs()
const days = Number(args.days ?? 30)
const db = supa()

const since = new Date(Date.now() - days * 86400000).toISOString()

const { data: rows, error } = await db
  .from('assistant_exchanges')
  .select('*')
  .gte('created_at', since)
  .order('created_at', { ascending: false })
if (error) {
  console.error('could not read assistant_exchanges:', error.message)
  process.exit(1)
}

const W = (s, n) => String(s).padEnd(n)

console.log(`Kid Striker, last ${days} days\n`)

if (rows.length === 0) {
  console.log('  No exchanges recorded.')
  console.log('')
  console.log('  That is a real answer, not a missing one: either nobody has asked Kid Striker')
  console.log('  anything in this window, or the recording went live more recently than it.')
  console.log('  Recording started 8 Dec 2026, so treat anything before that as unmeasured')
  console.log('  rather than as zero.')
  process.exit(0)
}

const byUser = new Map()
for (const r of rows) byUser.set(r.user_id, (byUser.get(r.user_id) ?? 0) + 1)

const verdicts = { ok: 0, flag: 0, block: 0 }
const codeTally = {}
const missingTally = {}
let noFacts = 0

for (const r of rows) {
  verdicts[r.verdict] = (verdicts[r.verdict] ?? 0) + 1
  for (const c of r.validation_codes ?? []) codeTally[c] = (codeTally[c] ?? 0) + 1
  for (const m of r.missing_categories ?? []) missingTally[m] = (missingTally[m] ?? 0) + 1
  if (!r.facts_supplied) noFacts++
}

console.log('USE')
console.log('  ', W('questions asked', 26), rows.length)
console.log('  ', W('people who asked one', 26), byUser.size)
console.log('  ', W('coach vs client', 26),
  `${rows.filter((r) => r.asked_by_role === 'coach').length} coach, ${rows.filter((r) => r.asked_by_role === 'client').length} client`)

console.log('\nTHE SAFETY GATE')
console.log('  ', W('passed', 26), verdicts.ok ?? 0)
console.log('  ', W('flagged, still sent', 26), verdicts.flag ?? 0)
console.log('  ', W('blocked and replaced', 26), verdicts.block ?? 0)
if (Object.keys(codeTally).length) {
  console.log('   why:')
  for (const [c, n] of Object.entries(codeTally).sort((a, b) => b[1] - a[1])) {
    console.log('     ', W(c, 24), n)
  }
}

console.log('\nHOW OFTEN IT HAD NOTHING TO WORK WITH')
console.log('  ', W('no client data at all', 26), `${noFacts} of ${rows.length}`)
if (Object.keys(missingTally).length) {
  console.log('   most commonly absent:')
  for (const [m, n] of Object.entries(missingTally).sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    console.log('     ', W(m, 24), `${n} exchanges`)
  }
}

const flagged = rows.filter((r) => r.verdict !== 'ok')
if (args.flagged || flagged.length) {
  console.log(`\nEXCHANGES THE GATE DID NOT PASS (${flagged.length})`)
  for (const r of flagged.slice(0, args.flagged ? 100 : 10)) {
    console.log(`\n  ${r.created_at.slice(0, 16).replace('T', ' ')}  ${r.verdict.toUpperCase()}  [${(r.validation_codes ?? []).join(', ')}]`)
    console.log(`    asked : ${String(r.question).slice(0, 160)}`)
    console.log(`    shown : ${String(r.answer).slice(0, 160)}`)
    if (r.model_answer) console.log(`    model said (withheld): ${String(r.model_answer).slice(0, 160)}`)
    for (const n of r.validation_notes ?? []) console.log(`    why   : ${n}`)
  }
}

if (!args.flagged) {
  console.log('\nMOST RECENT QUESTIONS')
  for (const r of rows.slice(0, 10)) {
    console.log(`  ${r.created_at.slice(0, 16).replace('T', ' ')}  ${W(r.verdict, 6)} ${String(r.question).slice(0, 90)}`)
  }
  console.log('\n  --flagged for the full review list, --days=N to widen the window.')
}
