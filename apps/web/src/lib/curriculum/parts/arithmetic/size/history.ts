/**
 * Number size's history (number size N2 "The history, named"), as the shared
 * ladder reads it: one per completed session whose parts of one presentation
 * hold at least one counted stretch first try, newest first. A stretch try
 * is one whose stored `payload.size` has a numeric `level` (the server
 * writes it from the slot, whatever the tab sent); the session's level is
 * its first stretch try's, clamped to the ladder. A session with none is
 * skipped, as a session ended before the part is; an unfinished session in
 * the rows is never read (A49: only Flash's next start reads those). Pure: the planner's one
 * history query (`loadPacedHistoryRows`) hands it the rows; the slim parts
 * carry no `size`, which is why the payload does.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SlotResult } from '@/db/schema/session-plans'
import type { LevelSession } from '../../ladder'
import { arithmeticPresentationOf } from '../presentations'
import type { PacedHistoryRow } from '../presentations/paced/history'
import { HISTORY_SESSIONS, isCompletedRow } from '../presentations/paced/history'
import type { SizePresentation } from './entry'
import { SIZE_STEPS } from './levels'

/** A try's stretch level from its stored payload, or null when it is not a stretch try */
export function stretchLevelOf(result: Pick<SlotResult, 'payload'>): number | null {
  const size = (result.payload as { size?: unknown } | undefined)?.size
  if (typeof size !== 'object' || size === null) return null
  const level = (size as { level?: unknown }).level
  return typeof level === 'number' && Number.isFinite(level) ? level : null
}

function isoOf(value: Date | string): string {
  return typeof value === 'string' ? new Date(value).toISOString() : value.toISOString()
}

/** Rows newest first → the ladder's sessions of one presentation's stretch tries, at most 12 */
export function sizeLevelSessionsOf(
  rows: readonly PacedHistoryRow[],
  presentation: SizePresentation
): LevelSession[] {
  const sessions: LevelSession[] = []
  for (const row of rows) {
    if (sessions.length >= HISTORY_SESSIONS) break
    if (!isCompletedRow(row)) continue
    // Every arithmetic part of the presentation (Linear's half-and-half is two)
    const partIndexes = new Set<number>()
    row.parts.forEach((p, i) => {
      if (((p as { kind?: string }).kind ?? 'arithmetic') !== 'arithmetic') return
      if (arithmeticPresentationOf(p) === presentation) partIndexes.add(i)
    })
    if (partIndexes.size === 0) continue
    const stretch = normalizeTries(row.id, row.parts, row.results).filter(
      (t) =>
        partIndexes.has(t.partIndex) &&
        t.kind === 'first' &&
        isCountedTry(t.result) &&
        !isExcludedTry(t.result) &&
        stretchLevelOf(t.result) !== null
    )
    if (stretch.length === 0) continue
    const level = stretchLevelOf(stretch[0].result) as number
    sessions.push({
      sessionId: row.id,
      completedAt: isoOf(row.completedAt),
      level: Math.min(SIZE_STEPS, Math.max(1, Math.round(level))),
      firstTries: stretch.map((t) => t.isCorrect),
    })
  }
  return sessions
}
