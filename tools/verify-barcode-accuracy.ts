/**
 * A scan is only accepted if it survives its own check digit, twice.
 *
 * REPORTED FROM USE, 23 December 2026: "the bar code scanner isn't scanning
 * food accurately it's off by a few numbers."
 *
 * The scanner took the first camera frame that decoded to anything and handed
 * it straight to the lookup. Nothing checked it. A phone camera on a curved,
 * glossy or badly lit packet misreads digits, and a misread barcode does not
 * look wrong -- it is just a number. Open Food Facts then answers for whatever
 * product that number belongs to. The client logs somebody else's macros and
 * has no way to tell.
 *
 * Every UPC and EAN already carries the answer: the last digit is computed
 * from the others precisely so a single wrong digit fails. Verified against
 * four real products fetched from the live API -- all four pass, and all four
 * fail once one digit is changed.
 *
 * A WRONG FIRST GUESS, kept because it is plausible enough to be tried again:
 * that US 12-digit UPC-A codes needed padding to 13-digit EAN before lookup.
 * Tested against the live API; it resolves both forms itself. The padding
 * theory is wrong and the check digit was the real story.
 *
 * The rule has two halves and BOTH are checked below, because either alone
 * leaves the bug half-open: the maths must be right, and the scanner must
 * actually call it.
 */

import { readFileSync } from 'node:fs'
import { confirmScan, gtinCheckDigit, isPlausibleBarcode } from '@/lib/barcode'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

const codeOnly = (src: string) =>
  src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')

console.log('\nA barcode has to prove itself before it becomes food\n')

/* Real products, fetched from the live Open Food Facts API while fixing this.
   Hard-coded so the check never depends on the network. */
const REAL = ['049000028911', '028400064057', '038000138416', '044000032029']

ok(REAL.length >= 4, 'real barcodes exist to check (anti-vacuous)', `${REAL.length}`)

for (const code of REAL) {
  ok(isPlausibleBarcode(code), `a real barcode passes — ${code}`)
}

/* The other direction. A rule that accepts everything would pass the block
   above and catch nothing, which is the whole failure being fixed. */
let caughtMisreads = 0
let triedMisreads = 0
for (const code of REAL) {
  for (let i = 0; i < code.length - 1; i++) {
    for (let d = 0; d <= 9; d++) {
      if (Number(code[i]) === d) continue
      triedMisreads++
      if (!isPlausibleBarcode(code.slice(0, i) + d + code.slice(i + 1))) caughtMisreads++
    }
  }
}
ok(triedMisreads > 300, 'single-digit misreads were tried (anti-vacuous)', `${triedMisreads}`)
ok(
  caughtMisreads === triedMisreads,
  'every single-digit misread of a real barcode is rejected',
  `${caughtMisreads}/${triedMisreads}`,
)

/* The maths itself, against a worked example. */
ok(gtinCheckDigit('04900002891') === 1, 'the check digit of 04900002891 is 1')
ok(gtinCheckDigit('not-digits') === null, 'a non-numeric payload has no check digit')

/* Lengths that carry no check digit must still be allowed through, or real
   packaging gets refused by a camera that already read it correctly. */
ok(isPlausibleBarcode('1234567'), 'a 7-digit code, which carries no check digit, is allowed')
ok(!isPlausibleBarcode('12345'), 'something too short to be a barcode is refused')
ok(!isPlausibleBarcode('04900002891a'), 'a non-numeric scan is refused')

/* One good reading is not enough. */
const first = confirmScan(null, REAL[0])
ok(!first.accept, 'a single reading is NOT accepted on its own')
ok(first.remember === REAL[0], 'the first reading is remembered for comparison')
const second = confirmScan(first.remember, REAL[0])
ok(second.accept, 'a second reading that agrees IS accepted')
const disagree = confirmScan(REAL[0], REAL[1])
ok(!disagree.accept, 'a second reading that disagrees is not accepted')
ok(disagree.remember === REAL[1], 'and the newer reading replaces the older one')

/* THE HALF THAT MATTERS ON A PHONE. Perfect maths nobody calls is the bug. */
const scanner = codeOnly(readFileSync('components/studio/BarcodeScanner.tsx', 'utf8'))
ok(/from '@\/lib\/barcode'/.test(scanner), 'the scanner imports the shared check')
ok(
  (scanner.match(/confirmScan\(/g) ?? []).length >= 2,
  'BOTH scan paths call it — the native detector and the iOS fallback',
  `${(scanner.match(/confirmScan\(/g) ?? []).length} call(s)`,
)
/* Every place the scan LEAVES this component must sit behind the result of
   confirmScan. Checking that the two lines are not adjacent was the obvious
   thing to write and it was useless -- the guarded version is still adjacent,
   so the check failed on correct code. What matters is the guard, not the
   spacing. */
const handOffs = [...scanner.matchAll(/onDetect\((?:value|text)\)/g)]
ok(handOffs.length >= 2, 'both hand-offs to the lookup were found (anti-vacuous)', `${handOffs.length}`)
for (const m of handOffs) {
  const before = scanner.slice(Math.max(0, m.index! - 500), m.index!)
  ok(
    /confirmScan\(/.test(before) && /accept/.test(before),
    'a scan reaches the lookup only behind confirmScan',
    scanner.slice(Math.max(0, m.index! - 60), m.index! + 20).replace(/\s+/g, ' ').trim(),
  )
}

/* And the server, for a code that never went past a camera. */
const route = codeOnly(readFileSync('app/api/lookup-barcode/route.ts', 'utf8'))
ok(/isPlausibleBarcode\(/.test(route), 'the lookup route checks a typed or replayed code too')
ok(
  route.indexOf('isPlausibleBarcode(') < route.indexOf('lookupBarcode('),
  'it checks BEFORE it looks anything up',
)

console.log(failed === 0 ? `\nAll checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
