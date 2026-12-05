/**
 * Flash's history (A28.8 "The history, named"), as the shared ladder reads
 * it: the paced presentations' one reading (`../paced/history.ts`) over
 * Flash's parts, with Watch again's credit (A43). Pure: the planner's one
 * query hands it the rows.
 */

import type { FirstTryCredit, LevelSession } from '../../../ladder'
import { type PacedHistoryRow, pacedLevelSessionsOf } from '../paced/history'
import { flashAgainOf, flashPartOf, isFlashPart } from './presentation'

export { HISTORY_SESSIONS } from '../paced/history'

export type FlashHistoryRow = PacedHistoryRow

/**
 * A first try's credit on the ladder (A43, as Read the abacus's A38): a
 * right try that watched again is half a right try, a wrong one that did is
 * none; a try that never tapped Watch again is right or wrong as judged
 */
export function flashCreditOf(isCorrect: boolean, payload: unknown): FirstTryCredit {
  if (flashAgainOf(payload) === undefined) return isCorrect
  return isCorrect ? 0.5 : 0
}

/** Rows newest first → the ladder's sessions of Flash, at most 12 */
export function flashLevelSessionsOf(rows: readonly FlashHistoryRow[]): LevelSession[] {
  return pacedLevelSessionsOf(rows, {
    isPart: isFlashPart,
    levelOf: (part) => flashPartOf(part).level,
    creditOf: flashCreditOf,
  })
}
