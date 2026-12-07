/**
 * Flash's history (A28.8 "The history, named"), read two ways from the
 * planner's one query (the slim parts keep a Flash part's run, A47):
 *
 * - `flashHistoryOf`: the next session's start (`findingOf`, A47 §4): each
 *   completed session that ran Flash with a counted first try, newest first,
 *   with the run its part ended with (null before A47, its old level then)
 *   and whether its counted first tries held `FLASH_FINDING.giveUps`
 *   give-ups or more (A48 §6).
 * - `flashLevelSessionsOf`: the shared ladder's sessions, which Listening
 *   reads for its "opens when Flash reaches level 3" (K10). A session from
 *   A47 on reads as the old level nearest the dials it ended at.
 *
 * A try that used Watch again is right or wrong as judged (A43.1). Pure.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { LevelSession } from '../../../ladder'
import { HISTORY_SESSIONS, type PacedHistoryRow, pacedLevelSessionsOf } from '../paced/history'
import { FLASH_FINDING, legacyLevelOf } from './dials'
import type { FlashHistorySession } from './finding'
import { flashPartOf, flashRunOf, isFlashPart } from './presentation'

export { HISTORY_SESSIONS } from '../paced/history'

export type FlashHistoryRow = PacedHistoryRow

/** A Flash part's (or a try payload's) old level; from A47 on, the one nearest its run's dials */
function flashLevelOf(part: object): number {
  const run = flashRunOf(part)
  return run ? legacyLevelOf(run.dials) : flashPartOf(part).level
}

/** Rows newest first → the ladder's sessions of Flash, at most 12 */
export function flashLevelSessionsOf(rows: readonly FlashHistoryRow[]): LevelSession[] {
  return pacedLevelSessionsOf(rows, {
    isPart: isFlashPart,
    levelOf: flashLevelOf,
  })
}

function isoOf(value: Date | string): string {
  return typeof value === 'string' ? new Date(value).toISOString() : value.toISOString()
}

/** Rows newest first → Flash's sessions as the next start reads them, at most 12 */
export function flashHistoryOf(rows: readonly FlashHistoryRow[]): FlashHistorySession[] {
  const sessions: FlashHistorySession[] = []
  for (const row of rows) {
    if (sessions.length >= HISTORY_SESSIONS) break
    if (!row.completedAt) continue
    const partIndex = row.parts.findIndex(
      (p) => ((p as { kind?: string }).kind ?? 'arithmetic') === 'arithmetic' && isFlashPart(p)
    )
    if (partIndex < 0) continue
    const counted = normalizeTries(row.id, row.parts, row.results).filter(
      (t) =>
        t.partIndex === partIndex &&
        t.kind === 'first' &&
        isCountedTry(t.result) &&
        !isExcludedTry(t.result)
    )
    if (counted.length === 0) continue
    const run = flashRunOf(row.parts[partIndex])
    const level = (counted[0].result.payload as { level?: unknown } | undefined)?.level
    sessions.push({
      completedAt: isoOf(row.completedAt),
      run,
      level: run ? null : typeof level === 'number' ? flashPartOf({ level }).level : 1,
      gaveUp:
        counted.filter(
          (t) => (t.result.payload as { gaveUp?: unknown } | undefined)?.gaveUp === true
        ).length >= FLASH_FINDING.giveUps,
    })
  }
  return sessions
}
