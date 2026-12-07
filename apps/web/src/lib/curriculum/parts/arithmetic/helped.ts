/**
 * Which numbers in a sum help was used on, in one try (practice-kinds A52):
 * `payload.helpedTerms`, beside A51's `entry`. Tab-reported evidence, read
 * by nothing yet; `hadHelp` is unchanged.
 *
 * A position is the number's 0-based place in the sum: in 12 + 34 − 5, help
 * on "+ 34" is `[1]` (help on a number takes the running total before it to
 * the one after it: 12 to 46). Help was used on a number when, in this try,
 * help on it reached its target (the help abacus's celebration), or the
 * answer went while help was on it: `hadHelp`'s own rule (`inHelpMode` or a
 * completed help term), so on an answer `hadHelp` is `helpedTerms.length > 0`.
 * Help opened and closed again before either is not recorded, as `hadHelp`
 * does not count it. A skip stores `hadHelp: true` with no number of its own:
 * its list is what help reached before it.
 *
 * Present means recorded: a screen from A52 sends it on every try through
 * the arithmetic item view (Abacus, Visualize, Linear), empty when no help
 * was used, and none for a try whose record started again (A51's marker).
 * The paced cards (Flash, Listening) have no help on a number and send none;
 * the server keeps none on them.
 *
 * Pure and client-safe: the screen builds it, the server keeps it only when
 * well formed (`helpedTermsOf`).
 */

/** At most this many positions (a sum has at most 20 numbers) */
export const MAX_HELPED_TERMS = 20

export interface HelpedTermsPayload {
  /** 0-based positions of the numbers help was used on, ascending, no repeats (A52) */
  helpedTerms?: number[]
}

/** A try's positions with one more, ascending, no repeats */
export function withHelpedTerm(terms: readonly number[] | undefined, term: number): number[] {
  const all = new Set(terms ?? [])
  all.add(term)
  return [...all].sort((a, b) => a - b)
}

/**
 * The tab's `helpedTerms` when well formed, else undefined (the row stores
 * none): an array of at most 20 integers, each 0..19, ascending, no repeats,
 * and each under `termCount` (the slot's own number of terms) when given
 */
export function helpedTermsOf(value: unknown, termCount?: number): number[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_HELPED_TERMS) return undefined
  const limit = Math.min(MAX_HELPED_TERMS, termCount ?? MAX_HELPED_TERMS)
  let previous = -1
  for (const term of value) {
    if (typeof term !== 'number' || !Number.isInteger(term)) return undefined
    if (term <= previous || term >= limit) return undefined
    previous = term
  }
  return [...(value as number[])]
}
