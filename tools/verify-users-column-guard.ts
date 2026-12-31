/**
 * Members may change only their own preferences on public.users.
 *
 * FOUND 31 December 2026. The users_update RLS policy lets a member update
 * their own row and cannot limit which columns, so a member's own session
 * could set status = 'active' from the browser console and skip the paywall,
 * which runs only in app/studio/layout.tsx. Also is_beta, email,
 * nutrition_block_code, stripe_customer_id and every other column.
 *
 * 20261231_users_protected_columns.sql closes it with a trigger: a request
 * made as `authenticated` or `anon` may change only the columns listed in its
 * member_writable array, unless the caller is the trainer.
 *
 * WHAT THIS CHECKS, and the third part is the one that matters day to day.
 *
 *   1. The trigger is shaped as described: both INSERT and UPDATE, the
 *      service role and the trainer pass, the error is a 403.
 *   2. The paywall, identity and billing columns are not on the list.
 *   3. Every write to `users` from browser code uses only listed columns.
 *      A new member-editable field that is not added to the migration would
 *      pass every test in the browser and fail with a 403 in production. This
 *      makes it fail here instead.
 *
 * The trigger itself was exercised against the real migrations in PGlite on
 * 31 Dec 2026 (member blocked on status/is_beta/email/etc., allowed on its
 * own preference columns; trainer, service role and direct connections
 * unaffected; insert refused). That needs a database; this does not.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

console.log('\nMembers can change only their own preferences on public.users\n')

const MIGRATION = 'supabase/migrations/20261231_users_protected_columns.sql'
const sql = readFileSync(MIGRATION, 'utf8')

/* ── 1. The trigger ─────────────────────────────────────────────────────── */

ok(/before insert or update on public\.users/i.test(sql), 'the trigger fires on INSERT and UPDATE')
ok(/for each row execute function public\.users_guard_member_writes\(\)/.test(sql), 'it is a row trigger calling the guard')
ok(/jwt_role is null or jwt_role = 'service_role'/.test(sql), 'the service role and direct connections pass')
ok(/if public\.is_trainer\(\) then\s+return new;/.test(sql), 'the trainer passes, using the same is_trainer() as RLS')
ok((sql.match(/errcode = '42501'/g) ?? []).length >= 2, 'refusals are SQLSTATE 42501 (HTTP 403)')
ok(/tg_op = 'INSERT'/.test(sql), 'a member or visitor INSERT is refused')

/* ── 2. The allowlist ───────────────────────────────────────────────────── */

const listMatch = sql.match(/member_writable constant text\[\] := array\[([\s\S]*?)\];/)
ok(!!listMatch, 'the member_writable list can be read')
const allowed = new Set([...(listMatch?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]))
ok(allowed.size >= 5 && allowed.size <= 15, 'the list has a plausible size (anti-vacuous)', `${allowed.size}`)

const MUST_BE_PROTECTED = [
  'status', 'is_beta', 'email', 'nutrition_block_code', 'health_screen', 'stripe_customer_id',
  'is_internal', 'auth_id', 'id', 'name', 'daily_cal_target', 'protein_target', 'carb_target',
  'fat_target', 'custom_cal_target', 'food_prefs_recorded_by',
]
for (const col of MUST_BE_PROTECTED) ok(!allowed.has(col), `${col} is protected`)

/* ── 3. Browser writes use only listed columns ──────────────────────────── */

/** Files a member's session can never run. Each with the reason, and each
    reason is checked below rather than taken on trust. */
const TRAINER_ONLY: Record<string, string> = {
  'lib/admin.ts':
    'the coach portal data layer: imported from app/luffy and components/admin, which middleware limits to app_metadata.role = trainer',
}
const SERVER_ONLY: Record<string, string> = {
  'lib/nutrition-evaluate.ts':
    'takes the service-role client as a parameter; called from /api/admin/nutrition-adjustment and the nutrition-review cron',
}

const files: string[] = []
const walk = (d: string) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name)
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue
      walk(p)
    } else if (/\.(ts|tsx)$/.test(e.name)) files.push(p.replace(/\\/g, '/'))
  }
}
for (const d of ['app', 'components', 'lib']) walk(d)

