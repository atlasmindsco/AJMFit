/**
 * Can the words be read.
 *
 * A client said some of the text was hard to see. The first fix raised the
 * font sizes — 2xs from 11 to 12, xs from 13 to 14, then a whole role scale
 * with a 13px floor — and it helped and did not finish the job, because half
 * the problem was never the size. A colour picked for a button and then used
 * as a caption is short of contrast at any size, and no amount of enlarging
 * repairs it.
 *
 * This checks the pairings the product actually uses, at the sizes it
 * actually sets them, against WCAG 2.1 AA. Two things make it worth having
 * rather than an afterthought:
 *
 *   - It measures the BLEND for translucent text. Most of the studio's text
 *     is white at an alpha over a near-black, and "white at 50%" has no
 *     ratio of its own.
 *   - It uses WCAG's real definition of large text (24px, or 18.66px bold),
 *     not the one people assume. A 13px uppercase label in an extra-bold
 *     weight looks substantial and is small text, so it owes the full 4.5:1.
 *     Several of this app's labels are exactly that, and they are the ones
 *     that were failing.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { judge, over, ratio, isLargeText, parseHex, luminance } from '@/lib/contrast'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

/* The surfaces text sits on. Three dark ones in the client studio and the
   trainer portal; two light ones on the marketing site. */
const BASE = '#111111'
const RAISED = '#1C1C1C'
const OVERLAY = '#1A1A1A'
const WHITE = '#FFFFFF'
const OFFWHITE = '#F4F6F9'

const BLUE = '#1A7BFF'
const BLUEFILL = '#0F5FE0'
const BLUEFILLHOVER = '#0B4CB8'
const BLUEINK = '#4D9AFF'
const ORANGE = '#F76B16'
const GOLD = '#D4AF37'
const SUCCESS = '#22C55E'
const WARNING = '#F59E0B'
const DANGER = '#EF4444'
const NAVY = '#1B2D50'

console.log('THE ARITHMETIC ITSELF\n')
/* Pinned against values anybody can check against a published calculator,
   because every assertion below is only as good as this. */
ok(ratio('#000000', '#FFFFFF') === 21, 'black on white is 21:1', String(ratio('#000000', '#FFFFFF')))
ok(ratio('#FFFFFF', '#FFFFFF') === 1, 'a colour on itself is 1:1')
ok(Math.abs(ratio('#777777', '#FFFFFF')! - 4.48) < 0.01, 'mid grey on white is 4.48:1', ratio('#777777', '#FFFFFF')!.toFixed(2))
ok(luminance('#FFFFFF') === 1, 'white has luminance 1')
ok(luminance('#000000') === 0, 'black has luminance 0')
ok(parseHex('#abc') !== null && parseHex('#AABBCC')!.r === parseHex('#abc')!.r, 'three-digit hex expands')
ok(parseHex('nonsense') === null && ratio('nonsense', '#fff') === null, 'and junk returns null rather than a number')

console.log('\nWCAG LARGE TEXT IS SMALLER THAN PEOPLE THINK\n')
ok(isLargeText(24, false), '24px regular is large')
ok(isLargeText(19, true), '19px bold is large')
ok(!isLargeText(18, true), 'but 18px bold is not', 'the line is 18.66')
ok(!isLargeText(17, false), 'body text is not large')
ok(!isLargeText(13, true), 'and a 13px bold uppercase label is small text, however heavy it looks')

console.log('\nTHE INK SCALE, WHICH IS MOST OF THE TEXT IN THE PRODUCT\n')
/* The four tiers from app/globals.css, measured as the blend that actually
   reaches the eye. ink-4 is the floor and is used for captions at 13px, so
   it is checked at 13px — the hardest case it is put to. */
for (const [name, alpha] of [['ink', 0.95], ['ink-2', 0.78], ['ink-3', 0.62], ['ink-4', 0.5]] as Array<[string, number]>) {
  for (const [sname, surface] of [['base', BASE], ['raised', RAISED], ['overlay', OVERLAY]] as Array<[string, string]>) {
    const blend = over(WHITE, alpha, surface)!
    const v = judge(blend, surface, 13, true)!
    ok(v.level !== 'fail', `${name} on ${sname} at 13px`, `${v.ratio}:1 ${v.level}`)
  }
}

