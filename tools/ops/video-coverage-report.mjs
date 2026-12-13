/**
 * Which demonstrations are missing, in the order clients meet them.
 *
 * WHAT THIS CHANGES. Nothing. It reads and prints.
 *
 * WHY IT MATTERS. There are 873 exercises in the library and filming all
 * of them is not a project, it is a career. But only 85 appear in anybody's
 * program, and those 85 are not equal: a client meets Stiff-Legged Dumbbell
 * Deadlift 56 times across his programs and Zercher Squats never. Filming
 * in catalogue order wastes most of the effort.
 *
 * So this ranks the gap by how often each exercise is actually prescribed,
 * which is the number of times a real person could have opened it and found
 * a still photograph instead of Anthony.
 *
 * It also prints the exercises that HAVE a video but are in no program --
 * work already done that nobody can see.
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs \
 *     tools/ops/video-coverage-report.mjs
 *   ... --top=25          how many of the gap to list (default 20)
 *   ... --out=FILE        also write a filming checklist
 */
import { writeFileSync } from 'node:fs'
import { supa, parseArgs } from './_lib.mjs'

/**
 * Every row, not the first thousand.
 *
 * Supabase caps a select at 1000 rows server-side, and .limit(20000) does
 * not lift it -- it is a ceiling, not a request. The first version of this
 * report read 1000 of the 1517 prescriptions and printed confident totals
 * from two thirds of the data: "Plank 35x" when it is 45x, and a coverage
 * figure that was simply wrong.
 *
 * Nothing warned. A short read looks exactly like a small table.
 */
async function allRows(sb, table, column) {
  const out = []
  const size = 1000
  for (let from = 0; ; from += size) {
    const { data, error } = await sb.from(table).select(column).range(from, from + size - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    out.push(...(data ?? []))
    if (!data || data.length < size) return out
  }
}

const args = parseArgs()
const sb = supa()
const top = Number(args.top ?? 20)

const pres = await allRows(sb, 'program_exercises', 'exercise_name')
const vids = await allRows(sb, 'exercise_videos', 'exercise_name')

const counts = new Map()
for (const r of pres) counts.set(r.exercise_name, (counts.get(r.exercise_name) ?? 0) + 1)
const haveVideo = new Set(vids.map((r) => r.exercise_name))

const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1])
const covered = ranked.filter(([n]) => haveVideo.has(n))
const missing = ranked.filter(([n]) => !haveVideo.has(n))

const prescriptions = [...counts.values()].reduce((a, b) => a + b, 0)
const coveredPrescriptions = covered.reduce((a, [, n]) => a + n, 0)

console.log(`\nDEMONSTRATION COVERAGE\n`)
console.log(`  exercises in programs      ${ranked.length}`)
console.log(`  with a video               ${covered.length}`)
console.log(`  without                    ${missing.length}`)
console.log(``)
console.log(`  times an exercise is prescribed, in total        ${prescriptions}`)
console.log(`  times that lands on one with a video             ${coveredPrescriptions}`)
console.log(`  so a client meets a real demonstration           ${Math.round((coveredPrescriptions / prescriptions) * 100)}% of the time`)

console.log(`\n\nWORTH FILMING NEXT — the gap, commonest first\n`)
for (const [name, n] of missing.slice(0, top)) {
  console.log(`  ${String(n).padStart(3)}x   ${name}`)
}
if (missing.length > top) console.log(`  ... and ${missing.length - top} more, each prescribed ${missing[top][1]}x or fewer`)

console.log(`\n\nALREADY FILMED AND REACHING CLIENTS\n`)
for (const [name, n] of covered) console.log(`  ${String(n).padStart(3)}x   ${name}`)

const orphans = [...haveVideo].filter((n) => !counts.has(n)).sort()
if (orphans.length) {
  console.log(`\n\nFILMED BUT IN NO PROGRAM — nobody can see these yet\n`)
  for (const n of orphans) console.log(`        ${n}`)
}

if (typeof args.out === 'string') {
  const lines = [
    `# Demonstrations worth filming, commonest first.`,
    `# Written ${new Date().toISOString().slice(0, 10)} by tools/ops/video-coverage-report.mjs`,
    `#`,
    `# Name each file as the exercise is named here and the loader will place`,
    `# it without being told. Then share the folder "anyone with the link" and`,
    `# run tools/ops/load-exercise-videos.mjs.`,
    `#`,
    ...missing.slice(0, top).map(([n, c]) => `# prescribed ${c}x\n${n} | `),
  ]
  writeFileSync(args.out, lines.join('\n') + '\n')
  console.log(`\n\nFilming checklist written to ${args.out}`)
}
console.log('')
