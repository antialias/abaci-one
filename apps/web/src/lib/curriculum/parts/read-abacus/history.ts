/**
 * Read the abacus's history (A28.8 "The history, named"), as the ladder
 * reads it: one per completed session that ran this plan key and holds at
 * least one counted first try of it, newest first, with the level its part
 * ran at and those first tries in order. A session ended early is stored as
 * `completed` too: one that never reached the part does not count. Pure: the
 * planner's one query hands it the rows.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { FirstTryCredit, LevelSession } from '../ladder'
import { READ_ABACUS_KIND, readAbacusAgainOf, readAbacusContentOf } from './content'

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

/**
 * A first try's credit on the ladder (A38): a right try that looked again
 * is half a right try, a wrong one that did is none; a try that never
 * tapped Again is right or wrong as judged
 */
function creditOf(isCorrect: boolean, payload: unknown): FirstTryCredit {
  if (readAbacusAgainOf(payload) === undefined) return isCorrect
  return isCorrect ? 0.5 : 0
}

/** Rows newest first → the ladder's sessions of `presentation`, at most 12 */
export function levelSessionsOf(rows: readonly HistoryRow[], presentation: string): LevelSession[] {
  const sessions: LevelSession[] = []
  for (const row of rows) {
    if (sessions.length >= HISTORY_SESSIONS) break
    if (!row.completedAt) continue
    const partIndex = row.parts.findIndex(
      (p) =>
        (p as { kind?: string }).kind === READ_ABACUS_KIND &&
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
      .map((t) => creditOf(t.isCorrect, t.result.payload))
    // Ended before the part was reached (or every try excluded): not a session of it
    if (firstTries.length === 0) continue
    sessions.push({
      sessionId: row.id,
      completedAt: isoOf(row.completedAt),
      level: readAbacusContentOf(row.parts[partIndex]).level,
      firstTries,
    })
  }
  return sessions
}
