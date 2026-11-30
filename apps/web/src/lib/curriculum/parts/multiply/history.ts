/**
 * Multiply's history, as the ladder and the standing read it (A28.8): one
 * per completed session that ran the part and holds at least one counted
 * first try of it, newest first, with the level its part ran at and those
 * first tries in order. Pure: the planner's one query hands it the rows.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { LevelSession } from '../ladder'
import { MULTIPLY_KIND, multiplyContentOf } from './content'

/** The ladder reads at most this many sessions (A28.8) */
export const HISTORY_SESSIONS = 12

export interface HistoryRow {
  id: string
  completedAt: Date | string | null
  parts: readonly SessionPart[]
  results: readonly SlotResult[]
}

function isoOf(value: Date | string): string {
  return typeof value === 'string' ? new Date(value).toISOString() : value.toISOString()
}

/** A session of the part, with the top its part was built under (absent: uncapped) */
export interface MultiplySession extends LevelSession {
  top?: number
}

/** Rows newest first → the sessions of `presentation`, at most 12 */
export function multiplySessionsOf(
  rows: readonly HistoryRow[],
  presentation: string
): MultiplySession[] {
  const sessions: MultiplySession[] = []
  for (const row of rows) {
    if (sessions.length >= HISTORY_SESSIONS) break
    if (!row.completedAt) continue
    const partIndex = row.parts.findIndex(
      (p) =>
        (p as { kind?: string }).kind === MULTIPLY_KIND &&
        (p as { presentation?: string }).presentation === presentation
    )
    if (partIndex < 0) continue
    const firstTries = normalizeTries(row.id, row.parts, row.results)
      .filter(
        (t) =>
          t.partIndex === partIndex &&
          t.kind === 'first' &&
          isCountedTry(t.result) &&
          !isExcludedTry(t.result)
      )
      .map((t) => t.isCorrect)
    // Ended before the part was reached (or every try excluded): not a session of it
    if (firstTries.length === 0) continue
    const content = multiplyContentOf(row.parts[partIndex])
    sessions.push({
      sessionId: row.id,
      completedAt: isoOf(row.completedAt),
      level: content.level,
      firstTries,
      ...(typeof content.top === 'number' ? { top: content.top } : {}),
    })
  }
  return sessions
}
