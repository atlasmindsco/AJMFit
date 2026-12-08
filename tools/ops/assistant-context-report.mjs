/**
 * What Kid Striker would be told about each live client, and how big it is.
 *
 * Brief section 17 asks the assistant to use authoritative application data.
 * This is the tool that shows what that data actually amounts to per client,
 * because "wire up eleven categories" means nothing until you can see that
 * three of them are empty for most of the roster.
 *
 * READ ONLY. It sends nothing to OpenAI and writes nothing. Run it after any
 * change to lib/assistant-context.ts: the rendered block is what leaves the
 * app for a third party, so it is worth looking at with your own eyes rather
 * than trusting a unit test.
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/ops/assistant-context-report.mjs
 *   ... --full          print every client's whole block, not just the summary
 */
import { supa } from './_lib.mjs'
import {
  buildClientFacts,
  findIdentifiers,
  gatherClientFacts,
  renderClientFacts,
} from '../../lib/assistant-context.ts'

const full = process.argv.includes('--full')
const db = supa()
const today = new Date().toISOString().slice(0, 10)

const { data: users, error } = await db
  .from('users')
  .select('id, name, status')
  .eq('status', 'active')
  .order('name')
if (error) {
  console.error('could not list clients:', error.message)
  process.exit(1)
}

const W = (s, n) => String(s).padEnd(n)
console.log(`${users.length} active clients, as at ${today}\n`)
console.log(W('CLIENT', 22), W('CHARS', 7), W('MISSING OF 9', 14), 'WHAT IS NOT RECORDED')
console.log('-'.repeat(110))

const tally = {}
let totalChars = 0
let leaked = 0

for (const u of users) {
  const raw = await gatherClientFacts(db, u.id, today)
  const facts = buildClientFacts(raw)
  const rendered = renderClientFacts(facts)
  const leaks = findIdentifiers(rendered)
  if (leaks.length) leaked++
  totalChars += rendered.length
  for (const m of facts.missing) tally[m] = (tally[m] || 0) + 1

  // First name only in this report, and it never goes near a model.
  const label = String(u.name || '').split(/[\s@]/)[0].slice(0, 20)
  console.log(
    W(label, 22),
    W(rendered.length, 7),
    W(`${facts.missing.length}`, 14),
    facts.missing.join(', ') || 'nothing',
    leaks.length ? `  *** IDENTIFIERS: ${leaks.join(',')} ***` : ''
  )
  if (full) {
    console.log('\n' + rendered.split('\n').map((l) => '    ' + l).join('\n') + '\n')
  }
}

console.log('\nWHAT IS MISSING, ACROSS THE ROSTER')
for (const [k, n] of Object.entries(tally).sort((a, b) => b[1] - a[1])) {
  console.log('  ', W(k, 24), `${n} of ${users.length} clients`)
}

console.log('\nSIZE')
console.log('  ', `average ${Math.round(totalChars / Math.max(1, users.length))} chars of client data per prompt`)
console.log('  ', `roughly ${Math.round(totalChars / Math.max(1, users.length) / 4)} tokens, before the evidence block`)

console.log('\nPRIVACY')
console.log('  ', leaked === 0
  ? 'no client block contains an email, uuid or phone-shaped number'
  : `*** ${leaked} CLIENT BLOCKS CONTAIN AN IDENTIFIER -- the route will withhold them ***`)

process.exit(leaked === 0 ? 0 : 1)