console.log('\nTHE COLOUR THAT WAS ACTUALLY FAILING\n')
/* This is the finding, and it is narrower than it first looked — which is the
   argument for measuring rather than eyeballing.
   Brand blue as small text clears AA on the darkest surface, #111, by a
   whisker (4.78:1), and fails on BOTH of the raised ones (4.32 and 4.41). The
   studio's cards are raised surfaces, so nearly every blue caption, "Today"
   eyebrow and blue link in the client app sat on one of the two that fail. A
   colour that is only legible on one of three surfaces is not a text colour,
   so the swap is to brand-blueink everywhere rather than per-surface
   cherry-picking nobody could maintain. */
ok(judge(BLUE, BASE, 13, true)!.level !== 'fail', 'brand-blue scrapes AA on #111', `${judge(BLUE, BASE, 13, true)!.ratio}:1 — and only there`)
for (const [sname, surface] of [['raised #1C1C1C', RAISED], ['overlay #1A1A1A', OVERLAY]] as Array<[string, string]>) {
  const bad = judge(BLUE, surface, 13, true)!
  ok(bad.level === 'fail', `brand-blue as small text on ${sname} fails, as documented`, `${bad.ratio}:1`)
}
for (const [sname, surface] of [['base', BASE], ['raised', RAISED], ['overlay', OVERLAY]] as Array<[string, string]>) {
  const good = judge(BLUEINK, surface, 13, true)!
  ok(good.level !== 'fail', `brand-blueink clears it on ${sname}`, `${good.ratio}:1 ${good.level}`)
}

console.log('\nTHE PRIMARY BUTTON\n')
/* WHITE ON THE BRAND BLUE WAS 3.95:1, on the most-clicked element in the
   product — Start, Log Set, Save, Share, the marketing CTA. At the sizes it
   is actually set in, it passed only on a technicality:

     16px bold (`text-base`, the Start button)  → small text, needs 4.5 → FAILED
     20px bold (`text-heading`, Share and Done) → large text, needs 3.0 → passed

   The same button component was compliant or not depending on which size
   class somebody had given it, which nobody can be expected to track.
   Fixed by giving the fill its own token at #0F5FE0 rather than by
   recolouring the brand: `blue` is unchanged and still does everything else
   it did. The separation is the point — a colour can be perfectly good as a
   tint, a border and a graphic while being unusable under white text, and
   one token cannot be both. */
ok(judge(WHITE, BLUE, 16, true)!.level === 'fail', 'white on brand-blue at 16px bold fails AA, which is why it is no longer a fill', `${judge(WHITE, BLUE, 16, true)!.ratio}:1 — needs 4.5`)
ok(judge(WHITE, BLUEFILL, 16, true)!.level !== 'fail', 'white on brand-bluefill, the colour buttons use now', `${judge(WHITE, BLUEFILL, 16, true)!.ratio}:1`)
ok(judge(WHITE, BLUEFILLHOVER, 16, true)!.level !== 'fail', 'and on its hover', `${judge(WHITE, BLUEFILLHOVER, 16, true)!.ratio}:1`)
/* A dot, a progress bar or an icon circle keeps the brand blue: a graphic
   that carries meaning owes 3:1, not 4.5:1, and it clears that comfortably
   against both studio surfaces. Only text on a fill was ever the problem. */
ok(ratio(BLUE, BASE)! >= 3, 'the brand blue stays fine as a graphic on #111', `${ratio(BLUE, BASE)!.toFixed(2)}:1 — needs 3.0`)
ok(ratio(BLUE, RAISED)! >= 3, 'and on #1C1C1C', `${ratio(BLUE, RAISED)!.toFixed(2)}:1`)

console.log('\nAND THE FOCUS INDICATOR, WHICH KEYBOARD USERS NAVIGATE BY\n')
/* Every input in the app cancels the global focus ring with
   `focus:outline-none` and substitutes a border colour. That is a legitimate
   pattern and it was being done with brand-blue at 50% opacity, which lands
   at 1.92:1 against the field it outlines — a focus indicator owes 3:1, so
   the thing telling a keyboard user where they are was effectively invisible.
   Measured as the blend, because both the border and the field are
   translucent whites over the card. */
const FIELD = over(WHITE, 0.04, RAISED)!
const RESTING = over(WHITE, 0.08, FIELD)!
const OLDFOCUS = over(BLUE, 0.5, FIELD)!
ok(ratio(OLDFOCUS, FIELD)! < 3, 'the old focus border was under 3:1, as documented', `${ratio(OLDFOCUS, FIELD)!.toFixed(2)}:1`)
ok(ratio(BLUEINK, FIELD)! >= 3, 'brand-blueink at full strength clears it', `${ratio(BLUEINK, FIELD)!.toFixed(2)}:1`)
ok(ratio(BLUEINK, RESTING)! >= 3, 'and is distinguishable from the resting border, not just from the field', `${ratio(BLUEINK, RESTING)!.toFixed(2)}:1`)

