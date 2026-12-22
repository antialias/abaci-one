import 'server-only'

import { createHash } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { db } from '@/db'
import { legacyTryFieldsOfProjection } from '@/db/schema/legacy-try-fields'
import {
  type EvidencePart,
  evidencePartsOf,
  resolvedEvidenceOfRow,
} from '@/db/schema/session-plan-normalize'
import type { SlotResult, TryKind } from '@/db/schema/session-plans'
import { metrics } from '@/lib/metrics'
import { readEvidenceCache, writeEvidenceCache } from './evidence-cache'
import type { BktEvidence } from './types'

/**
 * Keep each libSQL response comfortably below the server response-size cap,
 * even for accounts with many students and long practice histories.
 */
export const BKT_EVIDENCE_SESSION_CHUNK_SIZE = 200

/** One recent session, before its answers are read. */
interface RecentSession {
  playerId: string
  sessionId: string
  rowVersion: number
}

/** What the projection makes of one session's row: the unit the cache holds. */
interface ProjectedSession {
  evidenceJson: string | null
  partTypeMap: string | null
}

interface RawProjectedEvidence {
  skillsExercised?: unknown
  timestamp?: unknown
  isCorrect?: unknown
  responseTimeMs?: unknown
  hadHelp?: unknown
  masteryWeight?: unknown
  source?: unknown
  originalSource?: unknown
  timingReview?: unknown
  partNumber?: unknown
  partIndex?: unknown
  /** The stamped envelope's evidence (JSON null when stamped null) */
  evidence?: unknown
  /** `json_type(value, '$.evidence')`: 'null' = stamped null, absent (NULL) = not stamped */
  evidenceType?: unknown
  kind?: unknown
  round?: unknown
  practiceOnly?: unknown
  /** The legacy try fields, read only through `legacyTryFieldsOfProjection` */
  [legacyField: string]: unknown
  voided?: unknown
}

function parseJsonArray(value: string | null): unknown[] {
  if (!value) return []

  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function optionalTryKind(value: unknown): TryKind | undefined {
  return value === 'first' || value === 'retry' || value === 'do_over' ? value : undefined
}

function optionalSource(value: unknown): SlotResult['source'] {
  if (
    value === 'practice' ||
    value === 'recency-refresh' ||
    value === 'teacher-corrected' ||
    value === 'teacher-excluded'
  ) {
    return value
  }
  return undefined
}

function normalizeTimestamp(value: unknown): Date | string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value)
  return null
}

function toBktEvidence(
  raw: RawProjectedEvidence,
  parts: readonly EvidencePart[]
): BktEvidence | null {
  // What the row is evidence of and its mode, derived as the in-JS history
  // derives it (`resolvedEvidenceOfRow`): stamped (`json_type` tells a
  // stamped null from no stamp), else from its part (§3.1)
  const stamped = raw.evidenceType !== null && raw.evidenceType !== undefined
  const resolved = resolvedEvidenceOfRow(
    {
      skillsExercised: raw.skillsExercised,
      partNumber: optionalNumber(raw.partNumber),
      partIndex: optionalNumber(raw.partIndex),
      ...(stamped ? { evidence: raw.evidence } : {}),
    } as SlotResult,
    parts
  )
  if (!resolved) return null
  const { evidence, mode } = resolved

  const timestamp = normalizeTimestamp(raw.timestamp)
  if (!timestamp) return null

  // Practice-only do-overs carry no evidence (the server's stamp; never derived)
  const practiceOnly = raw.practiceOnly === true || raw.practiceOnly === 1
  if (practiceOnly) return null
  // Voided tries (worksheet unapproval, Phase 3a) count nowhere
  if (raw.voided === true || raw.voided === 1) return null

  const timingReview =
    raw.timingReview && typeof raw.timingReview === 'object'
      ? (raw.timingReview as SlotResult['timingReview'])
      : undefined

  return {
    evidence,
    mode,
    timestamp,
    isCorrect: raw.isCorrect === true || raw.isCorrect === 1,
    responseTimeMs: optionalNumber(raw.responseTimeMs) ?? 0,
    hadHelp: raw.hadHelp === true || raw.hadHelp === 1,
    masteryWeight: optionalNumber(raw.masteryWeight),
    // What compute-bkt's evidenceWeightOf reads to weigh a wrong row, as the
    // in-JS history path hands it the whole row (Phase 1w, retroactive): the
    // stamps, and for a legacy row its legacy fields, which only the
    // normalizer reads (Phase 6a). Practice-only is the stamp above, never
    // the normalizer's derived flag (§1.2).
    kind: optionalTryKind(raw.kind),
    round: optionalNumber(raw.round),
    ...legacyTryFieldsOfProjection(raw),
    source: optionalSource(raw.source),
    originalSource: optionalSource(raw.originalSource),
    timingReview,
  }
}

