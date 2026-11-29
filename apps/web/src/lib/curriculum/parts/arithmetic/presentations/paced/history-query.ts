/**
 * The paced presentations' one history query (A28.8): the kid's completed
 * session plans, newest first, at most 30, with the slim parts and the
 * results. Flash (K8) and Listening (K10) each read their own sessions out
 * of the same rows (`pacedLevelSessionsOf`), so a session build with both
 * on reads them once. Server-only: it reads the database.
 */

import { and, desc, eq } from 'drizzle-orm'
import { db, schema } from '@/db'
import { slimPartsSql } from '../../../../session-report-batch'
import type { PacedHistoryRow } from './history'

/** The plans the history query reads (A28.8) */
const HISTORY_PLANS = 30

export async function loadPacedHistoryRows(playerId: string): Promise<PacedHistoryRow[]> {
  const rows = await db
    .select({
      id: schema.sessionPlans.id,
      completedAt: schema.sessionPlans.completedAt,
      parts: slimPartsSql(),
      results: schema.sessionPlans.results,
    })
    .from(schema.sessionPlans)
    .where(
      and(eq(schema.sessionPlans.playerId, playerId), eq(schema.sessionPlans.status, 'completed'))
    )
    .orderBy(desc(schema.sessionPlans.completedAt))
    .limit(HISTORY_PLANS)
  return rows as PacedHistoryRow[]
}
