/* NOTHING PUBLIC TAKES AN UNBOUNDED REQUEST BODY
 *
 * Six endpoints accepted a JSON body with no authentication -- /api/apply,
 * /api/newsletter, /api/lookup-food, /api/lookup-barcode and the two
 * blueprint routes -- and every one called request.json() on whatever
 * arrived. Nothing in the codebase capped a request body anywhere, and 24 of
 * the 25 JSON-accepting routes had no ceiling of any kind.
 *
 * /api/apply is the sharp end: the schema had a .min() on every field and a
 * .max() on none, equipment was an unbounded array of unbounded strings, the
 * form has no maxLength on any input, and the installed zod carries
 * GHSA-mrhx-c7xc-m3w5 -- memory exhaustion while validating oversized
 * constrained collections. The route rate-limits, but that counts rows in
 * `applications` and needs the parsed email, so the limiter never saw an
 * oversized request.
 *
 * This EXERCISES readJsonBody rather than reading it. A size cap is behaviour,
 * and a grep cannot tell a cap that works from one that is merely written
 * down -- which is the mistake this suite has now made twice.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-request-limits.ts
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { readJsonBody, MAX_BODY_BYTES } from '../lib/request-body.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}
const blank = (m: string) => m.replace(/[^\n]/g, ' ')
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/^\s*\/\/.*$/gm, blank)

console.log('\nTHE CAP ACTUALLY REFUSES AN OVERSIZED BODY\n')

ok(MAX_BODY_BYTES > 1024 && MAX_BODY_BYTES <= 256 * 1024, 'the cap is a sane size', `${MAX_BODY_BYTES} bytes`)

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request('https://ajmfit.com/api/apply', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  })

{
  const small = JSON.stringify({ hello: 'world' })
  const r = await readJsonBody(post(small))
  ok(r.ok, 'a small valid body is accepted')
  ok(r.ok && JSON.stringify(r.json) === small, 'and comes back parsed')
}
{
  const r = await readJsonBody(post('{ not json'))
  ok(!r.ok, 'malformed JSON is refused')
  ok(!r.ok && r.status === 400, 'with 400, not 500', !r.ok ? String(r.status) : '')
}
{
  /* One field, one byte over. */
  const huge = JSON.stringify({ goals: 'x'.repeat(MAX_BODY_BYTES) })
  ok(huge.length > MAX_BODY_BYTES, 'the oversized fixture really is oversized', `${huge.length} bytes`)
  const r = await readJsonBody(post(huge))
  ok(!r.ok, 'an oversized body is refused')
  ok(!r.ok && r.status === 413, 'with 413 Payload Too Large', !r.ok ? String(r.status) : '')
}
{
  /* The header is a claim by the caller. If it lies, the running total has to
     be what decides -- otherwise the cap is advisory. */
  const huge = JSON.stringify({ goals: 'x'.repeat(MAX_BODY_BYTES) })
  const r = await readJsonBody(post(huge, { 'content-length': '12' }))
  ok(!r.ok && r.status === 413, 'a body that UNDERSTATES its content-length is still refused')
}
{
  /* And an honest header is turned away without reading anything. */
  const r = await readJsonBody(post('{}', { 'content-length': String(MAX_BODY_BYTES * 10) }))
  ok(!r.ok && r.status === 413, 'an oversized content-length is refused up front')
}
{
  /* Exactly at the limit must pass: an off-by-one here rejects real forms. */
  const pad = MAX_BODY_BYTES - JSON.stringify({ goals: '' }).length
  const exact = JSON.stringify({ goals: 'x'.repeat(pad) })
  ok(exact.length === MAX_BODY_BYTES, 'the at-the-limit fixture is exactly at the limit', `${exact.length}`)
  const r = await readJsonBody(post(exact))
  ok(r.ok, 'a body exactly at the limit is accepted')
}

console.log('\nAND EVERY PUBLIC JSON ROUTE GOES THROUGH IT\n')

const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(d, e.name)
    return e.isDirectory() ? walk(p) : e.name === 'route.ts' ? [p] : []
  })
const routes = walk('app/api')
ok(routes.length > 15, 'there are API routes to check', `${routes.length}`)

const publicJson: string[] = []
for (const f of routes) {
  const src = stripComments(readFileSync(f, 'utf8'))
  if (!/export async function (POST|PUT|PATCH)/.test(src)) continue
  if (!/\.json\(\)|readJsonBody/.test(src)) continue
  const guarded = /requireAdmin|requireTrainer|requireUser|getUser\(|CRON_SECRET|authorization/i.test(src)
  if (!guarded) publicJson.push(f)
}
ok(publicJson.length >= 5, 'and public ones among them (anti-vacuous)', `${publicJson.length}`)
for (const f of publicJson) {
  const src = stripComments(readFileSync(f, 'utf8'))
  const name = f.replace(/\\/g, '/').replace('app/api/', '').replace('/route.ts', '')
  ok(src.includes('readJsonBody'), `${name} reads a bounded body`)
  ok(!/await (req|request)\.json\(\)/.test(src), `${name} does not read the raw body as well`)
}

console.log('\nAND THE PUBLIC FORM HAS CEILINGS, NOT JUST FLOORS\n')

const apply = stripComments(readFileSync('app/api/apply/route.ts', 'utf8'))
const schema = apply.slice(apply.indexOf('const bodySchema'), apply.indexOf('})', apply.indexOf('const bodySchema')))
ok(schema.length > 100, 'the apply schema was found (anti-vacuous)')
const fields = Array.from(schema.matchAll(/^\s*(\w+): (z\.[^,]+),$/gm)).map((m) => ({ name: m[1], def: m[2] }))
ok(fields.length >= 8, 'with fields to check', `${fields.length}`)
/* An array needs TWO ceilings: how many items, and how big each one is.
   Checking the field for any .max( at all passed z.array(z.string().max(80))
   with no length bound, because the item's ceiling satisfied it -- an
   unbounded list of short strings is still an unbounded list. So the array's
   own bound is read from AFTER its closing paren. */
const outsideArray = (def: string): string => {
  const at = def.indexOf('z.array(')
  if (at < 0) return def
  let depth = 0
  for (let i = at + 'z.array'.length; i < def.length; i++) {
    if (def[i] === '(') depth++
    else if (def[i] === ')') { depth--; if (depth === 0) return def.slice(i + 1) }
  }
  return ''
}
for (const f of fields) {
  /* enums are already closed sets; everything else needs an upper bound. */
  if (/z\.enum\(/.test(f.def)) { ok(true, `${f.name} is an enum, already bounded`); continue }
  const isArray = f.def.includes('z.array(')
  const ceiling = isArray ? outsideArray(f.def) : f.def
  ok(/\.max\(/.test(ceiling), `${f.name} has a ceiling${isArray ? ' on how many it accepts' : ''}`, f.def)
}
const equipment = fields.find((f) => f.name === 'equipment')
ok(!!equipment && /z\.array\(z\.string\(\)\.max\(/.test(equipment.def), 'and the array bounds its items too, not only its length')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