console.log('\nTHE SEMANTIC COLOURS, AS TEXT ON THE STUDIO SURFACES\n')
for (const [name, hex] of [
  ['state-success', SUCCESS],
  ['state-warning', WARNING],
  ['brand-gold', GOLD],
  ['state-danger', DANGER],
  ['brand-orange', ORANGE],
  ['brand-blueink', BLUEINK],
] as Array<[string, string]>) {
  for (const [sname, surface] of [['base', BASE], ['raised', RAISED]] as Array<[string, string]>) {
    const v = judge(hex, surface, 13, true)!
    ok(v.level !== 'fail', `${name} on ${sname} at 13px`, `${v.ratio}:1 ${v.level}`)
  }
}

console.log('\nAND AS A FILL WITH DARK TEXT ON TOP\n')
/* The PR bar and the share card's achievement row are gold with the near-black
   background colour written on them, which is the one place this product puts
   dark text on a bright fill. */
ok(judge(BASE, GOLD, 20, true)!.level !== 'fail', 'surface-base on the gold PR bar', `${judge(BASE, GOLD, 20, true)!.ratio}:1`)
ok(judge('#0C0F14', GOLD, 50, true)!.level !== 'fail', 'and on the share card, which uses its own near-black', `${judge('#0C0F14', GOLD, 50, true)!.ratio}:1`)
/* And the one that was genuinely invisible. The week list marks a finished day
   with a tick inside a solid green circle, and the tick was white: 2.28:1,
   under even the 3:1 that WCAG asks of a graphic carrying meaning — and that
   tick is the only thing on the row saying the day is done. It is now the
   near-black, at 8.29:1. Nobody would have caught this looking at it; on a
   bright screen a white tick on #22C55E looks crisp. */
ok(judge(WHITE, SUCCESS, 13, true)!.level === 'fail', 'white on solid green fails, which is why the tick is not white', `${judge(WHITE, SUCCESS, 13, true)!.ratio}:1`)
ok(judge(BASE, SUCCESS, 13, true)!.level !== 'fail', 'and the dark tick clears it', `${judge(BASE, SUCCESS, 13, true)!.ratio}:1`)

console.log('\nTHE INTENSITY TECHNIQUES ARE A CATEGORICAL SCALE\n')
/* Three choices of equal standing, where colour's only job is to tell them
   apart. They were stock red-500, purple-500 and amber-500 written inline,
   which is how two of the three came to be the exact values this product uses
   for danger and warning. They are declared as their own scale now so the
   collision is in the palette rather than in three string literals.
   The collision itself is not fixed here and is in the report — recolouring a
   badge a client recognises is a product decision, not a tidy-up. */
const T_DROP = '#22D3EE'
const T_RESTPAUSE = '#C084FC'
const T_PARTIAL = '#F472B6'
for (const [name, hex] of [['drop', T_DROP], ['restpause', T_RESTPAUSE], ['partial', T_PARTIAL]] as Array<[string, string]>) {
  for (const [sname, surface] of [['base', BASE], ['raised', RAISED]] as Array<[string, string]>) {
    const v = judge(hex, surface, 13, true)!
    ok(v.level !== 'fail', `technique-${name} on ${sname} at 13px`, `${v.ratio}:1 ${v.level}`)
  }
}
/* Stated as assertions so nobody has to take the comment's word for it, and so
   that the day somebody recolours one of them this check turns red and sends
   them to the note above. */
/* The collision is gone, and this is what keeps it gone. Drop set used to be
   #EF4444 and partials #F59E0B — the danger and warning values to the digit,
   so a drop-set badge was drawn in the colour of a failed save. */
const SEMANTIC = [['state-danger', DANGER], ['state-warning', WARNING], ['state-success', SUCCESS], ['brand-gold', GOLD], ['brand-blue', BLUE]] as Array<[string, string]>
for (const [tname, thex] of [['drop', T_DROP], ['restpause', T_RESTPAUSE], ['partial', T_PARTIAL]] as Array<[string, string]>) {
  const clash = SEMANTIC.find(([, shex]) => shex.toLowerCase() === thex.toLowerCase())
  ok(!clash, `technique-${tname} is nobody else's colour`, clash ? `IDENTICAL to ${clash[0]}` : thex)
}
/* And distinct from each other, which is the only thing a categorical scale
   is actually for. */
