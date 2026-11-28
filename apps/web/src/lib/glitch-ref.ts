/**
 * A glitch's reference (practice-kinds plan of record §8 A23.2): `GL-` and four
 * characters of `23456789ABCDEFGHJKMNPQRSTVWXYZ` (no 0/1/I/L/O/U, so it reads
 * aloud and copies by hand without a doubt). Minted in the browser, so the
 * note shows it offline; the same string is on the note, the Why panel, the
 * stored row and the report. The server holds it to `GLITCH_REF_PATTERN`
 * (`lib/curriculum/glitches.ts`) and stores it as sent.
 */

export const GLITCH_REF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'

/** A fresh reference, from `crypto.getRandomValues`. */
export function mintGlitchRef(): string {
  const bytes = new Uint8Array(4)
  crypto.getRandomValues(bytes)
  let ref = 'GL-'
  for (const byte of bytes) ref += GLITCH_REF_ALPHABET[byte % GLITCH_REF_ALPHABET.length]
  return ref
}
