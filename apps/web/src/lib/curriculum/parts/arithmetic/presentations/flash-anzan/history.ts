/**
 * Flash's history (A28.8 "The history, named"), read two ways from the
 * planner's one query (the slim parts keep a Flash part's run, A47):
 *
 * - `flashHistoryOf`: the next session's start (`findingOf`, A47 §4): each
 *   session that ran Flash with a counted first try, newest first, with the
 *   run its part ended with (null before A47, its old level then) and
 *   whether its counted first tries held `FLASH_FINDING.giveUps` give-ups or
 *   more (A48 §6). A session the kid left unfinished (`abandoned`, or still
 *   `in_progress`) counts too (A49), so the start screen (the old session
 *   still open) and the session made a moment later (it abandoned) read the
 *   same history. Every session is timed at its newest counted Flash first
 *   try (A50 §3; a completed one with no time that parses, its `completedAt`).
 * - `flashLevelSessionsOf`: the shared ladder's sessions, which Listening
 *   reads for its "opens when Flash reaches level 3" (K10). Completed
 *   sessions only. A session from A47 on reads as the old level nearest the
 *   dials it ended at.
 *
 * A try that used Watch again is right or wrong as judged (A43.1). Pure.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { LevelSession } from '../../../ladder'
import {
  HISTORY_SESSIONS,
  isCompletedRow,
  type PacedHistoryRow,
  pacedLevelSessionsOf,
} from '../paced/history'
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

/** A try's stored time, ms; NaN when it has none that parses */
function msOf(value: unknown): number {
  if (value instanceof Date) return value.getTime()
  return typeof value === 'string' || typeof value === 'number' ? new Date(value).getTime() : NaN
}

/**
 * Rows (A49: completed and unfinished) → Flash's sessions as the next start
 * reads them, newest first by `at`, at most 12
 */
export function flashHistoryOf(rows: readonly FlashHistoryRow[]): FlashHistorySession[] {
  const sessions: FlashHistorySession[] = []
  for (const row of rows) {
    const finished = isCompletedRow(row)
    if (!finished && row.status !== 'abandoned' && row.status !== 'in_progress') continue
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
    // A session's time is its newest counted Flash first try, finished or
    // not (A50 §3): a grown-up's change after the kid's last Flash answer
    // stands either way. Never an unfinished one's `completedAt` (when the
    // next session was made, or none while it is open); a completed one
    // whose tries carry no time that parses falls back to its `completedAt`
    const times = counted.map((t) => msOf(t.result.timestamp)).filter((ms) => !Number.isNaN(ms))
    let at: string
    if (times.length > 0) at = new Date(Math.max(...times)).toISOString()
    else if (finished) at = isoOf(row.completedAt)
    else continue
    const run = flashRunOf(row.parts[partIndex])
    const level = (counted[0].result.payload as { level?: unknown } | undefined)?.level
    sessions.push({
      at,
      finished,
      run,
      level: run ? null : typeof level === 'number' ? flashPartOf({ level }).level : 1,
      gaveUp:
        counted.filter(
          (t) => (t.result.payload as { gaveUp?: unknown } | undefined)?.gaveUp === true
        ).length >= FLASH_FINDING.giveUps,
    })
  }
  return sessions.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, HISTORY_SESSIONS)
}
