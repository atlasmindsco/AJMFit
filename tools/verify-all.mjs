/**
 * Run every verifier in tools/ and fail if any of them fails.
 *
 * WHY THIS DID NOT EXIST UNTIL 8 DECEMBER 2026, which is the point of it.
 * Seventy-seven verifier files had accumulated here, several of them written
 * specifically to stop a regression that had already happened once, and there
 * was no way to run them except by typing a node command per file from memory.
 * package.json had four scripts: dev, build, start, lint. The deploy workflow
 * builds and ships without running one of them. So "we have tests for that"
 * meant a file existed, not that anything would notice if it went red.
 *
 * Brief section 23 asks for "regression tests so future changes do not break
 * existing recommendations". A suite nobody runs is not a regression test, it
 * is a record of what somebody once checked.
 *
 * TWO THINGS THIS CHECKS, and the second one is the one that was earned the
 * hard way.
 *
 * First, the obvious: run each file, pass if it exits 0. Pass and fail are
 * read from the EXIT CODE and never from the output. Grepping output for the
 * word FAIL has burned this project twice -- once because piping a suite into
 * grep makes the pipeline report grep's exit code rather than the suite's, so
 * a genuinely failing suite looked green.
 *
 * Second: every verifier must actually SET an exit code. On 7 December 18 of
 * the 72 suites then present had no process.exit at all. Node exits 0 when a
 * script simply ends, so all 18 counted as passes whatever their own
 * assertions had just printed, and every sweep reported before that point was
 * worthless -- including sweeps in the phase that found it. Fixing them turned
 * verify-research.ts red on four real failures in work committed as green.
 * That cannot be allowed to come back quietly, so a verifier with no
 * process.exit is itself a failure here, reported before anything runs.
 *
 * Suites needing DATABASE_URL skip their live half loudly and still exit 0, so
 * this is useful without database access. It is more useful with it.
 *
 *   npm run verify
 *   npm run verify -- --quiet      only the failures
 *   npm run verify -- assistant    only files matching a substring
 */
import { readdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const args = process.argv.slice(2)
const quiet = args.includes('--quiet')
const filter = args.find((a) => !a.startsWith('--')) ?? ''

const files = readdirSync('tools')
  .filter((f) => f.startsWith('verify-') && f.endsWith('.ts'))
  .filter((f) => !filter || f.includes(filter))
  .sort()

if (files.length === 0) {
  console.error(filter ? `No verifier matches "${filter}".` : 'No verifiers found. Run this from the repository root.')
  process.exit(1)
}

/* ── The exit-code tripwire, before anything runs ───────────────────────── */

const silent = files.filter((f) => !readFileSync(`tools/${f}`, 'utf8').includes('process.exit'))
if (silent.length) {
  console.error('')
  console.error('THESE VERIFIERS SET NO EXIT CODE, so this runner cannot tell whether they')
  console.error('passed. Node exits 0 when a script just ends, so they would be counted as')
  console.error('passes whatever they printed. This is exactly the fault that made 18 of 72')
  console.error('suites meaningless until 7 Dec 2026. Add a process.exit(fail === 0 ? 0 : 1).')
  console.error('')
  for (const f of silent) console.error(`  tools/${f}`)
  console.error('')
  process.exit(1)
}

/* ── Run them ───────────────────────────────────────────────────────────── */

const W = (s, n) => String(s).padEnd(n)
const started = Date.now()
const failures = []
let passed = 0

console.log(`Running ${files.length} verifiers.\n`)

for (const f of files) {
  const r = spawnSync(
    process.execPath,
    ['--experimental-strip-types', '--import', './tools/_alias-hook.mjs', `tools/${f}`],
    { encoding: 'utf8', env: process.env }
  )
  // Pass and fail come from the exit code. Never from the output.
  const ok = r.status === 0
  if (ok) {
    passed++
    if (!quiet) console.log(`  ${W('ok', 6)} ${f}`)
  } else {
    failures.push({ file: f, status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` })
    console.log(`  ${W('FAIL', 6)} ${f}  (exit ${r.status})`)
  }
}

const seconds = ((Date.now() - started) / 1000).toFixed(1)
console.log('')

if (failures.length === 0) {
  console.log(`ALL ${passed} VERIFIERS PASSED in ${seconds}s`)
  process.exit(0)
}

console.log(`${'='.repeat(78)}`)
console.log(`${failures.length} of ${files.length} VERIFIERS FAILED in ${seconds}s`)
console.log('='.repeat(78))
for (const f of failures) {
  console.log(`\n${'-'.repeat(78)}\ntools/${f.file}  (exit ${f.status})\n${'-'.repeat(78)}`)
  // The failing lines, plus the tail, which is where a summary lives.
  const lines = f.out.split('\n')
  const bad = lines.filter((l) => /FAIL|Error|error|\*\*\*/.test(l))
  for (const l of bad.slice(0, 25)) console.log(l)
  if (bad.length > 25) console.log(`  ... and ${bad.length - 25} more`)
  if (bad.length === 0) for (const l of lines.slice(-20)) console.log(l)
}
console.log('')
process.exit(1)
