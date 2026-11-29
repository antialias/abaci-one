/**
 * What Listening says (A36): a number alone when it is added, `minus` and
 * the number when it is subtracted; each as one utterance, so the gap never
 * falls inside one. The clip ids are the site's (`numberToClipIds`, with
 * `operator-minus`); the text is for the browser's own speech when the clips
 * cannot be had. Pure, client-safe.
 */

import { numberToClipIds } from '@/lib/audio/numberToClipIds'

export const MINUS_CLIP = 'operator-minus'

export interface Utterance {
  /** The clips, in order, that say this number */
  clipIds: string[]
  /** The same, for the browser's speech */
  text: string
}

/** One utterance per term */
export function utterancesOf(terms: readonly number[]): Utterance[] {
  return terms.map((term) => {
    const n = Math.abs(term)
    return term < 0
      ? { clipIds: [MINUS_CLIP, ...numberToClipIds(n)], text: `minus ${n}` }
      : { clipIds: numberToClipIds(n), text: String(n) }
  })
}

/** Every clip a part's problems need, each once, in first-use order */
export function clipIdsOfProblems(problems: readonly { terms: readonly number[] }[]): string[] {
  const ids = new Set<string>()
  for (const problem of problems) {
    for (const u of utterancesOf(problem.terms)) for (const id of u.clipIds) ids.add(id)
  }
  return [...ids]
}
