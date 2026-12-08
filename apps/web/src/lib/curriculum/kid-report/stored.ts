/**
 * A `session_plans` row (from the database or the tool's JSONL) as the report
 * reads it: times in seconds since the epoch, the JSON columns parsed when
 * they arrive as text. Text that will not parse is kept as it is, so the
 * reading finds the session unreadable rather than throwing.
 *
 * Pure: shared by `scripts/kid-report.ts` and the report route.
 */

import type { StoredSessionWithSummary } from './lean'

/** A JSON column as stored; text that will not parse is kept as it is */
function jsonColumn(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function seconds(value: unknown): number | null {
  if (value instanceof Date) return Math.floor(value.getTime() / 1000)
  return typeof value === 'number' ? value : null
}

/** A row as the reading takes it; its summary (the plan's record) rides along when the row has one */
export function storedSessionOf(row: Record<string, unknown>): StoredSessionWithSummary {
  return {
    id: String(row.id),
    playerId: String(row.playerId ?? ''),
    status: String(row.status),
    createdAt: seconds(row.createdAt),
    startedAt: seconds(row.startedAt),
    completedAt: seconds(row.completedAt),
    parts: jsonColumn(row.parts),
    results: jsonColumn(row.results),
    ...(row.summary === undefined ? {} : { summary: jsonColumn(row.summary) }),
  }
}