/**
 * The two columns read out of a session's row. Costly: SQLite parses each
 * answer once per field, seconds in all for a long history on the house's
 * server, so what it returns is cached per session.
 */
const PROJECTION = `
(
  SELECT json_group_array(json_object(
    'skillsExercised', json_extract(value, '$.skillsExercised'),
    'timestamp', json_extract(value, '$.timestamp'),
    'isCorrect', json_extract(value, '$.isCorrect'),
    'responseTimeMs', json_extract(value, '$.responseTimeMs'),
    'hadHelp', json_extract(value, '$.hadHelp'),
    'masteryWeight', json_extract(value, '$.masteryWeight'),
    'source', json_extract(value, '$.source'),
    'originalSource', json_extract(value, '$.originalSource'),
    'timingReview', json_extract(value, '$.timingReview'),
    'partNumber', json_extract(value, '$.partNumber'),
    'partIndex', json_extract(value, '$.partIndex'),
    'evidence', json_extract(value, '$.evidence'),
    'evidenceType', json_type(value, '$.evidence'),
    'kind', json_extract(value, '$.kind'),
    'round', json_extract(value, '$.round'),
    'practiceOnly', json_extract(value, '$.practiceOnly'),
    'isRetry', json_extract(value, '$.isRetry'),
    'epochNumber', json_extract(value, '$.epochNumber'),
    'isManualRedo', json_extract(value, '$.isManualRedo'),
    'voided', json_extract(value, '$.voided')
  ))
  FROM json_each(session_plans.results)
) AS evidenceJson,
(
  SELECT json_group_array(json_object(
    'n', json_extract(value, '$.partNumber'),
    't', json_extract(value, '$.type'),
    'k', json_extract(value, '$.kind')
  ))
  FROM json_each(session_plans.parts)
) AS partTypeMap
`

/**
 * Names the projection in cache keys, so changing the SQL above starts a fresh
 * set of entries. The rows are cached as SQL returned them: `toBktEvidence`
 * runs on every read, and may change without touching the cache.
 */
const PROJECTION_ID = createHash('sha256').update(PROJECTION).digest('hex').slice(0, 12)

function cacheKeyOf(sessionId: string, rowVersion: number): string {
  return `bkt-evidence:${PROJECTION_ID}:${sessionId}:${rowVersion}`
}

/** Each player's most recent finished sessions, newest first; none of their answers. */
async function listRecentSessions(
  playerIds: readonly string[],
  sessionCountPerPlayer: number
): Promise<RecentSession[]> {
  return db.all<RecentSession>(sql`
    WITH ranked_sessions AS (
      SELECT
        id,
        ROW_NUMBER() OVER (
          PARTITION BY player_id
          ORDER BY completed_at DESC, id DESC
        ) AS session_rank
      FROM session_plans
      WHERE player_id IN (${idList(playerIds)})
        AND status IN ('completed', 'recency-refresh')
        AND completed_at IS NOT NULL
    )
    SELECT
      session_plans.player_id AS playerId,
      session_plans.id AS sessionId,
      session_plans.row_version AS rowVersion
    FROM ranked_sessions
    INNER JOIN session_plans ON session_plans.id = ranked_sessions.id
    WHERE ranked_sessions.session_rank <= ${sessionCountPerPlayer}
    ORDER BY session_plans.completed_at DESC, session_plans.id DESC
  `)
}

