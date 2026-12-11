# AJM Fit — three visual directions

**9 December 2026.** Canvas: `AJM Fit — three visual directions` (Today screen,
390×844, the same real copy in all three).

Every value below was measured with the project's own `lib/contrast.ts`. None
was chosen by eye. The brief's two protections hold in all three: **the official
logo is untouched** (the mockups use a drop slot, not a redrawn mark), and
**gold still means a personal record**.

---

## The finding that shapes all three

**One orange cannot do both of its jobs.** Measured:

| | as text on `#111111` | with white text on it |
|---|---|---|
| `#F76B16` (`brand-orange`) | **6.36:1** ✓ | **2.97:1** ✗ |
| `#D8590C` (`brand-orangedark`) | 4.81:1 ✓ | 3.92:1 — large text only |
| `#C2410C` | 3.65:1 | **5.18:1** ✓ |

Bright orange is excellent as text on dark and fails as a button fill. A fill
dark enough for white text is too dark to be text on dark. **They are different
colours doing different jobs**, and today one token is asked to be both.

`brand-orangedark` was an attempt at this and stops one step short — 3.92:1
passes only for large text, which is why the CTA still fails.

This is the same split the app already solved for blue: `bluefill #0F5FE0`
(5.62:1 under white text) and `blueink #4D9AFF` (6.64:1 as text on dark) are
two tokens for two jobs. **The pattern exists in the codebase. Orange never
got it.**

---

## Direction A — Refine what you have

Keeps blue, orange, black and gold. The smallest change that fixes the
readability problem.

| Role | Value | Measured |
|---|---|---|
| Surface / raised | `#111111` / `#1C1C1C` | — |
| Body text | `#A8A8A8` on `#111111` | 7.94:1 ✓ |
| Accent + eyebrows + active nav | `#F76B16` on `#111111` | 6.36:1 ✓ |
| **Primary button fill** | **`#C2410C`** with white | **5.18:1** ✓ |
| Secondary fill | `#0F5FE0` with white | 5.62:1 ✓ |
| Personal records | `#D4AF37` on `#111111` | 8.98:1 ✓ |

**One new token.** `brand-orange` keeps its 285 existing usages as accent and
text; only filled buttons move to the darker value. Cheapest to ship, lowest
risk, and it does not touch the brand.

**What it does not fix:** the light/dark split. Food stays light, Today stays
dark.

## Direction B — Premium dark performance

One surface family, all dark. **This is the direction that fixes the
consistency score of 0 out of 4.**

| Role | Value | Measured |
|---|---|---|
| Surface / raised | `#0A0A0B` / `#15161A` | white at 19.79:1 / 18.08:1 |
| Hairlines | `rgba(255,255,255,0.07)` | — |
| **Primary button** | **white fill, `#0A0A0B` text** | **19.79:1** ✓ |
| Signal / next-up | `#F76B16` on `#0A0A0B` | 6.66:1 ✓ |
| Personal records | `#D4AF37` on `#0A0A0B` | 9.41:1 ✓ |
| Muted | `#8E8E93` / `#9A9A9A` | 5.2:1+ ✓ |

**Orange stops being a button and becomes a signal.** The primary action is
white on near-black — the highest contrast available anywhere, and it reads
expensive rather than loud. Light numerals, tabular figures, generous space.

**The trade:** the Food screen has to go dark. That is real work, and it is the
work that closes the worst structural fault in the product.

## Direction C — Minimalist

White, near-black ink, one blue accent.

| Role | Value | Measured |
|---|---|---|
| Surface / sunken | `#FFFFFF` / `#F6F7F9` | — |
| Ink | `#0F172A` on white | **17.85:1** ✓ |
| Secondary ink | `#475569` on white | 7.58:1 ✓ |
| Accent + primary button | `#0F5FE0` | 5.62:1 both as text and under white ✓ |
| Hairlines | `#EFF1F4` | — |
| **Personal records** | **`#D4AF37` fill, `#1D1D1F` text** | **≈8:1** ✓ |

### The problem this direction forced me to solve

**Gold on white is 2.10:1.** Unreadable. Measured alternatives:

| | on white |
|---|---|
| `#D4AF37` as text | 2.10:1 ✗ |
| `#B8912B` | 2.95:1 ✗ |
| `#A67C1A` | 3.80:1 — large only |
| `#8A6D1F` | 4.90:1 ✓ but reads brown, not gold |

Darkening gold far enough to be readable stops it looking like gold, which
breaks the brief's requirement that gold stay meaningful.

**So the record becomes a gold badge rather than gold text** — the real
`#D4AF37` as a fill with near-black text on it, about 8:1. Gold stays visibly
gold, and it is readable. Orange appears once per screen or not at all.

**The trade:** furthest from the current brand, and the most work.

---

## My recommendation

**B, with A as the safe fallback.**

A fixes the readability problem and nothing else. It is worth doing *whatever
else you choose* — the `#C2410C` fill is a one-token change that lifts the
marketing site's contrast score off zero.

B is the one that makes AJM Fit feel like one product. Dark suits a gym — a
phone at arm's length with the brightness down, which is the condition
`lib/contrast.ts` was written for. It also solves the light/dark split, the
worst structural fault found in the audit, and it gives orange a job it is
actually good at instead of one it measurably fails.

C is a legitimate direction and the wrong one here. It would mean rebuilding
the surface that already scores best, and it spends its one accent on blue —
which makes the orange in the logo an outlier rather than a thread.

### Do this regardless of which you pick

1. `#C2410C` for filled orange buttons — one token, fixes the worst score
2. Stop the FEEDBACK pill and Kid Striker covering body copy
3. Give the rest-day screen a real primary action
4. Add alt text to the one image missing it in `/studio`

None of those depend on the direction.
