/**
 * Is this barcode actually what was on the packet?
 *
 * REPORTED FROM USE, 23 December 2026: "the bar code scanner isn't scanning
 * food accurately it's off by a few numbers."
 *
 * The scanner accepted the first camera frame that decoded to anything and
 * passed it straight to the lookup. A camera reading a curved, glossy or
 * half-lit label in a gym kitchen misreads digits, and a misread code does not
 * announce itself — it is just a number. Open Food Facts then answers for
 * whatever product that number happens to be, or 404s. Either way the client
 * gets somebody else's macros, or nothing, and has no idea why.
 *
 * Every UPC and EAN carries a check digit for exactly this reason. It is the
 * last digit, and it is computed from the others, so a single wrong digit —
 * the common misread — almost always fails it. Nothing was checking it.
 *
 * FIRST GUESS, AND IT WAS WRONG: that US 12-digit UPC-A codes needed padding
 * to 13-digit EAN before lookup. Tested against the live Open Food Facts API
 * with four real products; it resolves both forms itself. Recorded because the
 * padding theory is plausible enough to be tried again by somebody else.
 */

/** Lengths that carry a GS1 mod-10 check digit. */
const CHECKED_LENGTHS = [8, 12, 13, 14]

/**
 * The GS1 mod-10 check digit for a payload (the code WITHOUT its last digit).
 *
 * Right to left across the payload, weights alternate 3, 1, 3, 1 … The result
 * is what the final digit has to be.
 */
export function gtinCheckDigit(payload: string): number | null {
  if (!/^\d+$/.test(payload)) return null
  let sum = 0
  for (let i = payload.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) {
    sum += Number(payload[i]) * w
  }
  return (10 - (sum % 10)) % 10
}

/**
 * Does this scan survive its own check digit?
 *
 * Lengths that carry no check digit are ACCEPTED rather than rejected: the
 * point is to catch misreads, not to refuse unusual-but-real packaging. A
 * false reject sends somebody back to a camera that already worked.
 */
export function isPlausibleBarcode(code: string): boolean {
  if (!/^\d{6,14}$/.test(code)) return false
  if (CHECKED_LENGTHS.indexOf(code.length) === -1) return true
  const expected = gtinCheckDigit(code.slice(0, -1))
  return expected !== null && expected === Number(code[code.length - 1])
}

/**
 * Two readings that agree, or keep looking.
 *
 * A check digit catches most single-digit misreads but not all of them, and a
 * barcode that is genuinely on the packet reads the same way twice. Requiring
 * agreement costs a fraction of a second on a good scan and removes the whole
 * class of one-bad-frame errors.
 */
export function confirmScan(
  previous: string | null,
  current: string,
): { accept: boolean; remember: string | null } {
  if (!isPlausibleBarcode(current)) return { accept: false, remember: previous }
  if (previous === current) return { accept: true, remember: current }
  return { accept: false, remember: current }
}
