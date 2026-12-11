/* The contrast probe, corrected twice.
 *
 * WHAT THIS IS FOR
 * Open a page, load this file, call `await window.__measure()`. It walks every
 * piece of text the browser has actually rendered, works out what colour is
 * genuinely behind it, and reports what fails WCAG AA. It is the instrument
 * the design audit's numbers come from, so its blind spots matter more than
 * its results: a number from a tool that cannot see something is not a
 * measurement, it is a reassurance.
 *
 * FIVE FALSE POSITIVES, all from one assumption
 * Early versions decided a text node's background was the first ancestor with
 * an opaque background COLOUR. Every one of these came out of that:
 *
 *   1. A sliding pill painted by an absolutely positioned SIBLING, not an
 *      ancestor — the homepage billing toggle. White on navy at 13.66:1 was
 *      reported as white on off-white at 1.08:1.
 *   2. alt="" on a decorative image inside an aria-labelled button, which is
 *      correct practice, reported as a missing label.
 *   3. Text over photography, which has no single background colour.
 *   4. bg-brand-navy/95 — alpha of EXACTLY 0.95 — skipped by an `a > 0.95`
 *      test, so a navy pricing card was read as the white body nine levels up
 *      and five readable feature lists were reported as invisible.
 *   5. The same sibling pill again, on a freshly loaded page: the fix for (1)
 *      ran before the pill's transition had settled, so the check looked at
 *      pixels the pill had not reached yet and confirmed its own error.
 *
 * (5) is why this file is asynchronous. Confirming a failure means asking the
 * browser what is painted at a point, and that answer is worthless mid
 * animation. So measurement happens in two passes: collect candidates from
 * the DOM, then settle the layout and confirm each one.
 *
 * ONE BLIND SPOT THAT CANNOT BE FIXED HERE
 * A placeholder is an attribute, not a text node, so this file cannot see it.
 * Eleven placeholders sat at 2.06:1 while every page here measured clean.
 * That category is covered by reading the source instead, in
 * tools/verify-contrast.ts. A measuring tool needs a tripwire beside it,
 * because it can only ever be sure about what it can see.
 */