/** Top-level keys of the object literal starting at src[start] === '{'. */
function objectKeys(src: string, start: number): string[] | null {
  let depth = 0
  let seg = ''
  const segs: string[] = []
  let quote: string | null = null
  for (let i = start; i < src.length; i++) {
    const c = src[i]
    if (quote) {
      if (c === '\\') { i++; continue }
      if (c === quote) quote = null
      if (depth === 1) seg += ' '
      continue
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 1; continue }
    if ('{[('.includes(c)) { depth++; if (depth === 1) continue }
    if ('}])'.includes(c)) {
      depth--
      if (depth === 0) { segs.push(seg); return segs.map((s) => s.trim()).filter(Boolean).map((s) => (s.match(/^([A-Za-z_$][\w$]*)/) ?? [])[1] ?? '?') }
    }
    if (depth === 1 && c === ',') { segs.push(seg); seg = ''; continue }
    if (depth === 1) seg += c
  }
  return null
}

/* The write must be the call chained straight onto from('users'), allowing
   only whitespace and comments between. This codebase has no semicolons, so
   "anything up to the next ;" would wander into the next statement. */
const WRITE = /from\(\s*['"]users['"]\s*\)((?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*)\.(update|upsert|insert)\(\s*/g
const sites: string[] = []
for (const f of files) {
  if (f.startsWith('app/api/')) continue // server routes; writes there use the service role
  const src = readFileSync(f, 'utf8')
  if (/createAdminClient/.test(src)) continue // server-only module on the service role
  if (Object.prototype.hasOwnProperty.call(TRAINER_ONLY, f)) continue
  if (Object.prototype.hasOwnProperty.call(SERVER_ONLY, f)) continue
  for (const m of src.matchAll(WRITE)) {
    const line = src.slice(0, m.index).split('\n').length
    const at = (m.index ?? 0) + m[0].length
    const where = `${f}:${line}`
    sites.push(where)
    if (m[2] !== 'update') {
      ok(false, `${where} ${m[2]}s into users from the browser, which the trigger refuses`)
      continue
    }
    if (src[at] !== '{') {
      ok(false, `${where} updates users with a value this check cannot read; use an object literal`)
      continue
    }
    const keys = objectKeys(src, at)
    if (!keys) { ok(false, `${where} could not be parsed`); continue }
    const bad = keys.filter((k) => !allowed.has(k))
    ok(bad.length === 0, `${where} writes only member-writable columns (${keys.join(', ')})`, `not in member_writable: ${bad.join(', ')}`)
  }
}
ok(sites.length >= 3, 'browser writes to users were found to check (anti-vacuous)', `${sites.length}`)

/* The trainer-only exemption holds only while a member page never imports it. */
const memberPages = files.filter(
  (f) => f.startsWith('app/studio/') || f.startsWith('components/studio/') || f.startsWith('app/(site)/'),
)
const leaks = memberPages.filter((f) => /from ['"]@\/lib\/admin['"]/.test(readFileSync(f, 'utf8')))
ok(memberPages.length >= 20, 'member pages were found to check (anti-vacuous)', `${memberPages.length}`)
ok(leaks.length === 0, 'no member page imports the trainer-only lib/admin', leaks.join(', '))
const importsModule = (src: string, file: string) => {
  const mod = file.replace(/\.tsx?$/, '').replace(/^/, '@/')
  return new RegExp(`from ['"]${mod.replace(/[/.]/g, '\\$&')}['"]`).test(src)
}
for (const key of Object.keys(SERVER_ONLY)) {
  const clientImporters = files.filter((f) => {
    const src = readFileSync(f, 'utf8')
    return importsModule(src, key) && (/^['"]use client['"]/m.test(src) || /^(app\/(studio|luffy|\(site\))|components)\//.test(f))
  })
  ok(clientImporters.length === 0, `the server-only "${key}" is not imported by browser code`, clientImporters.join(', '))
}
for (const key of [...Object.keys(TRAINER_ONLY), ...Object.keys(SERVER_ONLY)]) {
  ok(files.includes(key), `the exemption "${key}" is a real file`)
}

console.log(failed === 0 ? '\nAll checks passed.\n' : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
