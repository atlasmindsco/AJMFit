import { readFileSync } from 'node:fs'

import {
  scrub,
  shortId,
  errorRow,
  recordError,
  MAX_MESSAGE_CHARS,
  MAX_STACK_CHARS,
} from '../lib/error-log.ts'

/* Blank comments FIRST (plain /* *\/ before line comments), so a rule written
   in a comment cannot satisfy a check looking for it in code. */
const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) {
    passed++
    console.log(`  \u2713 ${label}`)
  } else {
    failed++
    console.log(`  \u2716 ${label}${extra ? ' -- ' + extra : ''}`)
  }
}

console.log('\nERROR LOG\n')

/* ---------- redaction ---------- */

ok(
  scrub('failed for alice@example.com', 500) === 'failed for [redacted]',
  'an email address is redacted',
  scrub('failed for alice@example.com', 500)
)
ok(
  scrub('bad key sk_live_51Abc123Xyz here', 500) === 'bad key [redacted] here',
  'a live Stripe key is redacted'
)
ok(
  scrub('bad key sk_test_51Abc123Xyz here', 500) === 'bad key [redacted] here',
  'a test Stripe key is redacted too'
)
ok(
  scrub('token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', 500) === 'token [redacted]',
  'a JWT is redacted'
)
ok(
  scrub('Authorization: Bearer abc.def-123', 500) === 'Authorization: [redacted]',
  'a bearer token is redacted'
)
ok(
  scrub('postgres://user:pw@host:5432/db failed', 500) === '[redacted] failed',
  'a connection string is redacted'
)
ok(
  scrub('two: a@b.com and c@d.org', 500) === 'two: [redacted] and [redacted]',
  'every match is redacted, not just the first',
  scrub('two: a@b.com and c@d.org', 500)
)
ok(
  scrub('nothing sensitive at all', 500) === 'nothing sensitive at all',
  'ordinary text is left alone'
)

/* THE ORDER MATTERS. If truncation ran first, a message whose email straddles
   the cut would lose the part that makes it match the pattern, and the
   surviving fragment would still identify somebody. */
const longThenEmail = 'x'.repeat(40) + 'alice@example.com'
ok(
  !scrub(longThenEmail, 45).includes('alice'),
  'redaction runs BEFORE truncation, so a cut cannot defeat it',
  scrub(longThenEmail, 45)
)
ok(
  scrub(longThenEmail, 45).includes('[redacted]'),
  'and the redaction survives the truncation'
)

/* ---------- truncation ---------- */

const long = 'a'.repeat(900)
ok(scrub(long, 500).length === 503, 'a long message is cut to the cap plus an ellipsis', String(scrub(long, 500).length))
ok(scrub(long, 500).endsWith('...'), 'and says it was cut')
ok(scrub('short', 500) === 'short', 'a short message gains no ellipsis')
ok(MAX_MESSAGE_CHARS === 500, 'the message cap is 500')
ok(MAX_STACK_CHARS === 2000, 'the stack cap is 2000')

/* ---------- no client data ---------- */

ok(shortId('d489745d-1111-2222-3333-444455556666') === 'd489745d', 'a user is 8 characters of their id')
ok(shortId(null) === null, 'no user stays null')
ok(shortId(undefined) === null, 'an absent user stays null')
ok(
  shortId('d489745d-1111-2222-3333-444455556666')!.length === 8,
  'and never more than 8, so a full id cannot leak'
)

/* ---------- the row ---------- */

const row = errorRow({
  scope: 'render',
  where: 'page',
  message: 'Cannot read x of undefined',
  stack: 'at Foo (bar.tsx:1)',
  userId: 'd489745d-1111',
})
ok(row.action === 'app_error', 'the action is app_error, so errors group')
ok(row.actor === 'app', 'the actor is the app, not a person')
ok(row.target === 'page', 'the target is where it happened')
ok(row.summary === 'Cannot read x of undefined', 'the summary is the message')
ok((row.detail as { scope: string }).scope === 'render', 'the scope is recorded')
ok((row.detail as { user: string }).user === 'd489745d', 'the user is the short id only')
ok(
  !JSON.stringify(row).includes('d489745d-1111'),
  'the full id appears nowhere in the row'
)

const scrubbed = errorRow({
  scope: 'api',
  where: 'route',
  message: 'insert failed for bob@example.com',
  userId: null,
})
ok(
  scrubbed.summary === 'insert failed for [redacted]',
  'a message is scrubbed on its way into the row',
  scrubbed.summary
)
ok(
  !JSON.stringify(scrubbed).includes('bob@example.com'),
  'so no address reaches the row by any field'
)

const stacked = errorRow({
  scope: 'api',
  where: 'route',
  message: 'x',
  stack: 'at handler (/app/route.ts) for carol@example.com',
  userId: null,
})
ok(
  !JSON.stringify(stacked).includes('carol@example.com'),
  'the STACK is scrubbed too, not only the message'
)

/* ---------- it never throws ---------- */

const thrower = {
  from() {
    throw new Error('database is on fire')
  },
}
const returnsError = {
  from: () => ({ insert: async () => ({ error: { message: 'denied' } }) }),
}
const succeeds = {
  from: () => ({ insert: async () => ({ error: null }) }),
}

const base = { scope: 'api' as const, where: 'w', message: 'm' }