ok(new Set([T_DROP, T_RESTPAUSE, T_PARTIAL]).size === 3, 'and the three are distinct from each other')

console.log('\nTHE SHARE CARD, WHICH IS THE ONE IMAGE THAT LEAVES THE PRODUCT\n')
/* It gets its own section because it gets looked at under the worst conditions
   this app has to survive: inside somebody else's Instagram story, on a
   stranger's phone, at whatever brightness they happen to have it on, for
   about two seconds. Its palette is written out in components/studio/
   ShareSheet.tsx because a canvas cannot read a CSS token, which means it can
   drift away from the app's own colours without anything noticing. */
const CARDBG = '#0C0F14'
const CARDGREY = '#9AA6B8'
ok(judge(WHITE, CARDBG, 72, true)!.level === 'AAA', 'the heading', `${judge(WHITE, CARDBG, 72, true)!.ratio}:1`)
ok(judge(WHITE, CARDBG, 150, true)!.level === 'AAA', 'the hero volume figure', `${judge(WHITE, CARDBG, 150, true)!.ratio}:1`)
ok(judge(ORANGE, CARDBG, 34, true)!.level !== 'fail', 'its orange TOTAL VOLUME label', `${judge(ORANGE, CARDBG, 34, true)!.ratio}:1`)
ok(judge(CARDGREY, CARDBG, 30, false)!.level !== 'fail', 'the grey tile labels', `${judge(CARDGREY, CARDBG, 30, false)!.ratio}:1`)
ok(judge(CARDGREY, CARDBG, 34, false)!.level !== 'fail', 'and the ajmfit.com footer', `${judge(CARDGREY, CARDBG, 34, false)!.ratio}:1`)

console.log('\nWHAT IS STILL SHORT, STATED RATHER THAN HIDDEN\n')
/* Honesty about the marketing site. Brand blue on white is 3.95:1, which
   clears AA only at 24px, or 18.66px bold — headings and the big CTA, which is
   where it is used. It is NOT safe for a sentence or a small link on white,
   and that is a real limit of the brand palette rather than something this
   sweep quietly fixed. Recorded as a passing assertion of the limit so it
   cannot be forgotten, and so that anyone who lightens the marketing blue has
   to come here and say so. */
const onWhite = judge(BLUE, WHITE, 17, false)!
ok(onWhite.level === 'fail', 'brand-blue as body text on white fails AA', `${onWhite.ratio}:1 — headings only`)
ok(judge(BLUE, WHITE, 28, true)!.level !== 'fail', 'and clears it as a heading', `${judge(BLUE, WHITE, 28, true)!.ratio}:1`)
ok(judge(NAVY, WHITE, 17, false)!.level === 'AAA', 'body copy on the marketing site is navy, which is AAA', `${judge(NAVY, WHITE, 17, false)!.ratio}:1`)
ok(judge(NAVY, OFFWHITE, 17, false)!.level === 'AAA', 'including on the off-white sections', `${judge(NAVY, OFFWHITE, 17, false)!.ratio}:1`)

console.log('\nNO BLUE TEXT LEFT ON A DARK SURFACE IN THE CLIENT APP\n')
/* The sweep itself. The studio and the trainer portal are dark throughout, so
   `text-brand-blue` there is the failing pairing above by definition. This
   reads the files rather than trusting that the edit was complete. */

const walk = (dir: string): string[] => {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (/\.tsx$/.test(p)) out.push(p)
  }
  return out
}

/* Dark-surfaced areas only. The marketing site under app/(site) is light and
   is covered by the stated limit above. */
const darkRoots = ['app/studio', 'app/luffy', 'components/studio', 'components/admin']
const offenders: string[] = []
for (const root of darkRoots) {
  for (const file of walk(root)) {
    const src = readFileSync(file, 'utf8')
    src.split('\n').forEach((line, i) => {
      // `text-brand-blue` exactly: not text-brand-bluedark, not blueink.
      if (/\btext-brand-blue(?![a-z-])/.test(line)) offenders.push(`${file}:${i + 1}`)
    })
  }
}
ok(offenders.length === 0, 'none in the studio, the portal or their components', offenders.slice(0, 12).join('  ') || 'clean')

