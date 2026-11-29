/**
 * Flash's history (A28.8 "The history, named"), as the shared ladder reads
 * it: one per completed session that ran a Flash part and holds at least one
 * counted first try of it, newest first, with the level the part ran at and
 * those first tries in order (a session ended before the part does not
 * count, as K7's E1). Pure: the planner's one query hands it the rows.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { LevelSession } from '../../../ladder'
import { flashPartOf, isFlashPart } from './presentation'

/** The ladder reads at most this many sessions (A28.8) */
export const HISTORY_SESSIONS = 12

export interface FlashHistoryRow {
  id: string
  completedAt: Date | string | null
  parts: readonly SessionPart[]
  results: readonly SlotResult[]
}

function isoOf(value: Date | string): string {
  return typeof value === 'string' ? new Date(value).toISOString() : value.toISOString()
}

/**
 * The level a session's part ran at: its tries' `payload.level`, which
 * repeats the part's (the history's slim parts carry no level), else the
 * part's own
 */
function levelOf(part: SessionPart, firstTry: SlotResult): number {
  const level = (firstTry.payload as { level?: unknown } | undefined)?.level
  return typeof level === 'number' ? flashPartOf({ level }).level : flashPartOf(part).level
}

/** Rows newest first → the ladder's sessions of Flash, at most 12 */
export function flashLevelSessionsOf(rows: readonly FlashHistoryRow[]): LevelSession[] {
  const sessions: LevelSession[] = []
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
    sessions.push({
      sessionId: row.id,
      completedAt: isoOf(row.completedAt),
      level: levelOf(row.parts[partIndex], counted[0].result),
      firstTries: counted.map((t) => t.isCorrect),
    })
  }
  return sessions
}