function idList(ids: readonly string[]) {
  return sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `
  )
}

/** Read sessions' answers from their rows, in bounded sequential chunks, and cache them. */
async function projectSessions(
  sessionIds: readonly string[]
): Promise<Map<string, ProjectedSession>> {
  const projected = new Map<string, ProjectedSession>()

  for (let offset = 0; offset < sessionIds.length; offset += BKT_EVIDENCE_SESSION_CHUNK_SIZE) {
    const chunk = sessionIds.slice(offset, offset + BKT_EVIDENCE_SESSION_CHUNK_SIZE)
    const rows = await db.all<ProjectedSession & { sessionId: string; rowVersion: number }>(sql`
      SELECT
        id AS sessionId,
        row_version AS rowVersion,
        ${sql.raw(PROJECTION)}
      FROM session_plans
      WHERE id IN (${idList(chunk)})
    `)

    const entries = new Map<string, string>()
    for (const { sessionId, rowVersion, evidenceJson, partTypeMap } of rows) {
      const session: ProjectedSession = { evidenceJson, partTypeMap }
      projected.set(sessionId, session)
      // Under the version read with the answers, which may be newer than the listed one
      entries.set(cacheKeyOf(sessionId, rowVersion), JSON.stringify(session))
    }
    writeEvidenceCache(entries)
  }

  return projected
}

/**
 * Load only the attempt fields used by BKT for each player's recent sessions.
 *
 * The per-player limit is applied inside SQLite before any answer is read. A
 * session already seen comes from the cache; only new and changed ones are
 * read from their rows.
 */
export async function batchGetRecentBktEvidence(
  playerIds: readonly string[],
  sessionCountPerPlayer = 100
): Promise<Map<string, BktEvidence[]>> {
  const resultMap = new Map<string, BktEvidence[]>()
  const uniquePlayerIds = [...new Set(playerIds.filter(Boolean))]
  const sessionLimit = Math.max(0, Math.floor(sessionCountPerPlayer))

  if (uniquePlayerIds.length === 0 || sessionLimit === 0) return resultMap

  const sessions = await listRecentSessions(uniquePlayerIds, sessionLimit)
  const cached = await readEvidenceCache(
    sessions.map(({ sessionId, rowVersion }) => cacheKeyOf(sessionId, rowVersion))
  )
  const unseen = sessions.filter(
    ({ sessionId, rowVersion }) => !cached.has(cacheKeyOf(sessionId, rowVersion))
  )
  metrics.practicePicker.bktSessions.inc({ source: 'cache' }, sessions.length - unseen.length)
  metrics.practicePicker.bktSessions.inc({ source: 'database' }, unseen.length)
  metrics.practicePicker.bktChunks.observe(
    Math.ceil(unseen.length / BKT_EVIDENCE_SESSION_CHUNK_SIZE)
  )
  const projected = await projectSessions(unseen.map(({ sessionId }) => sessionId))

  for (const { playerId, sessionId, rowVersion } of sessions) {
    const entry = cached.get(cacheKeyOf(sessionId, rowVersion))
    const session = entry ? (JSON.parse(entry) as ProjectedSession) : projected.get(sessionId)
    // Deleted since it was listed
    if (!session) continue

    const parts = evidencePartsOf(session.partTypeMap)
    let evidence = resultMap.get(playerId)
    if (!evidence) {
      evidence = []
      resultMap.set(playerId, evidence)
    }

    for (const raw of parseJsonArray(session.evidenceJson) as RawProjectedEvidence[]) {
      if (!raw || typeof raw !== 'object') continue
      const normalized = toBktEvidence(raw, parts)
      if (normalized) evidence.push(normalized)
    }
  }

  for (const evidence of resultMap.values()) {
    evidence.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
  }

  return resultMap
}
