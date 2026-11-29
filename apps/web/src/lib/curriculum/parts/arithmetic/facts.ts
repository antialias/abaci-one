/**
 * What arithmetic tells other kinds (A28.7 `KidFacts`), from what its
 * planner already loaded. Pure.
 */

import type { KidFacts } from '../kind'

/**
 * The digits of the widest answer among the kid's recent counted tries
 * (arithmetic's history, newest first): the columns the kid has already
 * worked on the abacus. Undefined with no such try.
 */
export function widestAnswerDigitsOf(
  history: readonly { problem?: { answer?: unknown } | null }[]
): number | undefined {
  let widest = 0
  for (const row of history) {
    const answer = row.problem?.answer
    if (typeof answer !== 'number' || !Number.isFinite(answer)) continue
    widest = Math.max(widest, String(Math.trunc(Math.abs(answer))).length)
  }
  return widest > 0 ? widest : undefined
}

/** The facts of a context that holds `widestAnswerDigits` */
export function arithmeticFacts(widestAnswerDigits: number | undefined): KidFacts {
  return widestAnswerDigits === undefined ? {} : { widestAnswerDigits }
}
