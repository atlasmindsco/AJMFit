/**
 * What goes into an email, and where its links point.
 *
 * Four defects found together on 31 December 2026, each locked here.
 *
 *   1. RESET-LINK POISONING. Invite and recovery emails took their redirectTo
 *      from new URL(request.url).origin, the request's Host header. Links in
 *      email now come from lib/site-url.ts and never from the request.
 *   2. OPEN REDIRECT. /auth/callback resolved ?next= as a URL, so
 *      ?next=//elsewhere left the site straight after sign-in.
 *   3. PREDICTABLE PASSWORDS. Emailed temporary passwords used Math.random().
 *   4. HTML INJECTION. The public apply form's answers went into the coach's
 *      email unescaped.
 *
 * The library functions are run for real; the route checks read source.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { siteUrl, authCallbackUrl, DEFAULT_SITE_URL } from '@/lib/site-url'
import { safeNextPath } from '@/lib/safe-redirect'
import { generateTempPassword } from '@/lib/temp-password'
import { escapeHtml, applicationNotificationHTML, approvalEmailHTML, sessionConfirmationHTML } from '@/lib/email'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

const routes: string[] = []
const walk = (d: string) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name === 'route.ts') routes.push(p.replace(/\\/g, '/'))
  }
}
walk('app')

/* ── 1. Emailed links come from configuration ───────────────────────────── */
console.log('\nEmailed links come from configuration, never the request\n')

ok(DEFAULT_SITE_URL === 'https://ajmfit.com', 'the fallback is the production address')
ok(siteUrl(undefined) === DEFAULT_SITE_URL, 'unset falls back to production')
ok(siteUrl('   ') === DEFAULT_SITE_URL, 'blank falls back to production')
ok(siteUrl('https://staging.ajmfit.com/some/path?x=1') === 'https://staging.ajmfit.com', 'a configured https URL is reduced to its origin')
ok(siteUrl('http://evil.example') === DEFAULT_SITE_URL, 'plain http is refused outside localhost')
ok(siteUrl('javascript:alert(1)') === DEFAULT_SITE_URL, 'a non-web scheme is refused')
ok(siteUrl('not a url') === DEFAULT_SITE_URL, 'garbage is refused')
ok(siteUrl('http://localhost:3000') === 'http://localhost:3000', 'localhost over http is allowed for development')
ok(authCallbackUrl('https://ajmfit.com') === 'https://ajmfit.com/auth/callback', 'the callback is a bare path (the allow-list rejects query strings)')

