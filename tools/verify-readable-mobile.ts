/* IS IT ACTUALLY READABLE AND TAPPABLE ON A PHONE
 *
 * The brief asks for "readable body text of 16px or larger and interactive
 * touch targets of at least 44px". Both halves had been answered for the
 * obvious cases and missed for the ordinary ones.
 *
 * BODY TEXT. The type scale is named after the JOB a size does: body is 17px,
 * label is 15px for "secondary lines, nav", caption is 13px for "units,
 * timestamps". That is a good scale, and it was being used to set SENTENCES.
 * Sixty-nine of them: "Anthony is a certified personal trainer, not a
 * dietitian" at 15px, the bodyweight warning on the weight box at 13px,
 * "Macro values are estimates" at 13px. A label can be 15px because you
 * recognise it rather than read it. A sentence has to be read.
 *
 * So the rule here is not "no small text" — the scale needs its small sizes.
 * It is: text that reads as writing is set at body size.
 *
 * TOUCH TARGETS. The button sweep (phases 3645440 through 83d0a6a) left the
 * typing boxes untouched: 67 of them, and a static count said 57 had no
 * height floor. MEASURED at 375px, 11 of the 39 distinct shapes were actually
 * under 44px and the rest were already fine — because an input's height comes
 * from its padding plus its line-height, which no class states. Class names
 * cannot predict height; that lesson is now in this file as a floor you can
 * check instead.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-readable-mobile.ts
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}

/* Comments blanked, never removed, so line numbers still point where they
   should. A comment quoting a class is not that class being used, and this
   codebase has caught itself on that three times. */
const blank = (m: string) => m.replace(/[^\n]/g, ' ')
const stripComments = (src: string) =>
  src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/^\s*\/\/.*$/gm, blank)

const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = join(d, e.name)
    return e.isDirectory() ? walk(p) : e.name.endsWith('.tsx') ? [p] : []
  })
const FILES = [...walk('app/studio'), ...walk('components/studio')]

/* Walk to the end of a tag honouring braces and quotes. A plain search for
   `>` stops at the one inside `onChange={(e) => ...}`. */
const tagEnd = (s: string, i: number): number => {
  let depth = 0
  let quote: string | null = null
  for (; i < s.length; i++) {
    const c = s[i]
    if (quote) { if (c === quote && s[i - 1] !== '\\') quote = null; continue }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue }
    if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && depth === 0) return i
  }
  return -1
}

/* Text a client READS rather than recognises. Six words, or a full stop with
   something after it. "WORKOUT IN PROGRESS" is three words and a label; "Found
   a bug or have a suggestion? Tell us." is writing. */
const isSentence = (t: string): boolean => {
  const c = t.replace(/\s+/g, ' ').trim()
  if (c.length < 16) return false
  const words = c.split(' ').filter((w) => /[a-z]/i.test(w)).length
  return words >= 6 || /\.\s+\S/.test(c)
}

console.log('\nSENTENCES ARE SET AT BODY SIZE\n')

type Hit = { where: string; size: string; text: string }
const prose: Hit[] = []
let proseAtBody = 0
for (const f of FILES) {
  const src = stripComments(readFileSync(f, 'utf8').replace(/\r\n/g, '\n'))
  for (const m of src.matchAll(/className="([^"]*\btext-(label|caption|badge|body)\b[^"]*)"([^>]*)>([^<>{}]*)/g)) {
    let text = m[4]
    if (text.trim() === '') {
      const nxt = src.slice((m.index ?? 0) + m[0].length).match(/^\s*([^<>{}]{3,400})/)
      if (nxt) text = nxt[1]
    }
    if (!isSentence(text)) continue
    /* An uppercase tracked label is never prose, however long. */
    if (/\buppercase\b/.test(m[1])) continue
    if (m[2] === 'body') { proseAtBody++; continue }
    prose.push({
      where: `${f.replace(/\\/g, '/')}:${src.slice(0, m.index ?? 0).split('\n').length}`,
      size: m[2],
      text: text.replace(/\s+/g, ' ').trim().slice(0, 60),
    })
  }
}
/* Anti-vacuous: there has to BE prose for the rule to mean anything. If the
   matcher stops matching, this fails instead of passing on an empty set. */
ok(proseAtBody >= 40, 'there are sentences on these screens to check', `${proseAtBody} at body size`)
ok(
  prose.length === 0,
  'no sentence is set at label, caption or badge size',
  prose.slice(0, 4).map((h) => `${h.where} (${h.size}) "${h.text}"`).join(' | '),
)

