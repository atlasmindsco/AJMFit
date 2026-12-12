/* THE LOGO, AND WHETHER IT SURVIVES A PHONE SCREEN
 *
 * Measured on the live site, 12 December 2026: the navbar logo was handed 64
 * physical pixels into a box that needs 168 on a 3x phone. Sharpness 0.38 --
 * a third of the pixels, upscaled, visibly soft. Every logo on the site had
 * the same shape of fault, because each <Image> declared a width equal to
 * its on-screen size. Next builds its srcset from that declared width, so
 * the largest file it ever generated was 2x. Nobody had done anything wrong
 * in CSS; the pictures were simply never made big enough to exist.
 *
 * TWO RULES, both of which were being broken:
 *
 * 1. DECLARED AT LEAST 3x. Phones run at 3x. A declared width equal to the
 *    CSS size caps the generated file at 2x and there is no way to recover
 *    it in the browser. Declaring more costs nothing: the CSS class still
 *    fixes the on-screen size, and a 1x screen still fetches the small file.
 *
 * 2. THE DECLARED SHAPE MUST BE THE FILE'S SHAPE. app/studio/programs
 *    declared 192x64 for AJMfit-logo.png, which is 520x346 -- a 3:1 box for
 *    a 1.5:1 picture. object-contain then letterboxed the logo inside a box
 *    twice as wide as the artwork, so it rendered at half the size intended
 *    with empty space either side. Nothing looked broken; it just looked
 *    small. A ratio check catches that; a sharpness check alone does not.
 *
 * What this cannot do is judge sharpness by eye, and it does not claim to.
 * Where a class sizes an image from its parent (w-full h-full) the on-screen
 * size is not in the file, and those are reported as unchecked rather than
 * quietly passed.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-logo-sharpness.ts
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

/* PNG puts width and height as big-endian 32-bit ints at bytes 16 and 20. */
const pngSize = (file: string): { w: number; h: number } => {
  const b = readFileSync(file)
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }
}

const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === '.next' || e === '.git') continue
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.tsx')) out.push(p.replace(/\\/g, '/'))
  }
  return out
}

/* Tailwind's scale is 4px per step, so w-14 is 56px. */
const cssPx = (cls: string, axis: 'w' | 'h'): number | null => {
  const m = cls.match(new RegExp(`(?:^|\\s)${axis}-(\\d+)(?:\\s|$)`))
  return m ? Number(m[1]) * 4 : null
}

const MIN_DPR = 3

const files = [...walk('components'), ...walk('app')]
const imgRe = /<Image\b[^>]*?src="(\/[A-Za-z0-9-]*(?:AJMfit|ajmfit)[A-Za-z0-9-]*\.png)"[^>]*?>/gs

type Spot = { file: string; line: number; src: string; w: number; h: number; cls: string }
const spots: Spot[] = []

for (const f of files) {
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(imgRe)) {
    const tag = m[0]
    const w = tag.match(/width=\{(\d+)\}/)
    const h = tag.match(/height=\{(\d+)\}/)
    const cls = tag.match(/className="([^"]*)"/)
    if (!w || !h) continue
    spots.push({
      file: f,
      line: src.slice(0, m.index).split('\n').length,
      src: m[1],
      w: Number(w[1]),
      h: Number(h[1]),
      cls: cls ? cls[1] : '',
    })
  }
}

ok(spots.length > 0, 'the logo is used somewhere', `${spots.length} places`)

let unchecked = 0
for (const s of spots) {
  const asset = join('public', s.src.slice(1))
  if (!existsSync(asset)) {
    ok(false, `${s.file}:${s.line} points at a file that exists`, s.src)
    continue
  }
  const real = pngSize(asset)

  /* RULE 2: declared shape must be the file's shape, within 2%. */
  const declared = s.w / s.h
  const actual = real.w / real.h
  ok(
    Math.abs(declared - actual) / actual < 0.02,
    `${s.file}:${s.line} declares the shape the file actually is`,
    Math.abs(declared - actual) / actual >= 0.02
      ? `declared ${s.w}x${s.h} (${declared.toFixed(2)}:1) but ${s.src} is ${real.w}x${real.h} (${actual.toFixed(2)}:1) — object-contain will letterbox it`
      : '',
  )

  /* RULE 1: at least 3x, where the class says how big it renders. */
  const onScreen = cssPx(s.cls, 'w') ?? cssPx(s.cls, 'h')
  if (onScreen === null) {
    unchecked++
    continue
  }
  const axis = cssPx(s.cls, 'w') !== null ? s.w : s.h
  ok(
    axis >= onScreen * MIN_DPR,
    `${s.file}:${s.line} is made big enough for a phone`,
    axis < onScreen * MIN_DPR
      ? `renders at ${onScreen}px, so a 3x phone needs ${onScreen * MIN_DPR}; only ${axis} is declared, giving ${(axis / (onScreen * MIN_DPR)).toFixed(2)} of the pixels`
      : '',
  )
}

console.log(
  `\n(${spots.length} logo images; ${unchecked} sized by their parent, so their on-screen size is not in the file and is not checked here)`,
)
console.log(failed === 0 ? '\nAll logo checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`)
process.exit(failed === 0 ? 0 : 1)