/* Any route that mails an auth link must not derive it from the request. */
const MAILS_AUTH_LINK = /inviteUserByEmail|generateLink|resetPasswordForEmail|\/auth\/v1\/recover|redirectTo|redirect_to/
const FROM_REQUEST = /new URL\(\s*(request|req)\.url\s*\)\.origin|\.nextUrl\.origin|headers\(\)?\.get\(\s*['"](host|origin|x-forwarded-host)['"]/
const mailers = routes.filter((f) => MAILS_AUTH_LINK.test(readFileSync(f, 'utf8')))
ok(mailers.length >= 2, 'routes that mail auth links were found (anti-vacuous)', `${mailers.length}`)
for (const f of mailers) {
  ok(!FROM_REQUEST.test(readFileSync(f, 'utf8')), `${f} builds no link from the request's host`)
}
for (const f of ['app/api/blueprint/resend-invite/route.ts', 'app/api/stripe/webhook/route.ts']) {
  ok(/authCallbackUrl\(\)/.test(readFileSync(f, 'utf8')), `${f} uses authCallbackUrl()`)
}

/* ── 2. The callback stays on this site ─────────────────────────────────── */
console.log('\nThe auth callback only forwards to this site\n')

ok(safeNextPath(null) === '/members/reset', 'missing next goes to set-password')
ok(safeNextPath('/studio') === '/studio', 'a local path is kept')
ok(safeNextPath('/studio/programs?tab=1') === '/studio/programs?tab=1', 'a local path with a query is kept')
for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', '\\\\evil.example', 'evil.example', 'javascript:alert(1)', '/\nx', '']) {
  ok(safeNextPath(bad) === '/members/reset', `${JSON.stringify(bad)} is refused`)
}
ok(/safeNextPath\(/.test(readFileSync('app/auth/callback/route.ts', 'utf8')), 'the callback route uses safeNextPath')
ok(/safeNextPath\(params\.get\('next'\)/.test(readFileSync('app/(site)/members/page.tsx', 'utf8')), 'the sign-in page uses safeNextPath for ?next=')
ok(safeNextPath('https://evil.example', '/studio') === '/studio', 'the sign-in page falls back to the studio')

/* ── 3. Temporary passwords come from crypto ────────────────────────────── */
console.log('\nTemporary passwords come from crypto\n')

const samples = Array.from({ length: 500 }, () => generateTempPassword())
ok(samples.every((p) => /^AJM[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{12}$/.test(p)), 'every password is AJM + 12 unambiguous characters')
ok(samples.every((p) => /[0-9]/.test(p.slice(3))), 'every password has a digit')
ok(new Set(samples).size === samples.length, '500 passwords are all different')
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
const tempSrc = code(readFileSync('lib/temp-password.ts', 'utf8'))
ok(/from 'node:crypto'/.test(tempSrc) && /randomInt\(/.test(tempSrc) && !/Math\.random/.test(tempSrc), 'the generator uses crypto.randomInt, not Math.random')
const randomRoutes = routes.filter((f) => /Math\.random/.test(code(readFileSync(f, 'utf8'))))
ok(randomRoutes.length === 0, 'no API route uses Math.random', randomRoutes.join(', '))

/* ── 4. User text is escaped in email HTML ──────────────────────────────── */
console.log('\nUser text reaches email HTML as text\n')

const EVIL = `<a href="https://evil.example">Verify</a><script>x()</script>'"&`
ok(escapeHtml(EVIL) === '&lt;a href=&quot;https://evil.example&quot;&gt;Verify&lt;/a&gt;&lt;script&gt;x()&lt;/script&gt;&#39;&quot;&amp;', 'escapeHtml escapes < > " \' &')
ok(escapeHtml(null) === '' && escapeHtml(42) === '42', 'escapeHtml accepts non-strings')

const appHtml = applicationNotificationHTML({
  name: EVIL, email: 'a"b@example.com', phone: EVIL, tierLabel: 'The Blueprint', billingCycle: 'monthly',
  goals: EVIL, equipment: [EVIL], availability: EVIL, healthLimitations: EVIL, referral: EVIL,
})
ok(!appHtml.includes('evil.example">') && !appHtml.includes('<script>'), 'the application notification carries no applicant markup')
ok(appHtml.includes('&lt;script&gt;'), 'the applicant text is still shown, escaped')
ok(!appHtml.includes('mailto:a"b'), 'the mailto attribute cannot be broken out of')

const approval = approvalEmailHTML({ firstName: EVIL, tempPassword: 'AJM<b>', email: EVIL })
ok(!approval.includes('<script>') && !approval.includes('AJM<b>'), 'the approval email escapes name, email and password')

const booking = sessionConfirmationHTML({ firstName: EVIL, type: EVIL, when: EVIL, durationMin: 30, joinUrl: 'https://zoom.us/j/1?pwd=a"b' })
ok(!booking.includes('<script>') && !booking.includes('pwd=a"b'), 'the booking confirmation escapes its fields and the join link')
ok(booking.includes('https://zoom.us/j/1?pwd=a&quot;b'), 'and still shows a real join link')
const jsLink = sessionConfirmationHTML({ firstName: 'A', type: 'Call', when: 'Monday', durationMin: 30, joinUrl: 'javascript:alert(1)' })
ok(!/javascript:/i.test(jsLink), 'a javascript: join link is dropped, not linked')

for (const f of [
  'app/api/apply/route.ts',
  'app/api/onboarding/notify/route.ts',
  'app/api/admin/decline/route.ts',
  'app/api/newsletter/route.ts',
  'app/api/studio/pr-notify/route.ts',
  'app/api/stripe/webhook/route.ts',
]) {
  ok(/escapeHtml\(/.test(readFileSync(f, 'utf8')), `${f} escapes what it puts in its email`)
}

console.log(failed === 0 ? '\nAll checks passed.\n' : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
