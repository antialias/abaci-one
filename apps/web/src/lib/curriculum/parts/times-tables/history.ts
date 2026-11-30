/**
 * Times tables' history, as the ladder, the standing and the table facts
 * read it (A28.8, multiply-divide §4.1). Pure: the planner's one query hands
 * it the rows, newest first.
 *
 * - The ladder's sessions: one per completed session that ran the part and
 *   holds at least one counted first try of it, at most 12, with the level
 *   its part ran at and those first tries in order (a timeout is a wrong
 *   first try).
 * - The table facts (`KidFacts.tableFacts`): every counted first try of the
 *   rows, newest first, by line; a line's standing reads its newest three.
 *   `known` = three seen and all right; `shaky` = seen and not known; a line
 *   never asked is in neither (unseen).
 */

import { isCountedTry, isExcludedTry } from '@/db/schema/session-plan-helpers'
import { normalizeTries } from '@/db/schema/session-plan-normalize'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { LevelSession } from '../ladder'
import {
  TIMES_TABLES_KIND,
  type TimesTablesFact,
  timesTablesContentOf,
  timesTablesPayloadItem,
} from './content'
import { lineIdOf } from './plan'

/** The ladder reads at most this many sessions (A28.8) */
export const HISTORY_SESSIONS = 12

/** A line's standing reads its newest this many first tries (§4.1) */
export const KNOWN_AFTER = 3

export interface HistoryRow {
  id: string
  completedAt: Date | string | null
  parts: readonly SessionPart[]
  results: readonly SlotResult[]
}

/** One counted first try of a line, as the facts read it */
export interface LineTry {
  line: string
  isCorrect: boolean
}

/** A session of the part: the ladder's, and its first tries by line in order */
export interface TimesTablesSession extends LevelSession {
  lineTries: LineTry[]
}

function isoOf(value: Date | string): string {
  return typeof value === 'string' ? new Date(value).toISOString() : value.toISOString()
}

/** Rows newest first → every completed session of `presentation` with a counted first try of it */
export function timesTablesAllSessionsOf(
  rows: readonly HistoryRow[],
  presentation: string
): TimesTablesSession[] {
  const sessions: TimesTablesSession[] = []
  for (const row of rows) {
    if (!row.completedAt) continue
    const partIndex = row.parts.findIndex(
      (p) =>
        (p as { kind?: string }).kind === TIMES_TABLES_KIND &&
        (p as { presentation?: string }).presentation === presentation
    )
    if (partIndex < 0) continue
    const content = timesTablesContentOf(row.parts[partIndex])
    const byId = new Map(content.items.map((i) => [i.itemId, i]))
    const firstTries = normalizeTries(row.id, row.parts, row.results).filter(
      (t) =>
        t.partIndex === partIndex &&
        t.kind === 'first' &&
        isCountedTry(t.result) &&
        !isExcludedTry(t.result)
    )
    // Ended before the part was reached (or every try excluded): not a session of it
    if (firstTries.length === 0) continue
    const lineTries: LineTry[] = []
    for (const t of firstTries) {
      const fact: TimesTablesFact | undefined =
        timesTablesPayloadItem(t.result.payload) ?? byId.get(t.itemId)
      if (fact) lineTries.push({ line: lineIdOf(fact), isCorrect: t.isCorrect })
    }
    sessions.push({
      sessionId: row.id,
      completedAt: isoOf(row.completedAt),
      level: content.level,
      firstTries: firstTries.map((t) => t.isCorrect),
      lineTries,
    })
  }
  return sessions
}

/** The ladder's sessions: the newest 12 */
export function timesTablesSessionsOf(
  sessions: readonly TimesTablesSession[]
): TimesTablesSession[] {
  return sessions.slice(0, HISTORY_SESSIONS)
}

/**
 * The kuku lines by standing (§4.1, amended 2026-11-30), from each line's
 * newest three counted first tries: known = three, all right; shaky = at
 * least one wrong among them (a timeout is wrong); a line seen once or twice
 * and never wrong is in neither (treated as unseen: weight 1 in the drill,
 * allowed in Multiply and Divide). Null when no line was ever asked.
 */
export function tableFactsOf(
  sessions: readonly TimesTablesSession[]
): { known: string[]; shaky: string[] } | null {
  // Each line's first tries, newest first: sessions newest first, a session's last try first
  const newest = new Map<string, boolean[]>()
  for (const session of sessions) {
    for (let i = session.lineTries.length - 1; i >= 0; i--) {
      const { line, isCorrect } = session.lineTries[i]
      const seen = newest.get(line) ?? []
      if (seen.length < KNOWN_AFTER) seen.push(isCorrect)
      newest.set(line, seen)
    }
  }
  if (newest.size === 0) return null
  const known: string[] = []
  const shaky: string[] = []
  for (const [line, seen] of [...newest.entries()].sort(([x], [y]) => x.localeCompare(y))) {
    if (seen.some((right) => !right)) shaky.push(line)
    else if (seen.length >= KNOWN_AFTER) known.push(line)
  }
  return { known, shaky }
}
