/**
 * No API route may use the service-role client without an auth check.
 *
 * Companion to verify-api-auth.ts, which CALLS the shared trainer guard. This
 * one asks a different question: which routes reach the service-role key at
 * all, and is each of them accounted for.
 *
 * FOUND 23 December 2026. `POST /api/admin/activate-user` took an email and a
 * password from the request body, called createAdminClient() — the service-role
 * key, which bypasses every row-level security policy — and ran
 * auth.admin.updateUserById() to set that password and confirm the email.
 *
 * It had NO authentication of any kind. Its own comment said "Admin-only
 * route"; nothing enforced it. middleware.ts matches only /studio and /luffy,
 * so /api was never covered. Probed on the live site with an empty body
 * (which fails validation before the admin client is built, so nothing was
 * read or changed): HTTP 400 "Invalid email" — not 404, not 401. It was
 * deployed, reachable and open, and had been since 3 August 2026.
 *
 * That is complete account takeover for any address an attacker knows, and the
 * repository is public, so the endpoint was documented for them. Worse, client
 * email addresses were committed to that public repo and remain in its git
 * history. Endpoint and target list, same place.
 *
 * `admin/send-password-reset-email` was the same shape — unauthenticated,
 * service-role, generateLink — though it mails the link to the real address,
 * making it a spam and phishing-assist vector rather than takeover.
 *
 * Both were deleted rather than guarded: nothing in the app, scripts or docs
 * called either, the members page already offers a proper self-serve reset,
 * and the Supabase dashboard does this safely. An account-takeover primitive
 * with no caller is not a feature to secure, it is a hole to fill in.
 *
 * THE RULE BELOW is the part that lasts. A route may reach for the
 * service-role client only if it checks a caller, a cron secret or a webhook
 * signature — or appears in PUBLIC_BY_DESIGN with a reason somebody wrote down
 * and can be argued with later.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

/**
 * Unauthenticated routes that may use the service-role client, each with the
 * reason it is safe. Adding a line here is a deliberate act; that is the point.
 */
const PUBLIC_BY_DESIGN: Record<string, string> = {
  apply: 'the public application form — anyone may apply, it only inserts',
  'blueprint/claim':
    'the Stripe checkout session id is the bearer token for this one action, and it is verified against Stripe',
  'blueprint/resend-invite':
    'requires a valid PAID cs_… session id and mails only that session\u2019s own customer',
  'calendly/webhook': 'HMAC signature verified with crypto.timingSafeEqual',
  'client-error':
    'a render error in the root layout fires before any session exists, so requiring auth would lose exactly the worst errors; it only inserts a capped, scrubbed row, records no user id because a sent one would be a claim, and answers 204 to everything',
  newsletter:
    'writes only its own ops_action_log rows, to stop one request from becoming one email to the coach',
}

const routes: string[] = []
const walk = (d: string) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name === 'route.ts') routes.push(p.replace(/\\/g, '/'))
  }
}
walk('app/api')

const name = (f: string) => f.replace('app/api/', '').replace('/route.ts', '')
/** Any check that establishes who is calling. */
const AUTH = /isTrainerCaller|isTrainer\(|auth\.getUser\(\)|CRON_SECRET|constructEvent|stripe-signature|timingSafeEqual/

console.log('\nThe service-role key is never reachable without a check\n')

ok(routes.length >= 40, 'routes were found to check (anti-vacuous)', `${routes.length}`)

const offenders: string[] = []
let serviceRoleRoutes = 0
for (const f of routes) {
  const src = readFileSync(f, 'utf8')
  if (!/createAdminClient/.test(src)) continue
  serviceRoleRoutes++
  if (AUTH.test(src)) continue
  if (Object.prototype.hasOwnProperty.call(PUBLIC_BY_DESIGN, name(f))) continue
  offenders.push(name(f))
}
ok(serviceRoleRoutes >= 10, 'service-role routes exist to check (anti-vacuous)', `${serviceRoleRoutes}`)
ok(
  offenders.length === 0,
  'every service-role route checks a caller or is listed with a reason',
  offenders.join(', '),
)

/* The two that were deleted must not come back. A file is the easy thing to
   restore from history without rereading why it went. */
for (const gone of ['app/api/admin/activate-user/route.ts', 'app/api/admin/send-password-reset-email/route.ts']) {
  let exists = true
  try { readFileSync(gone) } catch { exists = false }
  ok(!exists, `${gone.replace('app/api/', '')} is still gone`)
}

/* Every allowlist entry must name a real route; a stale line is a hole that
   looks like a decision. */
for (const key of Object.keys(PUBLIC_BY_DESIGN)) {
  ok(routes.some((f) => name(f) === key), `the allowlist entry "${key}" is a real route`)
}
for (const [key, why] of Object.entries(PUBLIC_BY_DESIGN)) {
  ok(why.length > 25, `"${key}" has a real reason written down`, why)
}

/* Middleware does not cover /api, which is why each route must guard itself.
   If that ever changes, this check should be revisited rather than deleted. */
const mw = readFileSync('middleware.ts', 'utf8')
ok(
  !/\/api/.test(mw.slice(mw.indexOf('matcher'))),
  'middleware still does not cover /api, so routes guard themselves',
)

console.log(failed === 0 ? `\nAll ${14} checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
