/**
 * One guard, called by name, swept for everywhere.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-api-auth.ts
 *
 * WHAT WENT WRONG. Eighteen routes asked "is this caller the trainer?" in six
 * different spellings. All six were correct, which is exactly why nothing had
 * ever caught them. Then a deliberate regression changed one spelling's `||` to
 * `&&` -- opening that route to every signed-in client -- and a full suite
 * passed, because the check was grepping for the text `role !== 'trainer'` and
 * the text was still sitting right there.
 *
 * So there are two jobs here and the first one is the real one:
 *
 *   CALL THE GUARD. Every case is tried against the actual function. A string
 *   match cannot distinguish a working guard from a broken one; only calling it
 *   can.
 *
 *   SWEEP FOR THE OTHERS. A shared guard is worth nothing if the next route
 *   writes its own, so no route may compare a role to 'trainer' itself. The
 *   sweep carries its own proof that it is reaching the files, because a sweep
 *   that silently matches nothing passes forever.
 */
import { isTrainer, isTrainerCaller, roleOf } from '@/lib/api-auth'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}

const TRAINER = { id: 'u1', app_metadata: { role: 'trainer' } }
const CLIENT = { id: 'u2', app_metadata: { role: 'client' } }

// ---- the guard itself, called ------------------------------------------
console.log('\nTHE GUARD ITSELF, CALLED\n')

ok(isTrainerCaller(TRAINER), 'a signed-in trainer passes')
ok(!isTrainerCaller(CLIENT), 'A SIGNED-IN CLIENT IS REFUSED', 'this is the case the || -> && substitution let through')
ok(!isTrainerCaller({ id: 'u3', app_metadata: {} }), 'a signed-in user with no role is refused')
ok(!isTrainerCaller({ id: 'u4' }), 'and one with no metadata at all')
ok(!isTrainerCaller(null), 'nobody signed in is refused')
ok(!isTrainerCaller(undefined), 'and so is a missing user')

/* Both halves, separately. A missing user already implies a missing role, so
   the first clause is belt and braces -- but it is the clause whose removal is
   silent, which is why it is asserted on its own. */
ok(!isTrainer(null, 'trainer'), 'the role alone is never enough without a user')
ok(!isTrainer(undefined, 'trainer'), 'including when the user is undefined')
ok(!isTrainer(TRAINER, 'client'), 'and the user alone is never enough without the role')
ok(isTrainer(TRAINER, 'trainer'), 'both together pass')

ok(!isTrainerCaller({ id: 'u5', app_metadata: { role: 'Trainer' } }), 'the role is matched exactly, not case-insensitively')
ok(!isTrainerCaller({ id: 'u6', app_metadata: { role: ' trainer' } }), 'and not after trimming')
ok(!isTrainerCaller({ id: 'u7', app_metadata: { role: 'trainers' } }), 'nor as a prefix')

// ---- where the claim is read from ----------------------------------------
console.log('\nWHERE THE CLAIM IS READ FROM\n')

/* app_metadata, never user_metadata. A client can write user_metadata about
   themselves, so reading the role from there would let anyone promote
   themselves to trainer. One reader, so there is one place to get this right. */
