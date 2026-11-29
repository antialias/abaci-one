/**
 * The kid's recent tries across sessions, for readiness, BKT, the linear
 * gate, skill metrics, leaderboards and MCP: the history every reader of
 * past practice shares.
 *
 * A leaf (§8 A31): it reads the session rows and nothing of the planner, so
 * a kind's planner, the seed script and the readers load it without loading
 * `session-planner.ts` or the planner registry. The row's type,
 * `HistoryTry`, stays with the session row's other types in
 * `session-planner.ts` (a type import, erased at runtime).
 */

import { and, desc, inArray, sql } from 'drizzle-orm'
import { db, schema } from '@/db'
import { isCountedTry } from '@/db/schema/session-plan-helpers'
import { evidencePartsOf, resolvedEvidenceOfRow } from '@/db/schema/session-plan-normalize'
import type { ProblemResultWithContext } from './session-planner'

/**
 * Get recent problem results across multiple sessions for skills analysis
 *
 * Returns a flat list of problem results with session context,
 * ordered by most recent first.
 *
 * @param playerId - The player to fetch results for
 * @param sessionCount - Number of recent sessions to include (default 50)
 */
export async function getRecentSessionResults(
  playerId: string,
  sessionCount = 50
): Promise<ProblemResultWithContext[]> {
  const map = await batchGetRecentSessionResults([playerId], sessionCount)
  return map.get(playerId) ?? []
}

/**
 * Batch-fetch recent problem results for multiple players in a single query.
 *
 * Returns a Map<playerId, ProblemResultWithContext[]> with results ordered
 * by timestamp descending (most recent first).
 *
 * @param playerIds - The players to fetch results for
 * @param sessionCountPerPlayer - Max sessions per player (default 50)
 */
export async function batchGetRecentSessionResults(
  playerIds: string[],
  sessionCountPerPlayer = 50
): Promise<Map<string, ProblemResultWithContext[]>> {
  const resultMap = new Map<string, ProblemResultWithContext[]>()
  if (playerIds.length === 0) return resultMap

  // Include both 'completed' sessions and 'recency-refresh' sentinels
  // Recency-refresh sessions contain sentinel records that update lastPracticedAt
  // but are zero-weight for BKT mastery calculation
  //
  // Use .select() instead of .findMany() to skip the massive `parts` column
  // (which contains full problem generation traces, 10-50KB per session).
  // Instead, extract just the partNumber→type mapping via a SQLite JSON subquery.
  const sessions = await db
    .select({
      id: schema.sessionPlans.id,
      playerId: schema.sessionPlans.playerId,
      completedAt: schema.sessionPlans.completedAt,
      results: schema.sessionPlans.results,
      // Extract lightweight [{n: partNumber, t: type, k: kind}, ...] from the
      // parts JSON, in order (a row's `partIndex` is a position in it),
      // instead of fetching the entire parts column with all slots/problems
      partTypeMap: sql<string>`(
        SELECT json_group_array(json_object(
          'n', json_extract(value, '$.partNumber'),
          't', json_extract(value, '$.type'),
          'k', json_extract(value, '$.kind')
        )) FROM json_each(${schema.sessionPlans.parts})
      )`,
    })
    .from(schema.sessionPlans)
    .where(
      and(
        inArray(schema.sessionPlans.playerId, playerIds),
        inArray(schema.sessionPlans.status, ['completed', 'recency-refresh'])
      )
    )
    .orderBy(desc(schema.sessionPlans.completedAt))

  // Cap sessions per player and flatten results with session context
  const sessionCountByPlayer = new Map<string, number>()

  for (const session of sessions) {
    if (!session.completedAt) continue

    const count = sessionCountByPlayer.get(session.playerId) ?? 0
    if (count >= sessionCountPerPlayer) continue
    sessionCountByPlayer.set(session.playerId, count + 1)

    let list = resultMap.get(session.playerId)
    if (!list) {
      list = []
      resultMap.set(session.playerId, list)
    }

    // The parts as the evidence derivation reads them, from the extraction
    const parts = evidencePartsOf(session.partTypeMap)

    for (const result of session.results) {
      // What the row is evidence of and the mode it counts toward: stamped,
      // else derived from its part (§3.1), as the SQL path derives it. A row
      // with none counts toward nothing and is left out, as SQL leaves it:
      // a stamped `null` (recorded, not counted, §1.3), a kind this image
      // does not know (never called 'linear'), and pre-schema fixtures
      // (e.g. validation seed plans) with no `skillsExercised` array.
      const resolved = resolvedEvidenceOfRow(result, parts)
      if (!resolved) continue
      // Practice-only do-overs (Phase 1) carry no evidence for any history
      // reader: readiness, the linear gate, skill metrics, leaderboards, MCP.
      if (!isCountedTry(result)) continue

      list.push({
        ...result,
        sessionId: session.id,
        sessionCompletedAt: session.completedAt,
        ...resolved,
      })
    }
  }

  // Sort each player's results by timestamp descending (most recent first)
  for (const list of resultMap.values()) {
    list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
  }

  return resultMap
}
