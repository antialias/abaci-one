/**
 * Listening's history (A28.8, A36): the paced presentations' one reading
 * (`../paced/history.ts`) over Listening's parts. Its ladder reads these;
 * its standing reads Flash's. Pure.
 */

import type { LevelSession } from '../../../ladder'
import { type PacedHistoryRow, pacedLevelSessionsOf } from '../paced/history'
import { isListeningPart, listeningPartOf } from './presentation'

/** Rows newest first → the ladder's sessions of Listening, at most 12 */
export function listeningLevelSessionsOf(rows: readonly PacedHistoryRow[]): LevelSession[] {
  return pacedLevelSessionsOf(rows, {
    isPart: isListeningPart,
    levelOf: (part) => listeningPartOf(part).level,
  })
}