const run = async () => {
  let threw = false
  let result: boolean | null = null
  try {
    result = await recordError(thrower, base)
  } catch {
    threw = true
  }
  ok(!threw, 'a client that throws does not escape the reporter')
  ok(result === false, 'and the reporter answers false')

  /* supabase-js RETURNS its errors rather than throwing them. A bare await
     would therefore report success on a failed insert, which is the specific
     way an error log quietly becomes an empty table. */
  ok((await recordError(returnsError, base)) === false, 'a RETURNED error counts as a failure')
  ok((await recordError(succeeds, base)) === true, 'a clean insert counts as a success')

  /* ---------- source checks ---------- */

  const logSrc = read('lib/error-log.ts')
  ok(
    /return !error/.test(logSrc),
    'the insert result is read, not assumed'
  )
  ok(
    !/from\s*\(\s*['"]ops_action_log['"]\s*\)\s*\.insert\([^)]*\)\s*$/m.test(logSrc),
    'the insert is not left unchecked'
  )
  ok(
    logSrc.split('catch').length - 1 >= 1,
    'the write is wrapped in a catch'
  )
  /* No import of anything that could itself fail at module load. A reporter
     that cannot be loaded reports nothing. */
  ok(
    !/^import /m.test(logSrc),
    'the sink imports nothing, so it cannot fail to load'
  )

  const routeSrc = read('app/api/client-error/route.ts')
  ok(/readJsonBody\(request\)/.test(routeSrc), 'the public route caps the body before parsing')
  ok(
    routeSrc.indexOf('readJsonBody') < routeSrc.indexOf('safeParse'),
    'and caps it BEFORE zod runs, not after'
  )
  ok(/safeParse/.test(routeSrc), 'the body is validated')
  ok(
    (routeSrc.match(/status:\s*204/g) ?? []).length >= 3,
    'every path answers 204, so the route cannot be used as a probe',
    String((routeSrc.match(/status:\s*204/g) ?? []).length)
  )
  ok(
    !/status:\s*(400|401|403|422|500)/.test(routeSrc),
    'and no path answers anything else'
  )
  ok(
    /userId:\s*null/.test(routeSrc),
    'the unauthenticated route records no user id, since a sent id is only a claim'
  )
  ok(
    !/export async function GET/.test(routeSrc),
    'the route cannot be read back'
  )

  const globalSrc = read('app/global-error.tsx')
  /* THE IMPORT IS NOT THE CALL. This read /reportClientError/, which a file
     that imports the reporter and never calls it still satisfies -- found by
     deleting the call and watching every check pass. The call site is what
     matters, so the brace is part of the pattern, and it has to sit inside the
     effect that runs on the error. */
  ok(/reportClientError\(\{/.test(globalSrc), 'the root boundary CALLS the reporter')
  ok(
    /useEffect\(\(\) => \{\s*reportClientError\(\{/.test(globalSrc),
    'and calls it from the effect, so it fires on the error'
  )
  ok(/<html/.test(globalSrc) && /<body/.test(globalSrc), 'and renders its own html and body')
  /* The root boundary runs when the root layout failed, so anything it imports
     from the app may be the very thing that threw. */
  ok(
    !/@\/components\//.test(globalSrc),
    'the root boundary imports no component, so it cannot throw the same error again'
  )
  ok(
    !/className=/.test(globalSrc),
    'and uses no Tailwind class, which the failed layout would not have applied'
  )
  ok(
    /Nothing has been charged/.test(globalSrc),
    'it still says the client\u2019s money is safe'
  )

  const pageSrc = read('app/error.tsx')
  ok(/reportClientError\(\{/.test(pageSrc), 'the page boundary CALLS it as well')
  ok(
    /useEffect\(\(\) => \{[\s\S]{0,200}?reportClientError\(\{/.test(pageSrc),
    'and from its effect too'
  )

  const reporterSrc = read('lib/report-client-error.ts')
  ok(/keepalive:\s*true/.test(reporterSrc), 'the report survives the page going away')
  ok(/\.catch\(\(\)\s*=>\s*\{\}\)/.test(reporterSrc), 'a failed report is swallowed')
  ok(
    /catch\s*\{/.test(reporterSrc),
    'and building the report cannot throw either'
  )

  /* The cron jobs already record their outcome to cron_runs, and their silent
     catches carry comments saying why they are silent. Converting those into
     alerts would bury the signal, so this asserts they were LEFT ALONE. */
  const reminders = read('app/api/cron/reminders/route.ts')
  ok(
    !/recordError/.test(reminders),
    'the cron jobs were not wired up, because cron_runs already carries their outcome'
  )
  ok(
    /cron_runs/.test(reminders),
    'and that outcome record is still there'
  )

  /* ---------- a sibling import must not use a .ts extension ---------- */
  ok(
    !/from\s+'\.\/[a-z-]+\.ts'/.test(readFileSync('lib/error-log.ts', 'utf8')),
    'no sibling is imported with a .ts extension, which builds only outside Next'
  )
  ok(
    !/from\s+'\.\/[a-z-]+\.ts'/.test(readFileSync('lib/report-client-error.ts', 'utf8')),
    'and the reporter does not either'
  )

  console.log(
    failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED\n`
  )
  process.exit(failed === 0 ? 0 : 1)
}

void run()
