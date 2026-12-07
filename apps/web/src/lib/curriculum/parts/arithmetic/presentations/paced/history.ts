/**
 * A paced presentation's history (A28.8 "The history, named"), as the shared
 * ladder reads it, for Flash (K8) and Listening (K10) alike: one per
 * completed session that ran a part of the presentation and holds at least
 * one counted first try of it, newest first, with the level the part ran at
 * and those first tries in order (a session ended before the part does not
 * count, as K7's E1). Completed sessions only: the query's rows also hold
 * the unfinished ones, which only Flash's next start reads (A49), so a
 * reader here goes by `status` (`isCompletedRow`), not by a `completedAt`.
 * Pure: the planner's one query hands it the rows.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SessionPart, SessionStatus, SlotResult } from '@/db/schema/session-plans'
import type { LevelSession } from '../../../ladder'

/** The ladder reads at most this many sessions (A28.8) */
export const HISTORY_SESSIONS = 12

export interface PacedHistoryRow {
  id: string
  /** `completed`, or (A49) `abandoned` / `in_progress`: a session left unfinished */
  status: SessionStatus
  /** When it completed; an abandoned row's is when the next session was made, an open row has none */
  completedAt: Date | string | null
  parts: readonly SessionPart[]
  results: readonly SlotResult[]
}

/** A completed session's row, with its `completedAt` (the readers of completed sessions only) */
export function isCompletedRow(
  row: PacedHistoryRow
): row is PacedHistoryRow & { completedAt: Date | string } {
  return row.status === 'completed' && Boolean(row.completedAt)
}

/** Which parts are the presentation's, and the level a stored part (or a try's payload) says */
export interface PacedHistoryOf {
  isPart(part: SessionPart): boolean
  /** A part-like value's level, clamped to the ladder (1 when it has none) */
  levelOf(part: object): number
}

function isoOf(value: Date | string): string {
  return typeof value === 'string' ? new Date(value).toISOString() : value.toISOString()
}

/**
 * The level a session's part ran at: its tries' `payload.level`, which
 * repeats the part's (the history's slim parts carry no level), else the
 * part's own
 */
function levelOf(of: PacedHistoryOf, part: SessionPart, firstTry: SlotResult): number {
  const level = (firstTry.payload as { level?: unknown } | undefined)?.level
  return typeof level === 'number' ? of.levelOf({ level }) : of.levelOf(part)
}

/** Rows newest first → the ladder's sessions of one presentation, at most 12 */
export function pacedLevelSessionsOf(
  rows: readonly PacedHistoryRow[],
  of: PacedHistoryOf
): LevelSession[] {
  const sessions: LevelSession[] = []
  for (const row of rows) {
    if (sessions.length >= HISTORY_SESSIONS) break
    if (!isCompletedRow(row)) continue
    const partIndex = row.parts.findIndex(
      (p) => ((p as { kind?: string }).kind ?? 'arithmetic') === 'arithmetic' && of.isPart(p)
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
    sessions.push({
      sessionId: row.id,
      completedAt: isoOf(row.completedAt),
      level: levelOf(of, row.parts[partIndex], counted[0].result),
      firstTries: counted.map((t) => t.isCorrect),
    })
  }
  return sessions
}
