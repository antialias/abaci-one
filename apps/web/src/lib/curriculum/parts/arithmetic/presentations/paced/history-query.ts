/**
 * The paced presentations' one history query (A28.8, A49): the kid's session
 * plans with the slim parts, the results and each row's status. Flash (K8)
 * and Listening (K10) each read their own sessions out of the same rows
 * (`pacedLevelSessionsOf`), so a session build with both on reads them once.
 *
 * - The completed plans, newest `completedAt` first, at most 30: what every
 *   reader reads.
 * - Then the unfinished ones (`abandoned`, `in_progress`), newest made first,
 *   at most 30: only Flash's next start reads them (A49), at its own time
 *   (`flashHistoryOf`). They have their own limit so they never push a
 *   completed plan out of the other readers' rows. An open row has no
 *   `completedAt`, and an abandoned row's is when the next session was made,
 *   so neither is ordered by it.
 *
 * Never a `deleted`, `draft`, `approved` or `recency-refresh` plan.
 * Server-only: it reads the database.
 */

import { and, desc, eq, inArray } from 'drizzle-orm'
import { db, schema } from '@/db'
import type { SessionStatus } from '@/db/schema/session-plans'
import { slimPartsSql } from '../../../../session-report-batch'
import type { PacedHistoryRow } from './history'

/** The plans the history query reads of each kind, completed and unfinished (A28.8) */
const HISTORY_PLANS = 30

/** The statuses of a session a kid left before it was finished (A49) */
const UNFINISHED: SessionStatus[] = ['abandoned', 'in_progress']

const columns = () => ({
  id: schema.sessionPlans.id,
  status: schema.sessionPlans.status,
  completedAt: schema.sessionPlans.completedAt,
  parts: slimPartsSql(),
  results: schema.sessionPlans.results,
})

export async function loadPacedHistoryRows(playerId: string): Promise<PacedHistoryRow[]> {
  const [completed, unfinished] = await Promise.all([
    db
      .select(columns())
      .from(schema.sessionPlans)
      .where(
        and(eq(schema.sessionPlans.playerId, playerId), eq(schema.sessionPlans.status, 'completed'))
      )
      .orderBy(desc(schema.sessionPlans.completedAt))
      .limit(HISTORY_PLANS),
    db
      .select(columns())
      .from(schema.sessionPlans)
      .where(
        and(
          eq(schema.sessionPlans.playerId, playerId),
          inArray(schema.sessionPlans.status, UNFINISHED)
        )
      )
      .orderBy(desc(schema.sessionPlans.createdAt))
      .limit(HISTORY_PLANS),
  ])
  return [...completed, ...unfinished] as PacedHistoryRow[]
}