console.log('\nTHE ORANGE FILL, WHICH IS NOT THE BRAND ORANGE\n')
/* The blue split above was made in November and the orange one was not, so
   until 10 Dec 2026 the marketing site's primary call to action was white on
   #F76B16 — 2.97:1, the worst pairing in the product. Nothing here caught it,
   because this file checked the pairs it knew about and no pair for orange
   under white existed to check.

   That is the failure mode worth naming: a palette test that only tests the
   colours someone thought to list will always pass. So the last assertion in
   this section is not arithmetic at all — it reads the source and fails if a
   solid `bg-brand-orange` is ever put back under `text-white`, which is the
   only way to catch the next person reaching for the brighter hue because it
   looks better on their laptop. */
const ORANGEDARK = '#D8590C'
const ORANGEFILL = '#C2410C'
const ORANGEFILLHOVER = '#A8370B'

ok(
  judge(WHITE, ORANGE, 16, true)!.level === 'fail',
  'white on brand-orange fails AA, which is why orangefill exists',
  `${judge(WHITE, ORANGE, 16, true)!.ratio}:1 — do not use it as a fill`,
)
ok(
  judge(WHITE, ORANGEDARK, 16, true)!.level === 'fail',
  'and brand-orangedark was only ever a half-step',
  `${judge(WHITE, ORANGEDARK, 16, true)!.ratio}:1 — large text only`,
)
ok(
  judge(WHITE, ORANGEFILL, 13, true)!.level !== 'fail',
  'white on orangefill clears AA at the smallest size the product sets',
  `${judge(WHITE, ORANGEFILL, 13, true)!.ratio}:1`,
)
ok(
  judge(WHITE, ORANGEFILLHOVER, 13, true)!.level !== 'fail',
  'and the hover goes deeper rather than lighter',
  `${judge(WHITE, ORANGEFILLHOVER, 13, true)!.ratio}:1`,
)
for (const [name, surface] of [
  ['#111111', BASE],
  ['#1C1C1C', RAISED],
  ['#1A1A1A', OVERLAY],
] as Array<[string, string]>) {
  const v = judge(ORANGE, surface, 13, true)!
  ok(v.level !== 'fail', `brand-orange is still the right TEXT colour on ${name}`, `${v.ratio}:1`)
}

/* The tripwire. Arithmetic cannot tell you that someone pasted a class. */
const orangeFills: string[] = []
for (const root of ['app', 'components']) {
  for (const file of walk(root)) {
    const rel = file.replace(/\\/g, '/')
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        // A solid fill only: bg-brand-orange/10 is a tint and owes 3:1, not 4.5:1.
        if (/\bbg-brand-orange(?![a-z/[-])/.test(line) && /text-white/.test(line)) {
          orangeFills.push(`${rel}:${i + 1}`)
        }
      })
  }
}
ok(
  orangeFills.length === 0,
  'and no solid bg-brand-orange sits under text-white anywhere',
  orangeFills.slice(0, 12).join('  ') || 'clean',
)

console.log('\nTHE SAME TOKEN ON TWO LIGHT SURFACES\n')
/* The marketing site has two light grounds: white and the off-white #F4F6F9
   band. Until 10 Dec 2026 supporting copy on both was #64748B, which is
   4.76:1 on white — a pass — and 4.40:1 on the off-white, a fail by one tenth
   of a point.

   That single near-miss was 30 of the 47 genuine contrast failures on the
   homepage. Two thirds of the site's readability problem was one colour being
   0.10 short on one of the two backgrounds it is set on, which is not
   something anybody finds by looking, and not something a check of "slate on
   white" would ever report.

   So every light-surface text token is now measured against BOTH grounds. A
   token that passes on one and fails on the other is the defect this section
   exists to catch. */
const SLATE = '#5E6B7D'
const SLATE_BEFORE = '#64748B'

for (const [name, ground] of [
  ['white', WHITE],
  ['the off-white band', OFFWHITE],
] as Array<[string, string]>) {
  const v = judge(SLATE, ground, 15, false)!
  ok(v.level !== 'fail', `brand-slate carries 15px body copy on ${name}`, `${v.ratio}:1`)
}
ok(
  judge(SLATE_BEFORE, OFFWHITE, 15, false)!.level === 'fail',
  'and the value it replaced did not, which is why it was replaced',
  `${judge(SLATE_BEFORE, OFFWHITE, 15, false)!.ratio}:1 — needs 4.5`,
)
ok(
  judge(BLUE, OFFWHITE, 15, false)!.level === 'fail',
  'brand-blue is still not a body-text colour on the off-white either',
  `${judge(BLUE, OFFWHITE, 15, false)!.ratio}:1 — use bluefill`,
)
for (const [name, ground] of [
  ['white', WHITE],
  ['the off-white band', OFFWHITE],
] as Array<[string, string]>) {
  const v = judge(BLUEFILL, ground, 15, false)!
  ok(v.level !== 'fail', `and brand-bluefill does carry small text on ${name}`, `${v.ratio}:1`)
}

