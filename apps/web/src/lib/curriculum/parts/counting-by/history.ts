/**
 * Counting by's history, as the ladder, the standing and the pace read it
 * (counting by CB4, CB5.2): one per completed session that ran the part and
 * holds at least one counted first try of it, newest first, with the level
 * its part ran at and its first tries as *clean stretches*: a first try is
 * clean when its check-in was right and no check-in on the way in it was off
 * the chain. A right check-in after an off-chain one (a row stored before
 * A39, when a timer asked for them) is a stretch with a slip in it; the ladder sees the slip, the row still reads right. Pure: the
 * planner's one query hands it the rows.
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { FirstTryCredit, LevelSession } from '../ladder'
import {
  COUNTING_KIND,
  countingContentOf,
  countingPayloadItem,
  countingPayloadOnTheWay,
} from './content'
import { countingLevel } from './levels'

/** The ladder reads at most this many sessions (A28.8) */
export const HISTORY_SESSIONS = 12

/** The pace reads the kid's newest this many clean stretches (CB5.2) */
export const PACE_STRETCHES = 12
/** Fewer clean stretches than this: the level's default pace */
export const PACE_MIN_STRETCHES = 3
export const PACE_CLAMP = [3, 15] as const

export interface HistoryRow {
  id: string
  completedAt: Date | string | null
  parts: readonly SessionPart[]
  results: readonly SlotResult[]
}

/** One clean stretch's pace: seconds per addition */
export interface StretchPace {
  secondsPerAddition: number
}

/** A session of the part: the ladder's, and its clean stretches' paces, newest last */
export interface CountingSession extends LevelSession {
  paces: StretchPace[]
}

function isoOf(value: Date | string): string {
  return typeof value === 'string' ? new Date(value).toISOString() : value.toISOString()
}

/**
 * Whether a first try is a clean stretch: right, and every check-in on the
 * way on the chain (since A39 the screen keeps none off it: an off-chain
 * value is the try; rows stored before can hold one)
 */
export function isCleanStretch(t: { isCorrect: boolean; payload: unknown }): boolean {
  return t.isCorrect && countingPayloadOnTheWay(t.payload).every((c) => c.placement.on === true)
}

/**
 * Whether a right first try landed past its stretch's end (A39 as amended:
 * a hop or few too many, on the chain, still right; the server's slip says
 * so)
 */
export function isOvershoot(t: { isCorrect: boolean; payload: unknown }): boolean {
  const slip = (t.payload as { slip?: { slip?: unknown } } | null | undefined)?.slip
  return t.isCorrect && slip?.slip === 'too-many'
}

/**
 * A first try's credit on the ladder: a clean stretch 1 (`true`); a right
 * one past its end half (it holds a kid back from moving up, and never
 * moves her down); anything else 0 (`false`)
 */
export function creditOfStretch(t: { isCorrect: boolean; payload: unknown }): FirstTryCredit {
  if (!isCleanStretch(t)) return false
  return isOvershoot(t) ? 0.5 : true
}

/** Rows newest first → the sessions of `presentation`, at most 12 */
export function countingSessionsOf(
  rows: readonly HistoryRow[],
  presentation: string
): CountingSession[] {
  const sessions: CountingSession[] = []
  for (const row of rows) {
    if (sessions.length >= HISTORY_SESSIONS) break
    if (!row.completedAt) continue
    const partIndex = row.parts.findIndex(
      (p) =>
        (p as { kind?: string }).kind === COUNTING_KIND &&
        (p as { presentation?: string }).presentation === presentation
    )
    if (partIndex < 0) continue
    const tries = normalizeTries(row.id, row.parts, row.results).filter(
      (t) =>
        t.partIndex === partIndex &&
        t.kind === 'first' &&
        isCountedTry(t.result) &&
        !isExcludedTry(t.result)
    )
    // Ended before the part was reached (or every try excluded): not a session of it
    if (tries.length === 0) continue
    const paces: StretchPace[] = []
    // Where a right try past its end left a run: the stretch after it starts
    // there, shorter than the plan's, so it stays out of the pace too
    const overshotAt = new Set<string>()
    for (const t of tries) {
      const item = countingPayloadItem(t.payload)
      const additions = item ? item.count - item.from : 0
      const ms = t.result.responseTimeMs
      const after = item !== null && overshotAt.has(`${item.run}:${item.from}`)
      if (item && isOvershoot(t)) overshotAt.add(`${item.run}:${item.count}`)
      if (!isCleanStretch(t) || isOvershoot(t) || after) continue
      if (additions <= 0 || typeof ms !== 'number' || !(ms > 0)) continue
      paces.push({ secondsPerAddition: ms / 1000 / additions })
    }
    sessions.push({
      sessionId: row.id,
      completedAt: isoOf(row.completedAt),
      level: countingContentOf(row.parts[partIndex]).level,
      firstTries: tries.map((t) => creditOfStretch(t)),
      paces,
    })
  }
  return sessions
}

/**
 * The pace a new part budgets from (CB5.2): the median seconds per addition
 * over the kid's newest twelve clean stretches (any level), clamped to 3–15;
 * with fewer than three, the level's default
 */
export function secondsPerAdditionOf(history: readonly CountingSession[], level: number): number {
  const paces: number[] = []
  for (const session of history) {
    // Within a session, its last stretches first
    for (let i = session.paces.length - 1; i >= 0 && paces.length < PACE_STRETCHES; i--) {
      paces.push(session.paces[i].secondsPerAddition)
    }
    if (paces.length >= PACE_STRETCHES) break
  }
  if (paces.length < PACE_MIN_STRETCHES) return countingLevel(level).defaultSecondsPerAddition
  const sorted = [...paces].sort((a, b) => a - b)
  const mid = sorted.length / 2
  const median =
    sorted.length % 2 === 1 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2
  return Math.min(PACE_CLAMP[1], Math.max(PACE_CLAMP[0], median))
}