console.log('\nEVERY TYPING BOX IS AT LEAST A TAP TALL\n')

const floored = (cls: string): boolean => {
  if (/\b(h-tap|h-taplg|min-h-tap|min-h-taplg|h-full)\b/.test(cls)) return true
  /* An arbitrary pixel height counts when it is actually tall enough: a
     textarea written as min-h-[84px] is floored, it just doesn't say so in
     the token. */
  const arb = cls.match(/\b(?:min-)?h-\[(\d+(?:\.\d+)?)px\]/)
  if (arb != null && Number(arb[1]) >= 44) return true
  const h = cls.match(/\bh-(\d+(?:\.\d+)?)\b/)
  return h != null && Number(h[1]) >= 11
}

type Box = { where: string; tag: string; cls: string }
const boxes: Box[] = []
const hidden: Box[] = []
const pickers: Box[] = []
for (const f of FILES) {
  const raw = readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
  const src = stripComments(raw)
  /* A class constant declared in this file, so className={inputCls} resolves.
     Without this the progress screen's own inputs read as unfloored: the floor
     is in the constant, not at the tag. */
  const vars: Record<string, string> = {}
  for (const m of src.matchAll(/const\s+(\w*(?:[Cc]ls|[Cc]lass)\w*)\s*=\s*(?:'([^']*)'|"([^"]*)"|`([^`]*)`)/g))
    vars[m[1]] = m[2] || m[3] || m[4] || ''
  for (const m of src.matchAll(/<(input|textarea|select)\b/g)) {
    const start = m.index ?? 0
    const end = tagEnd(src, start)
    if (end < 0) continue
    const tag = src.slice(start, end)
    const cm = tag.match(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{([^}]*)\})/)
    let cls = ''
    if (cm) {
      if (cm[1]) cls = cm[1]
      else if (cm[2]) {
        /* A template literal: resolve any ${someCls} against this file's own
           class constants before judging it, or a floor that lives in the
           constant reads as no floor at all. */
        cls = cm[2].replace(/\$\{\s*([A-Za-z_]\w*)\s*\}/g, (whole, id) => vars[id] ?? whole)
      }
      else if (cm[3]) {
        const expr = cm[3]
        const lits = Array.from(expr.matchAll(/'([^']*)'|`([^`]*)`|"([^"]*)"/g)).map((x) => x[1] || x[2] || x[3]).join(' ')
        const ids = Array.from(expr.matchAll(/\b([A-Za-z_]\w*)\b/g)).map((x) => x[1]).filter((id) => vars[id]).map((id) => vars[id]).join(' ')
        cls = `${ids} ${lits}`.trim()
      }
    }
    cls = cls.replace(/\$\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim()
    const box: Box = { where: `${f.replace(/\\/g, '/')}:${src.slice(0, start).split('\n').length}`, tag: m[1], cls }
    if (/\bhidden\b|\bsr-only\b/.test(cls) || /type="file"/.test(tag)) { hidden.push(box); continue }
    /* A checkbox or radio is not sized by its own class and is never the tap
       target: the <label> around it is, and those carry their own padding.
       Growing the box itself to 44px would draw a giant tick. */
    if (/type="(checkbox|radio)"/.test(tag)) { pickers.push(box); continue }
    boxes.push(box)
  }
}

ok(boxes.length >= 55, 'there are typing boxes to check', `${boxes.length} visible, ${hidden.length} hidden, ${pickers.length} checkboxes`)
const short = boxes.filter((b) => !floored(b.cls))
ok(
  short.length === 0,
  'every visible typing box carries a height floor',
  short.slice(0, 6).map((b) => `${b.where} (${b.tag})`).join(', '),
)

/* Every checkbox sits inside a padded label row, which is the real target. */
for (const p of pickers) {
  const [file, line] = p.where.split(':')
  const lines = stripComments(readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).split('\n')
  const before = lines.slice(Math.max(0, Number(line) - 8), Number(line)).join(' ')
  ok(/<label/.test(before) && /\bp-[\d.]+|\bpy-[\d.]+/.test(before), `the row around ${p.where} is the tap target, and it is padded`)
}

console.log('\nNOTHING IS TYPED INTO AT UNDER 16px\n')
/* 17px body, 16px base. A typing box set at label (15) or caption (13) is text
   you have to lean in to read while entering a number between sets. */
const smallFont = boxes.filter((b) => /\btext-(label|caption|badge|2xs|xs)\b/.test(b.cls))
ok(
  smallFont.length === 0,
  'no typing box is set below 16px',
  smallFont.slice(0, 5).map((b) => b.where).join(', '),
)

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