console.log('\nAND NO OUTLINE BUTTON LEFT INVISIBLE ON THE NAVY SECTIONS\n')
/* The `secondary` button is navy text and a navy border over no fill. On the
   navy section that is navy on navy: measured at exactly 1.00:1 on the
   homepage's final call to action, where the button was present, tappable and
   completely invisible.

   The PAIR navy-on-white is sound, so nothing in a palette check could see
   this. It was the USE that was wrong. `secondaryOnDark` exists for those
   sections, and the assertion below reads the source rather than the
   arithmetic, because arithmetic cannot tell you which surface a component
   was dropped onto. */
ok(
  Math.abs(ratio(NAVY, NAVY)! - 1) < 0.001,
  'navy text on a navy section is 1.00:1, which is not a colour problem but an invisible one',
  `${ratio(NAVY, NAVY)!.toFixed(2)}:1`,
)
const darkSections = ['components/sections/FinalCTA.tsx']
const plainSecondary: string[] = []
for (const file of darkSections) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (/variant="secondary"/.test(line)) plainSecondary.push(`${file}:${i + 1}`)
    })
}
ok(
  plainSecondary.length === 0,
  'and the navy sections use secondaryOnDark, not secondary',
  plainSecondary.join('  ') || 'clean',
)

console.log('\nAND NO STOCK TAILWIND STATUS COLOURS ON THE DARK SCREENS\n')
/* `text-emerald-400` and `text-state-success` look the same on a screen and
   are not the same thing: one is a colour, the other is a meaning. Twenty-eight
   of them were spread across the studio and the portal, so "green" was
   emerald-400 in one file, green-500 in another and the token in a third — and
   changing what success looks like meant finding all three.
   Scoped to the DARK screens on purpose, and the list below is a DECISION
   rather than a backlog item.

   The nutrition screens, the food search and the coach brief are light-themed
   inside a dark app. That looks like an oversight and reads like one in a
   list of findings, so here is why it is staying, decided 28 Nov 2026:

   In the ninety days to that date the whole product recorded 36 days of food
   logging, and 24 of them were Anthony's own. The four clients who logged
   anything managed 5, 4, 4 and 2 days, and two of the four stopped in
   October. Repainting five screens is several hours on a feature four
   clients have touched since August, and it would not address why they
   stopped. Nobody has reported the white, either — and the gold PR label
   was reported within a day of shipping, which is the control that makes
   that silence mean something.

   Their emerald-700 on white is also correct FOR THAT SURFACE, and the
   semantic token would break it: #22C55E on white is 2.28:1. So a sweep
   cannot simply extend here; converting these screens is a theme change, and
   the right trigger for it is nutrition becoming something sold rather than
   something used. */
const LIGHT_SCREENS = [
  'app/studio/nutrition',
  'app/studio/setup-nutrition',
  'app/luffy/brief',
  /* CoachNutritionOverride came off this list on 29 Dec 2026: it was converted
     to the dark tokens when it was finally wired to a page. A component that
     stays on an exemption list after it has been converted is exempt from the
     checks that would catch it drifting back. */
  'components/studio/FoodSearchSheet',
]
const stock: string[] = []
for (const root of darkRoots) {
  for (const file of walk(root)) {
    const rel = file.replace(/\\/g, '/')
    if (LIGHT_SCREENS.some((l) => rel.startsWith(l))) continue
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      for (const m of line.matchAll(/\b(?:text|bg|border|ring|fill|stroke)-(?:emerald|green|lime|amber|yellow|red|rose)-[0-9]{3}\b/g)) {
        stock.push(`${rel}:${i + 1}  ${m[0]}`)
      }
    })
  }
}
ok(stock.length === 0, 'success, warning and danger are tokens there, not hues', stock.slice(0, 12).join('  ') || 'clean')

