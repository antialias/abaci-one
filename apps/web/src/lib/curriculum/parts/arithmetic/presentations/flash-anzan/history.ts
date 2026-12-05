/**
 * Flash's history (A28.8 "The history, named"), as the shared ladder reads
 * it: the paced presentations' one reading (`../paced/history.ts`) over
 * Flash's parts. A try that used Watch again is right or wrong as judged
 * (A43.1). Pure: the planner's one query hands it the rows.
 */

import type { LevelSession } from '../../../ladder'
import { type PacedHistoryRow, pacedLevelSessionsOf } from '../paced/history'
import { flashPartOf, isFlashPart } from './presentation'

export { HISTORY_SESSIONS } from '../paced/history'

export type FlashHistoryRow = PacedHistoryRow

/** Rows newest first → the ladder's sessions of Flash, at most 12 */
export function flashLevelSessionsOf(rows: readonly FlashHistoryRow[]): LevelSession[] {
  return pacedLevelSessionsOf(rows, {
    isPart: isFlashPart,
    levelOf: (part) => flashPartOf(part).level,
  })
}
