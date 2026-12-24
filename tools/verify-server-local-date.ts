/**
 * localDate() is a BROWSER function. Nothing that runs on a server may call it.
 *
 * lib/dates.ts builds a date from getFullYear/getMonth/getDate -- the local
 * clock of whatever machine runs it. In a browser that is the client's own
 * day, which is the whole point of the file. On Vercel it is UTC, and every
 * client of this business is Eastern, so for the five hours between 7pm and
 * midnight the server's idea of "today" is already tomorrow.
 *
 * This rule was known. lib/plan-logging.ts states it in its header and
 * carefully avoids it; lib/nutrition.ts explains the same trap for the column
 * default. It was stated twice and enforced nowhere, so two call sites drifted
 * in anyway and sat in production:
 *
 *   app/api/chat/route.ts  dated every fact it gave the assistant from the
 *   server's day. A client who logged dinner at 8pm Eastern -- filed correctly
 *   under today -- then asked how they were doing and was told "nothing logged
 *   today". The log was fine. The question was asked about the wrong day.
 *
 *   lib/weigh-ins.ts  stamped recorded_on from the server, so an evening
 *   weigh-in went down as tomorrow's and one real day could hold two rows,
 *   which is precisely what its upsert exists to prevent. It had not fired:
 *   all six weigh-ins on file were entered before 7pm.
 *
 * Production, 24 Dec 2026: 14 rows across workouts and food_logs are filed one
 * day late, all of them evening entries from July to September, all from
 * before those two tables were fixed. Since 1 October: 47 evening rows, 0
 * misfiled. The fixes hold. This file is what keeps them holding.
 *
 * The server set is computed, not listed, so a NEW api route that reaches a
 * lib calling localDate() fails here without anyone remembering to add it.
 */
import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${label}${extra ? '   ' + extra : ''}`)
}

const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(p)) out.push(p.replace(/\\/g, '/'))
  }
  return out
}

/** Resolve a `@/lib/x` style specifier to a real file, or null. */
function resolve(spec: string): string | null {
  if (!spec.startsWith('@/')) return null
  const base = spec.slice(2)
  for (const c of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    try {
      if (statSync(c).isFile()) return c
    } catch {
      /* not this one */
    }
  }
  return null
}

/**
 * Value imports only. `import type { MacroTargets } from '@/lib/nutrition'`
 * pulls in no runtime code, and treating it as a dependency would drag
 * lib/nutrition.ts -- seven legitimate browser-side localDate() calls -- into
 * the server set and fail this file for no reason. That false positive is the
 * first thing the rule had to get right.
 */
function valueImports(src: string): string[] {
  const out: string[] = []
  const re = /(?:^|\n)\s*import\s+(type\s+)?([\s\S]*?)from\s+'([^']+)'/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    if (m[1]) continue // `import type ...`
    const clause = m[2]
    // `import { type A, type B }` is also type-only in effect.
    const named = clause.match(/\{([\s\S]*)\}/)
    if (named && !clause.trim().startsWith('*') && !/^\s*\w+\s*,/.test(clause)) {
      const parts = named[1].split(',').map((s) => s.trim()).filter(Boolean)
      if (parts.length > 0 && parts.every((p) => p.startsWith('type '))) continue
    }
    out.push(m[3])
  }
  return out
}

const isClient = (src: string) => /^\s*['"]use client['"]/m.test(src.slice(0, 400))

console.log('\nServer modules must not call localDate()\n')

// --- build the server set -------------------------------------------------
const entry = walk('app/api').filter((f) => /\/route\.tsx?$/.test(f))
const server = new Set<string>()
const queue = [...entry]
const libsPulled = new Set<string>()
while (queue.length) {
  const f = queue.pop() as string
  if (server.has(f)) continue
  let src: string
  try {
    src = read(f)
  } catch {
    continue
  }
  // A 'use client' module cannot be a server dependency even if imported.
  if (isClient(src) && !entry.includes(f)) continue
  server.add(f)
  if (!f.startsWith('app/api')) libsPulled.add(f)
  for (const spec of valueImports(src)) {
    const r = resolve(spec)
    if (r && !server.has(r)) queue.push(r)
  }
}

ok(entry.length >= 30, 'there are api routes to check at all', `${entry.length} routes`)
ok(server.size >= 40, 'the server set is populated', `${server.size} modules`)
ok(libsPulled.size >= 10, 'and it reaches into lib/ transitively', `${libsPulled.size} lib modules`)
ok(server.has('lib/plan-logging.ts'), 'it reaches lib/plan-logging.ts, which documents this very rule')
ok(
  !server.has('lib/nutrition.ts'),
  'and it does NOT drag in lib/nutrition.ts, which is type-only from the api',
)

// --- the rule -------------------------------------------------------------
const BANNED = /\b(localDate|localDateDaysAgo|localWeekStart)\s*\(/

/** Anything legitimately server-side that may call these, with a reason. */
const ALLOWED: Record<string, string> = {}

const offenders: string[] = []
for (const f of Array.from(server).sort()) {
  // lib/dates.ts DEFINES these, and `export function localDate(` matches a
  // call. Declaring a browser helper is not calling one on a server, and
  // flagging the definition would send whoever hits it to the wrong file.
  if (f === 'lib/dates.ts') continue
  const src = read(f)
  // Strip comments: these functions are named in prose all over this codebase.
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  if (BANNED.test(code) && !ALLOWED[f]) offenders.push(f)
}
ok(offenders.length === 0, 'no server module calls localDate()', offenders.join(', ') || 'clean')

// The two that did, by name, so a regression names itself.
for (const f of ['app/api/chat/route.ts', 'lib/weigh-ins.ts']) {
  const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  ok(!BANNED.test(code), `${f} uses a timezone-aware date`)
  ok(/localDateFor\s*\(/.test(code), `  and it is localDateFor`)
}

// The assistant's day must come from the client's timezone, not the server's.
const chat = read('app/api/chat/route.ts')
ok(
  /\.select\('id, timezone'\)/.test(chat),
  'the chat route reads the client timezone it dates facts with',
)
ok(
  /gatherClientFacts\([^)]*today\)/.test(chat.replace(/\n/g, ' ')),
  'and hands that day to gatherClientFacts',
)

// --- the detector must actually detect ------------------------------------
ok(BANNED.test('const d = localDate()'), 'the rule fires on a bare call')
ok(BANNED.test('x = localWeekStart(now)'), 'the rule fires on localWeekStart')
ok(!BANNED.test('const d = localDateFor(tz)'), 'and does not fire on localDateFor')
ok(!BANNED.test('// explains localDate() in prose'.replace(/(^|[^:])\/\/.*$/gm, '$1')),
  'and prose naming localDate() is not an offence')

// valueImports must tell a type import from a real one
ok(valueImports(`import type { A } from '@/lib/x'`).length === 0, 'import type is not a dependency')
ok(valueImports(`import { type A, type B } from '@/lib/x'`).length === 0, 'inline type-only too')
ok(valueImports(`import { a } from '@/lib/x'`).length === 1, 'but a value import is')
ok(valueImports(`import { a, type B } from '@/lib/x'`).length === 1, 'and a mixed import is')

console.log(failed === 0 ? '\nAll checks passed.\n' : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