/* ───────────────────────────────────────────────────────────────────────────
   AND THE SAME FAULTS ON THE EIGHT PAGES NOBODY HAD MEASURED

   Everything above this line was written after measuring the marketing
   HOMEPAGE. On 10 December 2026 the other eight pages were measured for the
   first time and carried 26 more failures of exactly the same kinds:

     /about               5    /members         4    /work-with-me   3
     /blueprint/welcome   4    /members/reset   4    /apply          2
     /blog                4    /find-my-plan    0

   None of it was new breakage. The homepage was simply the only page anyone
   had ever looked at, so "the marketing site is fixed" meant "one ninth of
   the marketing site is fixed". These assertions cover the rest. */
const SITE = 'app/(site)'
const DANGERINK = '#D32424'
const siteFiles = walk(SITE).concat(walk('components/forms'), walk('components/newsletter'))
const scan = (test: RegExp, files = siteFiles) => {
  const found: string[] = []
  for (const file of files) {
    const rel = file.split(String.fromCharCode(92)).join('/')
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (test.test(line)) found.push(`${rel}:${i + 1}`)
      })
  }
  return found
}

console.log('\nAND THE SAME FAULTS ON THE PAGES NOBODY HAD MEASURED')

/* The eyebrow. Every marketing page opens a section with a small
   letter-spaced label — THE STORY, PROGRAMS, THE BLOG — and seven of them
   were brand-blue on white at 3.95:1, needing 4.5:1. The homepage's had
   already been moved to bluefill; the other pages' had not, because the
   homepage was the only page measured. */
