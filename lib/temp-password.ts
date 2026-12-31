import { randomInt } from 'node:crypto'

/**
 * A temporary password that goes out in a welcome email.
 *
 * FOUND 31 December 2026. These were built with Math.random(), which is not a
 * cryptographic generator: its output can be predicted from earlier output of
 * the same process, and nine base-36 characters is about 46 bits even when it
 * is not. The password is the only thing between an emailed address and the
 * account, so it has to come from crypto.
 *
 * Same shape the emails have always shown: "AJM" and then uppercase letters
 * and digits, so nothing about the email or the sign-in screen changes. The
 * alphabet drops 0/O and 1/I/L because people type this from their phone.
 * Twelve characters from 31 is about 59 bits. At least one digit is
 * guaranteed so a policy that wants a number never rejects it.
 */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const LENGTH = 12

export function generateTempPassword(): string {
  for (;;) {
    let body = ''
    for (let i = 0; i < LENGTH; i++) body += ALPHABET[randomInt(ALPHABET.length)]
    if (/[0-9]/.test(body) && /[A-Z]/.test(body)) return `AJM${body}`
  }
}
