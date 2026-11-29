/**
 * Friends of 5 and 10's history, as the ladder and the standing read it
 * (A28.8, A34.1): one per completed session that ran the part and holds at
 * least one counted first try of it, newest first, with the level its part
 * ran at, the targets it drilled and those first tries in order (a timeout
 * is a wrong first try). Pure: the planner's one query hands it the rows.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { LevelSession } from '../ladder'
import { FRIENDS_KIND, type FriendsTarget, friendsContentOf } from './content'

/** The ladder reads at most this many sessions (A28.8) */
export const HISTORY_SESSIONS = 12

export interface HistoryRow {
  id: string
  completedAt: Date | string | null
  parts: readonly SessionPart[]
  results: readonly SlotResult[]
}

/** A session of the part: the ladder's, and the targets it drilled */
export interface FriendsSession extends LevelSession {
  targets: FriendsTarget[]
}

function isoOf(value: Date | string): string {
  return typeof value === 'string' ? new Date(value).toISOString() : value.toISOString()
}

/** Rows newest first → the sessions of `presentation`, at most 12 */
export function friendsSessionsOf(
  rows: readonly HistoryRow[],
  presentation: string
): FriendsSession[] {
  const sessions: FriendsSession[] = []
  for (const row of rows) {
    if (sessions.length >= HISTORY_SESSIONS) break
    if (!row.completedAt) continue
    const partIndex = row.parts.findIndex(
      (p) =>
        (p as { kind?: string }).kind === FRIENDS_KIND &&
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
    const content = friendsContentOf(row.parts[partIndex])
    sessions.push({
      sessionId: row.id,
      completedAt: isoOf(row.completedAt),
      level: content.level,
      targets: content.targets,
      firstTries,
    })
  }
  return sessions
}

/**
 * Looks mastered (A34.1 "Standing"): the newest three sessions all ran at
 * the top level and each drilled every target the kid has today, so a new
 * target takes it back to ready
 */
export function friendsLooksMastered(
  history: readonly FriendsSession[],
  steps: number,
  targetsNow: readonly FriendsTarget[]
): boolean {
  if (history.length < 3 || targetsNow.length === 0) return false
  return history
    .slice(0, 3)
    .every((s) => s.level === steps && targetsNow.every((t) => s.targets.includes(t)))
}
