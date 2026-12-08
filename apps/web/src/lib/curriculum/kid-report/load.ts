/**
 * The report page's server half (A58): a kid's finished sessions from the
 * app's database, the report as of a moment, the stored "Make it the focus"
 * request, and what the latest finished session that carried a request held
 * (`readLean`). Numbers only; the browser writes the words (`words.ts`).
 */

import { and, eq } from 'drizzle-orm'
import { db, schema } from '@/db'
import { loadNextSessionFocus } from '../plan/preferences'
import { type SessionLean, readLean } from './lean'
import { type KidReport, kidReportAsOf } from './reading'
import { storedSessionOf } from './stored'

/** The stored request, as the page needs it (who asked stays out) */
export interface FocusRequestView {
  id: string
  skillId: string
  /** ISO time, the server's */
  requestedAt: string
}

/** The latest finished session that carried a request, and what it held */
export interface LastLean {
  sessionId: string
  /** Seconds since the epoch */
  completedAt: number
  /** It is the kid's latest finished session */
  isLastSession: boolean
  lean: SessionLean
}

export interface KidReportData {
  report: KidReport
  focusRequest: FocusRequestView | null
  lastLean: LastLean | null
}

/** The kid's finished sessions, as the reading takes them */
async function finishedSessions(playerId: string) {
  const t = schema.sessionPlans
  const rows = await db
    .select({
      id: t.id,
      playerId: t.playerId,
      status: t.status,
      createdAt: t.createdAt,
      startedAt: t.startedAt,
      completedAt: t.completedAt,
      parts: t.parts,
      results: t.results,
      summary: t.summary,
    })
    .from(t)
    .where(and(eq(t.playerId, playerId), eq(t.status, 'completed')))
  return rows.map((r) => storedSessionOf(r as unknown as Record<string, unknown>))
}

/** The report as of `asOf` (seconds since the epoch), the stored request and the last lean */
export async function loadKidReportData(playerId: string, asOf: number): Promise<KidReportData> {
  const [sessions, stored] = await Promise.all([
    finishedSessions(playerId),
    loadNextSessionFocus(playerId),
  ])
  const report = kidReportAsOf(sessions, asOf)

  const finished = sessions
    .filter((s) => s.completedAt !== null && s.completedAt <= asOf)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0) || (a.id < b.id ? 1 : -1))
  let lastLean: LastLean | null = null
  for (const s of finished) {
    const lean = readLean(s)
    if (!lean) continue
    lastLean = {
      sessionId: s.id,
      completedAt: s.completedAt as number,
      isLastSession: s.id === finished[0].id,
      lean,
    }
    break
  }

  return {
    report,
    focusRequest: stored
      ? { id: stored.id, skillId: stored.skillId, requestedAt: stored.requestedAt }
      : null,
    lastLean,
  }
}

/** The zone the browser sent, when it is a real IANA name; else UTC */
export function timeZoneOf(tz: string | null): string {
  if (!tz || tz.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(tz)) return 'UTC'
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone
  } catch {
    return 'UTC'
  }
}
