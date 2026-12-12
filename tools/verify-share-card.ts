/* THE CARD EVERY SHARED LINK SHOWS
 *
 * Until 11 December 2026 the og:image for the whole site was
 * /BandGnewsletter.png: a 2.75 MB banner, 1536x1024, with the word
 * NEWSLETTER across the middle in letters taller than the logo. Anyone
 * sharing ajmfit.com to WhatsApp, a DM, Facebook or iMessage advertised the
 * mailing list rather than the business, at 1.50:1 when every platform crops
 * to 1.91:1.
 *
 * It is generated now, by app/opengraph-image.tsx, at exactly 1200x630.
 *
 * THREE WAYS THIS BREAKS SILENTLY, which is why each is checked:
 *
 * 1. Somebody adds `images:` back to openGraph or twitter in app/layout.tsx.
 *    Next's file convention beats openGraph.images, so og:image would look
 *    fine while twitter:image quietly went back to the banner. That exact
 *    split was live for a few minutes while this was being built.
 *
 * 2. The fonts stop being passed explicitly. Left to itself @vercel/og loads
 *    its own bundled Noto Sans with `fileURLToPath(join(import.meta.url,
 *    '../noto-sans...ttf'))` — path.join on a file:// URL. On Linux that
 *    collapses to something fileURLToPath still accepts. On Windows it
 *    produces `.\file:\C:\...`, throws ERR_INVALID_URL, and the route returns
 *    500 instead of a card. Naming the fonts avoids that path entirely, so
 *    the card renders the same on both and carries the site's own typefaces.
 *
 * 3. A file the route reads at request time goes missing. It reads from disk
 *    rather than over the network on purpose — a share card that depends on a
 *    fetch is a share card that is blank the day the fetch fails — so a
 *    deleted font or logo is a 500, not a fallback.
 *
 * What this check CANNOT do is render the card: @vercel/og cannot load on
 * Windows at all, for the reason above. It asserts the shape of the thing,
 * not the pixels. The pixels were confirmed against the deployed site.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-share-card.ts
 */
import { existsSync, readFileSync, statSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

const ROUTE = 'app/opengraph-image.tsx'
const LAYOUT = 'app/layout.tsx'
const BLOG = 'app/(site)/blog/[slug]/page.tsx'

/* Comments quoting the fault must not read as the fault. Blank them, keeping
 * every newline, so the line numbers reported below stay true. */
const stripComments = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead: string) => lead + ' '.repeat(m.length - lead.length))

ok(existsSync(ROUTE), 'the share card is generated', ROUTE)

if (existsSync(ROUTE)) {
  const src = stripComments(readFileSync(ROUTE, 'utf8'))

  const size = src.match(/size\s*=\s*\{\s*width:\s*(\d+),\s*height:\s*(\d+)\s*\}/)
  const w = size ? Number(size[1]) : 0
  const h = size ? Number(size[2]) : 0
  ok(
    w === 1200 && h === 630,
    'it is the shape every platform crops to',
    size ? `${w}x${h}, ratio ${(w / h).toFixed(2)}:1` : 'no size export found',
  )

  ok(/export const alt\s*=/.test(src), 'it carries alt text for screen readers')

  /* The Windows guard. See (2) above. */
  const fontsNamed = /(?:^|[^A-Za-z])fonts:\s*\[/m.test(src)
  const fontNames = [...src.matchAll(/name:\s*'([^']+)'/g)].map((m) => m[1])
  ok(
    fontsNamed && fontNames.length >= 2,
    'fonts are passed explicitly, not left to @vercel/og',
    fontsNamed ? fontNames.join(', ') : 'no fonts: option — this 500s on Windows',
  )

  /* Everything it reads at request time must actually be there. */
  const reads = [...src.matchAll(/asset\(([^)]*)\)/g)].map((m) =>
    m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')),
  )
  const missing = reads
    .map((parts) => 'public/' + parts.join('/'))
    .filter((p) => !existsSync(p))
  ok(
    reads.length > 0 && missing.length === 0,
    'every file it reads at request time exists',
    missing.length ? `missing: ${missing.join(', ')}` : `${reads.length} files, all present`,
  )

  ok(
    !/fetch\(/.test(src),
    'it reads from disk, never over the network',
    /fetch\(/.test(src) ? 'a fetch here is a blank card the day it fails' : '',
  )
}

/* The font licence has to travel with the fonts. */
ok(
  existsSync('public/fonts/OFL.txt'),
  'the font licence ships alongside the fonts',
  existsSync('public/fonts/OFL.txt') ? 'SIL Open Font License' : 'OFL.txt is missing',
)

/* (1) above: a hand-written entry silently takes one platform back. */
if (existsSync(LAYOUT)) {
  const src = stripComments(readFileSync(LAYOUT, 'utf8'))
  const offenders = src
    .split('\n')
    .map((line, i) => [line, i + 1] as const)
    .filter(([line]) => /^\s*images:\s*\[/.test(line))
    .map(([, n]) => `${LAYOUT}:${n}`)
  ok(
    offenders.length === 0,
    'no hand-written images entry overrides the generated card',
    offenders.length ? offenders.join(', ') : 'openGraph and twitter both defer to it',
  )
}

/* A shared blog post should not advertise the mailing list either. */
if (existsSync(BLOG)) {
  const src = stripComments(readFileSync(BLOG, 'utf8'))
  ok(
    !/DEFAULT_OG\s*=\s*`?[^`\n]*BandGnewsletter/.test(src),
    'a post with no image of its own falls back to the real card',
  )
}

/* The banner itself is still the blog page's own artwork, which is correct:
 * it is a newsletter graphic on the newsletter page. Only its use as the
 * SITE's face was wrong. */
if (existsSync('public/BandGnewsletter.png')) {
  const bytes = statSync('public/BandGnewsletter.png').size
  console.log(`\n(the old card was ${(bytes / 1048576).toFixed(2)} MB at 1536x1024; it stays as the blog's own artwork)`)
}

console.log(failed === 0 ? '\nAll share card checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`)
process.exit(failed === 0 ? 0 : 1)