ok(
  roleOf(TRAINER) === 'trainer',
  'the role comes out of app_metadata',
)
ok(
  !isTrainerCaller({ id: 'u8', user_metadata: { role: 'trainer' } } as never),
  'A ROLE CLAIMED IN user_metadata IS IGNORED',
  'app_metadata cannot be written by the account holder; user_metadata can',
)
const auth = readFileSync('lib/api-auth.ts', 'utf8')
ok(
  !/user_metadata/.test(auth.replace(/\/\*[\s\S]*?\*\//g, '')),
  'and the guard never reads user_metadata',
)
ok(
  (auth.match(/app_metadata as \{ role\?: string \}/g) ?? []).length === 1,
  'there is exactly one reader of the claim',
  'a second would be a second thing to get wrong',
)

// ---- nobody writes their own ---------------------------------------------
console.log('\nNOBODY WRITES THEIR OWN\n')

const walk = (dir: string): string[] => {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (p.endsWith('.ts') || p.endsWith('.tsx')) out.push(p)
  }
  return out
}

const routeFiles = walk('app/api')
/* The sweep's own proof of life. A sweep that matches nothing because it is
   pointed at an empty list passes forever and protects nothing. */
ok(routeFiles.length > 20, 'the sweep reaches the api routes', `${routeFiles.length} files`)

const callers = routeFiles.filter((f) => /isTrainer\(|isTrainerCaller\(/.test(readFileSync(f, 'utf8')))
ok(callers.length >= 18, 'and at least eighteen of them call the shared guard', `${callers.length}`)

const rollers: string[] = []
for (const f of routeFiles) {
  const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
  src.split('\n').forEach((line, i) => {
    /* Any comparison of a role against the literal, in either direction. The
       shared guard holds the only one, and it is not in this tree. */
    if (/role\s*[!=]==\s*'trainer'|'trainer'\s*[!=]==\s*role/.test(line)) rollers.push(`${f}:${i + 1}`)
  })
}
ok(rollers.length === 0, 'no route compares a role to the literal itself', rollers.slice(0, 10).join('  ') || 'clean')

const privateHelpers: string[] = []
for (const f of routeFiles) {
  const src = readFileSync(f, 'utf8')
  /* A local requireTrainer is fine as a wrapper and was the problem as a
     reimplementation: two of them existed, spelled differently. Allowed only
     where it delegates. */
  if (/function requireTrainer/.test(src) && !/isTrainer\(/.test(src)) privateHelpers.push(f)
}
ok(privateHelpers.length === 0, 'and any local wrapper delegates rather than reimplementing', privateHelpers.join('  ') || 'clean')

// ---- the service key stays behind it --------------------------------------
console.log('\nTHE SERVICE KEY STAYS BEHIND IT\n')

/* The service key reads past row security, so for any route holding both, the
   ORDER is the whole protection. Checked inside each handler rather than across
   the file, because the import of createAdminClient sits at the top and would
   make every one of these pass. */
const outOfOrder: string[] = []
for (const f of routeFiles) {
  const src = readFileSync(f, 'utf8')
  if (!/createAdminClient\(\)/.test(src) || !/isTrainer\(|isTrainerCaller\(/.test(src)) continue
  for (const m of src.matchAll(/export async function (GET|POST|PATCH|PUT|DELETE)\b/g)) {
    const start = m.index ?? 0
    const next = src.slice(start + 1).search(/\nexport (async )?function /)
    const body = src.slice(start, next === -1 ? undefined : start + 1 + next)
    if (!/createAdminClient\(\)/.test(body)) continue
    /* Wrappers by name, found rather than guessed. This listed the two wrapper
       names it knew about and flagged nutrition/override, whose wrapper is
       called checkIsTrainer -- correct code, failing check, because the regex
       was case-sensitive and "IsTrainer(" is not "isTrainer(". Guessing the
       names of indirections is how a check ends up reporting working code as
       broken, and the inverse of that mistake is a check that reports broken
       code as working. So the wrappers are derived from the file. */
    /* LOCAL functions only, and never a handler. Written without the
       negative lookbehind, this matched "export async function POST" as a
       wrapper -- POST's own body calls the guard, so POST went into the list
       of guard names, body.indexOf('POST(') found the handler's own signature
       at position 22, and a route taking the service key at position 63 before
       guarding at 231 was reported as correctly ordered.

       A regression that moved createAdminClient above the guard passed because
       of it. Deriving the indirections is right; deriving them with a pattern
       that also matches the thing being checked is how a check comes to
       approve exactly what it was written to catch. */
    const wrappers = Array.from(
      src.matchAll(/(?<!export )(?:async )?function (\w+)\s*\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g),
    )
      .filter((w) => /isTrainer\(|isTrainerCaller\(/.test(w[2]))
      .filter((w) => !/^(GET|POST|PATCH|PUT|DELETE|HEAD|OPTIONS)$/.test(w[1]))
      .map((w) => w[1])
    const guardNames = ['isTrainer', 'isTrainerCaller', ...wrappers]
    const guard = Math.min(
      ...guardNames.map((n) => {
        const at = body.indexOf(n + '(')
        return at === -1 ? Number.POSITIVE_INFINITY : at
      }),
    )
    const key = body.indexOf('createAdminClient()')
    if (!Number.isFinite(guard) || guard > key) outOfOrder.push(`${f} ${m[1]}`)
  }
}
ok(
  outOfOrder.length === 0,
  'every handler that takes the service key checks the guard first',
  outOfOrder.slice(0, 8).join('  ') || 'clean',
)

// ---- nothing about who may do what changed --------------------------------
/* ---- two holes found on 27 December, by mutating a new admin route -------
 *
 * The order check above opens with
 *
 *     if (!/createAdminClient/.test(src) || !/isTrainer\(/.test(src)) continue
 *
 * which is right for what it checks -- you cannot check the ORDER of a guard
 * that is not there -- and wrong as the only thing standing between a new
 * admin route and the service key. A route holding the service key with NO
 * guard at all was skipped by that line and passed the whole file. Deleting
 * the guard from app/api/admin/community-moderate outright was not caught by
 * anything here.
 *
 * The second hole is the substitution this file's own header is about.
 * Changing
 *
 *     if (!isTrainer(user, role))        to     if (!user && !isTrainer(user, role))
 *
 * leaves the guard called, in the right order, with its refusal intact -- and
 * open to every signed-in client, because a signed-in caller makes !user
 * false and the condition can never fire. Caught by nothing, for the same
 * reason the original incident was: the text a check looks for is still
 * sitting there afterwards.
 */
console.log('\nEVERY ADMIN ROUTE IS GUARDED, NOT JUST THE ONES THAT TRY\n')

const adminRoutes = routeFiles.filter((f) => f.replace(/\\/g, '/').includes('app/api/admin/'))
ok(adminRoutes.length >= 14, 'the sweep found the admin routes', `${adminRoutes.length}`)
const unguarded = adminRoutes.filter((f) => !/isTrainer\(|isTrainerCaller\(/.test(readFileSync(f, 'utf8')))
ok(
  unguarded.length === 0,
  'and every one of them calls the shared guard',
  unguarded.join('  ') || 'clean',
)

console.log('\nTHE GUARD IS THE WHOLE CONDITION\n')

/* A guard joined to anything else by && or || is not a guard, it is one
   term of an expression that may never reach it. The only acceptable shape
   is the guard alone. */
const impure: string[] = []
for (const f of routeFiles) {
  const src = readFileSync(f, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
  for (const m of src.matchAll(/if\s*\(([^)]*isTrainer(?:Caller)?\([^)]*\)[^)]*)\)/g)) {
    if (/&&|\|\|/.test(m[1])) impure.push(`${f}: if (${m[1].trim()})`)
  }
}
ok(impure.length > 0 === false, 'no guard is combined with another term', impure.slice(0, 6).join('  ') || 'clean')
/* Anti-vacuous: there have to be guard conditions for the rule above to be
   about anything. */
const guardConditions = routeFiles.filter((f) =>
  /if\s*\(\s*!\s*isTrainer(?:Caller)?\(/.test(readFileSync(f, 'utf8')),
).length
ok(guardConditions >= 13, 'and there are guard conditions to check', `${guardConditions}`)

console.log('\nNOTHING ABOUT WHO MAY DO WHAT CHANGED\n')

/* This was a refactor of eighteen live endpoints, two of which send email and
   one of which invites people. The guard is the only thing that moved. */
/* Every gate, not a count of them. This counted files containing a 403 and
   asserted the total was at least thirteen -- so a regression turning one
   route's refusal into `{ ok: true }` passed, there being more than thirteen
   others. A floor on a count cannot notice which one went missing. */
const gateless: string[] = []
let gates = 0
for (const file of routeFiles) {
  const src = readFileSync(file, 'utf8')
  for (const m of src.matchAll(/if \(!(?:isTrainer|isTrainerCaller|\w*[Ii]sTrainer)\([^)]*\)\) \{/g)) {
    gates++
    const after = src.slice(m.index ?? 0, (m.index ?? 0) + 220)
    if (!/status: 40[13]/.test(after)) gateless.push(`${file}`)
  }
}
ok(gates >= 13, 'the guard is used as a gate in at least thirteen places', String(gates))
ok(
  gateless.length === 0,
  'and every one of those gates refuses with a 401 or a 403',
  gateless.slice(0, 8).join('  ') || 'clean',
)
ok(
  !/status: 200/.test(readFileSync('app/api/admin/invite/route.ts', 'utf8').slice(0, 1200)),
  'and no refusal became a success',
)
ok(
  /const isTrainer = isTrainerCaller\(user\)/.test(readFileSync('app/api/chat/route.ts', 'utf8')),
  'the chat route keeps its capability flag, now from the shared source',
  'it is not a gate there -- the route already returns 401 above it -- but the claim should be read one way everywhere',
)
ok(
  /if \(!user\) \{[\s\S]{0,120}status: 401/.test(readFileSync('app/api/chat/route.ts', 'utf8')),
  'and still returns 401 to a caller who is not signed in at all',
)

console.log(
  failed === 0
    ? '\nAll api auth checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