window.__measure = async function () {
  const lum = (c) => {
    const [r, g, b] = c.map((v) => {
      v /= 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const parse = (s) => {
    const m = String(s).match(/rgba?\(([^)]+)\)/)
    if (!m) return null
    const p = m[1].split(',').map(Number)
    return { c: [p[0], p[1], p[2]], a: p.length > 3 ? p[3] : 1 }
  }
  const over = (fg, a, bg) => fg.map((v, i) => v * a + bg[i] * (1 - a))
  const ratio = (f, b) => {
    const A = lum(f), B = lum(b)
    return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05)
  }
  const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))

  /* Composite every translucent layer from the root down, rather than hunting
     for one opaque ancestor. Refuses to score what it cannot see behind. */
  const background = (el) => {
    const layers = []
    let unmeasurable = null
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e)
      if (s.backgroundImage && s.backgroundImage !== 'none') {
        unmeasurable = /gradient/.test(s.backgroundImage) ? 'gradient' : 'image'
      }
      const c = parse(s.backgroundColor)
      if (c && c.a > 0) layers.push(c)
      if (c && c.a >= 1) break
    }
    let acc = [255, 255, 255]
    for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i].c, layers[i].a, acc)
    return { colour: acc, unmeasurable }
  }

  const out = {
    page: location.pathname,
    scored: 0,
    genuine: 0,
    decorative: 0,
    unmeasurable: 0,
    pairs: {},
    invisible: [],
    siblingPainted: [],
  }

  /* ── Pass one: collect, touching nothing. ─────────────────────────────── */
  const candidates = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n; (n = walker.nextNode()); ) {
    const t = n.textContent.trim()
    if (!t || t.length < 2) continue
    const el = n.parentElement
    if (!el) continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) continue

    const fg = parse(cs.color)
    if (!fg) continue
    if (fg.a === 0 || fg.a <= 0.15) { out.decorative++; continue }

    const bg = background(el)
    if (bg.unmeasurable) { out.unmeasurable++; continue }

    const px = parseFloat(cs.fontSize)
    const wt = parseInt(cs.fontWeight) || 400
    const need = px >= 24 || (px >= 18.66 && wt >= 700) ? 3 : 4.5
    const eff = fg.a < 1 ? over(fg.c, fg.a, bg.colour) : fg.c
    const v = ratio(eff, bg.colour)
    out.scored++
    if (v >= need) continue
    candidates.push({ el, text: t, fg, need, v, px })
  }

  /* ── Pass two: confirm each candidate against settled pixels. ─────────── */
  for (const c of candidates) {
    /* behavior: 'instant' is not a nicety. globals.css sets
       `html { scroll-behavior: smooth }`, so a plain scrollIntoView ANIMATES
       over several hundred milliseconds. Two frames later the element is
       still travelling, getBoundingClientRect returns a position it has not
       reached, and elementsFromPoint samples whatever happens to be at those
       pixels instead. That is false positive (5): the fix for the sliding
       pill confirmed the pill was absent because it was looking at the wrong
       part of the page while the page was still moving. */
    c.el.scrollIntoView({ block: 'center', behavior: 'instant' })
    await settle()

    let excused = null
    const b = c.el.getBoundingClientRect()
    const x = Math.round(b.x + Math.min(b.width / 2, 20))
    const y = Math.round(b.y + b.height / 2)
    if (x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight) {
      for (const hit of document.elementsFromPoint(x, y)) {
        if (hit === c.el || c.el.contains(hit)) continue
        const paint = parse(getComputedStyle(hit).backgroundColor)
        if (!paint || paint.a < 0.95) continue
        const real = ratio(c.fg.a < 1 ? over(c.fg.c, c.fg.a, paint.c) : c.fg.c, paint.c)
        if (real >= c.need) {
          excused = { by: (hit.className || hit.tagName).toString().slice(0, 46), real: +real.toFixed(2) }
        }
        break
      }
    }

    if (excused) {
      out.siblingPainted.push(`${c.text.slice(0, 24)} reads ${c.v.toFixed(2)} but is ${excused.real}:1 on ${excused.by}`)
      continue
    }

    out.genuine++
    const cs = getComputedStyle(c.el)
    const hex = (col) => '#' + col.map((x2) => Math.round(x2).toString(16).padStart(2, '0')).join('')
    const key = `${cs.color} on ${hex(background(c.el).colour)}`
    out.pairs[key] = out.pairs[key] || { n: 0, ratio: +c.v.toFixed(2), need: c.need, eg: [] }
    out.pairs[key].n++
    if (out.pairs[key].eg.length < 2) out.pairs[key].eg.push(`${c.text.slice(0, 28)} [${Math.round(c.px)}px]`)
    if (c.v < 1.5) out.invisible.push(`${c.text.slice(0, 30)} [${c.v.toFixed(2)}:1]`)
  }

  /* Target size, WCAG 2.5.8. A link inside a sentence is explicitly exempt —
     it cannot be enlarged without breaking the line it sits in — so those are
     counted apart rather than quietly included to pad the number. */
  const inSentence = (e) => {
    const p = e.closest('p, li')
    if (!p) return false
    return p.innerText.trim().length > (e.innerText || '').trim().length + 4
  }
  const targets = [...document.querySelectorAll('a,button,input,select,[role="button"]')]
    .map((e) => ({ e, r: e.getBoundingClientRect() }))
    .filter((t) => t.r.width && t.r.height)
  const under = targets.filter((t) => t.r.height < 24 || t.r.width < 24)

  return {
    page: out.page,
    scored: out.scored,
    genuine: out.genuine,
    pct: out.scored ? Math.round((out.genuine / out.scored) * 100) + '%' : 'n/a',
    decorative: out.decorative,
    unmeasurable: out.unmeasurable,
    invisible: out.invisible,
    siblingPainted: out.siblingPainted,
    targets: {
      total: targets.length,
      under24: under.length,
      exemptInline: under.filter((t) => inSentence(t.e)).length,
      genuine: under
        .filter((t) => !inSentence(t.e))
        .map((t) => `${(t.e.innerText || t.e.getAttribute('aria-label') || t.e.tagName).trim().slice(0, 24)} ${Math.round(t.r.width)}x${Math.round(t.r.height)}`),
    },
    pairs: Object.entries(out.pairs)
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 8)
      .map(([k, v]) => `${k}  x${v.n}  ${v.ratio}:1 (needs ${v.need})  eg: ${v.eg.join(' | ')}`),
  }
}
