/**
 * The report page's server half (A58): a kid's finished sessions from the
 * app's database, the report as of a moment, the stored "Make it the focus"
 * request, and what the latest finished session that carried a request held
 * (`readLean`). Numbers only; the browser writes the words (`words.ts`).
 */

import { and, eq, inArray, sql } from 'drizzle-orm'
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

/**
 * The most stored JSON (in characters) one read brings back. The production
 * database (sqld) refuses an answer over its response limit, 10 MB a
 * statement by default, counted in the text's UTF-8 bytes, and holds every
 * answer in flight to a shared 32 MB: one kid's whole history, about 16 MB,
 * was refused (RESPONSE_TOO_LARGE). So the history is read a page at a
 * time, each page at most this much: at most 8 MB even were every character
 * four bytes, and never more than one page of a report in flight.
 */
export const PAGE_CHARS = 2_000_000

/**
 * Session ids grouped into pages of at most `budget` characters, in the
 * order given. A row larger than the budget is a page on its own, and so is
 * a row whose size cannot be read: it fails safe, a page a row, never one
 * page of everything.
 */
export function pagesOf(
  rows: readonly { id: string; size: unknown }[],
  budget: number
): string[][] {
  const pages: string[][] = []
  let page: string[] = []
  let filled = 0
  for (const { id, size } of rows) {
    const n = sizeOf(size) ?? budget
    if (page.length > 0 && filled + n > budget) {
      pages.push(page)
      page = []
      filled = 0
    }
    page.push(id)
    filled += n
  }
  if (page.length > 0) pages.push(page)
  return pages
}

/** A row's size as the database gives it (a number, or a bigint in `intMode: 'bigint'`); null when it is not one */
function sizeOf(size: unknown): number | null {
  const n = typeof size === 'bigint' ? Number(size) : size
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
}

/**
 * The kid's finished sessions, as the reading takes them: first each row's
 * size (a small answer, though the database still reads each value to
 * measure it), then the rows a page at a time, each page at most `budget`
 * (a row larger than that alone)
 */
export async function finishedSessions(playerId: string, budget = PAGE_CHARS) {
  const t = schema.sessionPlans
  const finished = and(eq(t.playerId, playerId), eq(t.status, 'completed'))
  const sizes = await db
    .select({
      id: t.id,
      size: sql<number>`coalesce(length(${t.parts}), 0) + coalesce(length(${t.results}), 0) + coalesce(length(${t.summary}), 0)`,
    })
    .from(t)
    .where(finished)
  const pages = pagesOf(sizes, budget)
  const rows: Record<string, unknown>[] = []
  for (const ids of pages) {
    const page = await db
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
      .where(and(finished, inArray(t.id, ids)))
    rows.push(...(page as unknown as Record<string, unknown>[]))
  }
  return rows.map((r) => storedSessionOf(r))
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
  if (!tz || tz.length > 64) return 'UTC'
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone
  } catch {
    return 'UTC'
  }
}