ok(ratio(BLUE, WHITE)! < 4.5, `the eyebrow blue fails on white (${ratio(BLUE, WHITE)!.toFixed(2)}:1)`)
ok(ratio(BLUEFILL, WHITE)! >= 4.5, `and bluefill clears it (${ratio(BLUEFILL, WHITE)!.toFixed(2)}:1)`)
const blueEyebrows = scan(/tracking-\[0\.[23]em\][^"'`]*text-brand-blue(?![a-z/[-])/)
ok(blueEyebrows.length === 0, 'so no section eyebrow is left on plain brand-blue', blueEyebrows.join('  ') || 'clean')

/* Orange as a display accent. Built On ACCOUNTABILITY, The 40% Gap,
   Brains & GAINS, Ready to START? — all one span of orange inside a large
   heading, all on white. At 30px and up the bar is 3:1 rather than 4.5:1,
   and brand-orange measures 2.97:1. It misses by three hundredths, which is
   still a miss, and it is the same colour and the same reason as the button
   fill two hundred lines above. */
ok(ratio(ORANGE, WHITE)! < 3, `orange misses even the large-text bar on white (${ratio(ORANGE, WHITE)!.toFixed(2)}:1)`)
ok(ratio(ORANGEFILL, WHITE)! >= 4.5, `and orangefill clears the full bar (${ratio(ORANGEFILL, WHITE)!.toFixed(2)}:1)`)
const orangeHeadings = scan(/<span className="text-brand-orange">(?!\u25C6)/)
ok(orangeHeadings.length === 0, 'so no heading accent is left on plain brand-orange', orangeHeadings.join('  ') || 'clean')

/* The form labels. EMAIL and PASSWORD above the sign-in fields, and NEW
   PASSWORD and CONFIRM PASSWORD on the reset page, were navy at 60% — the
   label telling you what to type into the box, at 3.92:1. */
const navyAt = (a: number) => ratio(over(NAVY, a, WHITE)!, WHITE)!
ok(navyAt(0.6) < 4.5, `navy/60 fails as a form label on white (${navyAt(0.6).toFixed(2)}:1)`)
ok(navyAt(0.8) >= 4.5, `and navy/80 clears it (${navyAt(0.8).toFixed(2)}:1)`)
const fadedLabels = scan(/className="[^"]*\btext-brand-navy\/(?:50|60|70)\b[^"]*"[^>]*>?\s*$|<label[^>]*text-brand-navy\/(?:50|60|70)\b/)
ok(fadedLabels.length === 0, 'so no form label is left under navy/80', fadedLabels.join('  ') || 'clean')

/* Slate at 70% on the Blueprint welcome page — the two sentences telling a
   brand new customer what to do if the link did not work. 2.95:1. */
ok(ratio(over('#5E6B7D', 0.7, WHITE)!, WHITE)! < 4.5, 'slate/70 fails on white (2.95:1)')
const fadedSlate = scan(/text-brand-slate\/(?:50|60|70)\b/)
ok(fadedSlate.length === 0, 'so no body copy is left on faded slate', fadedSlate.join('  ') || 'clean')

/* Danger as TEXT. The existing stock-hue check two sections up walks only
   darkRoots — app/studio, app/luffy and their components — so the marketing
   site was never covered by it, and three error messages were sitting on
   Tailwind's stock text-red-500 at 3.76:1: the members sign-in, the password
   reset and the newsletter form. Every one of them is a sentence a person
   reads only after something has already gone wrong. */
ok(ratio(DANGER, WHITE)! < 4.5, `danger fails as text on white (${ratio(DANGER, WHITE)!.toFixed(2)}:1)`)
ok(ratio(DANGERINK, WHITE)! >= 4.5, `dangerink clears it on white (${ratio(DANGERINK, WHITE)!.toFixed(2)}:1)`)
ok(ratio(DANGERINK, OFFWHITE)! >= 4.5, `and on the off-white band too (${ratio(DANGERINK, OFFWHITE)!.toFixed(2)}:1)`)
const siteStock = scan(/\b(?:text|bg|border|ring|fill|stroke)-(?:emerald|green|lime|amber|yellow|red|rose)-[0-9]{3}\b/)
ok(siteStock.length === 0, 'and the marketing site uses tokens for state, not stock hues', siteStock.slice(0, 10).join('  ') || 'clean')

/* AND THE TEXT THE BROWSER PROBE CANNOT SEE AT ALL

   tools/audit/measure.js walks the DOM for text NODES. A placeholder is not
   a text node — it is an attribute on an input, painted by the browser. So
   every page measured 0 failures while eleven placeholders sat at 2.06:1:

     First name / your@email.com      the newsletter, in two places
     the whole intake form            every field a new customer fills in
     Message Coach Anthony...         the client's message box
     the Kid Striker chat input

   This is the fourth distinct thing the probe could not see, after sibling
   backgrounds, gradients and photography, and it is the one that matters
   most: a placeholder IS the instruction telling somebody what to type, and
   slate/50 made it almost the same colour as the empty box behind it.

   A measurement tool can only report on what it can see. This check reads
   the source instead, which is the only way to catch a whole category the
   instrument is blind to. */
const faded = scan(/placeholder:text-[a-z-]+\/(?:[1-7]?[0-9])\b/, siteFiles.concat(walk('app/studio'), walk('components/chat')))
ok(
  faded.length === 0,
  'no placeholder is left on a faded token, which no browser measurement here can see',
  faded.slice(0, 10).join('  ') || 'clean',
)


/* AND THE STATE NO MEASUREMENT IN THIS REPOSITORY EVER REACHES

   The placeholder tripwire above exists because a placeholder is an
   attribute rather than a text node. A hover colour is a harder case: it IS
   a real text node, but it only wears that colour while a pointer rests on
   it, and tools/audit/measure.js never hovers anything.

   On 11 December all nine live marketing pages measured zero failures --
   418 text nodes -- while two blog headings still turned plain
   `brand-orange` on hover. On white that is 2.97:1 where large text owes
   3.00. Three hundredths, in a state no screenshot and no probe here can
   see. Large text is 24px, or 18.66px bold; both headings clear that bar,
   which is the only reason the gap was ever that small.

   The rule this encodes: a colour that only appears in a state the
   instrument cannot enter has to be checked by reading the source. */
const hovers = scan(/(?:group-)?hover:text-brand-orange\b/, siteFiles)
ok(
  hovers.length === 0,
  'no hover state drops onto plain brand-orange, which no measurement here can reach',
  hovers.slice(0, 10).join('  ') || 'clean',
)

/* AND NO RAW HEX, BECAUSE DRIFT ARRIVES ONE STOP AT A TIME

   Three arbitrary colours survived the first pass, all gradient end-stops
   that no token covered. Two of them were the same dark navy written twice,
   #0f1d38 and #0e1b34, a step or two apart in each channel and identical to
   any eye. Nobody chose two; the second was typed because the first was not
   reachable by name. */
const rawHex = scan(/(?:text|bg|border|from|via|to)-\[#[0-9a-fA-F]{3,8}\]/, siteFiles)
ok(
  rawHex.length === 0,
  'no raw hex in the marketing site, so a colour cannot drift from its own token',
  rawHex.slice(0, 10).join('  ') || 'clean',
)
console.log(failed === 0 ? '\nAll contrast checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
