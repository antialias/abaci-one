/**
 * Session Planner - builds a practice session from a practice plan, and keeps
 * the session row (its flow, its tries, its results)
 *
 * `generateSessionPlan` is the kind-blind host of practice-kinds A28.2: it
 * canonicalizes the plan, loads every registered planner's context
 * (`parts/planner-registry.ts`), reads each part's standing through its
 * kind's planner, allots the minutes (`plan/minutes.ts`), asks each running
 * part's planner for its session parts, and writes the trace. What a kind's
 * session parts hold (arithmetic: its slots, skills, purposes and term
 * counts) is the kind's own: `parts/arithmetic/{planner,plan}.ts`.
 */

import { createId } from '@paralleldrive/cuid2'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db, schema } from '@/db'
import type { PlanPart, PracticePlan } from '@/db/schema/player-session-preferences'
import { isCountedTry } from '@/db/schema/session-plan-helpers'
import { evidencePartsOf, resolvedEvidenceOfRow } from '@/db/schema/session-plan-normalize'
import {
  calculateSessionHealth,
  DEFAULT_GAME_BREAK_SETTINGS,
  DEFAULT_PLAN_CONFIG,
  type GameBreakSettings,
  type NewSessionPlan,
  type PartSummary,
  type PlanGenerationConfig,
  type SessionHealth,
  type SessionPart,
  type SessionPlan,
  type SessionSummary,
  type SkippedPart,
  type SlotResult,
  type TryEvidence,
} from '@/db/schema/session-plans'
import type { GameResultsReport } from '@/lib/arcade/game-sdk/types'
import { revokeSharesForSession } from '@/lib/session-share'
import { DEFAULT_PROBLEM_GENERATION_MODE, type ProblemGenerationMode } from './config'
import type { Standing } from './parts/kind'
import {
  type AnyPartPlanner,
  type LoadRequest,
  loadPlanners,
  type PartOutline,
  type PlannedPart,
  type PlanRequest,
  type PlanSpec,
  partPlanners,
  sessionFieldsOf,
  standingOf,
} from './parts/planner-registry'
import { presentationLabelOf } from './parts/presentations'
import { isPartPlayable, plannedItemCount } from './parts/registry'
import { allotMinutes, displayMinutes, FLOOR_MINUTES } from './plan/minutes'
import { canonicalize, planFromLegacy, planKey, settingsOf } from './plan/practice-plan'
import { loadPreferences, planOfPreferences } from './plan/preferences'
import type { PlanSource, PlanTrace, PlanTracePart, PlanTraceSatOut } from './plan/trace'
import { noWrite, setPlanFields, withRowCas } from './row-cas'
import {
  applyFlowEvent,
  CLIENT_FLOW_EVENT_TYPES,
  type ClientFlowEvent,
  InvalidFlowTransitionError,
  type SessionFlowEvent,
} from './session-flow'
import type { SessionMode } from './session-mode'
import { describeSkippedPart, legacySkippedParts } from './skipped-parts'

// ============================================================================
// Plan Generation
// ============================================================================

/**
 * Which session parts to include in the generated plan
 */
export interface EnabledParts {
  abacus: boolean
  visualization: boolean
  linear: boolean
}

export interface GenerateSessionPlanOptions {
  playerId: string
  durationMinutes: number
  config?: Partial<PlanGenerationConfig>
  /**
   * The practice plan to build the session from (practice-kinds A28.2): the
   * start screen's draft, MCP's or the dev route's. When absent, an older
   * tab's `enabledParts` / `config.partTimeWeights` derive one; else the
   * kid's stored plan (A28.1's precedence).
   */
  plan?: PracticePlan
  /** Where the plan came from, for the trace, when the caller knows better than the precedence ('mcp', 'debug') */
  planSource?: PlanSource
  /** An older tab's toggles; with `config.partTimeWeights` they derive the plan when `plan` is absent */
  enabledParts?: EnabledParts
  confidenceThreshold?: number
  problemGenerationMode?: ProblemGenerationMode
  sessionMode?: SessionMode
  gameBreakSettings?: GameBreakSettings
  /** Override the number of problems per part (for debug/testing) */
  overrideProblemsPerPart?: number
  /** When true, shuffle problem purposes within each part (default: true) */
  shufflePurposes?: boolean
  /** Comfort level adjustment from problem length preference (shorter=-0.3, recommended=0, longer=+0.2) */
  comfortAdjustment?: number
  /** Optional progress callback for background task integration */
  onProgress?: (event: SessionPlanProgressEvent) => void
}

/** Progress events emitted during session plan generation */
export type SessionPlanProgressEvent =
  | { type: 'plan_loading_data'; message: string }
  | { type: 'plan_analyzing_skills'; message: string; skillCount: number }
  | {
      type: 'plan_structure_ready'
      message: string
      parts: Array<{ type: string; problemCount: number }>
      /**
       * Requested parts that sat out, limited to the reasons every bundle can
       * name (`legacySkippedParts`): an open tab on the previous bundle reads
       * this and looks the reason up in its own table.
       */
      skippedParts?: SkippedPart[]
      /** Every part that sat out, `too-short` included; this bundle reads it when present */
      satOut?: SkippedPart[]
    }
  | {
      type: 'plan_generating_problem'
      partType: string
      partLabel: string
      current: number
      total: number
    }
  | { type: 'plan_part_complete'; partType: string; problemCount: number; durationMs: number }
  | { type: 'plan_saving'; message: string }
  | {
      type: 'plan_complete'
      planId: string
      timing: {
        totalMs: number
        loadDataMs: number
        bktMs: number
        parts: Array<{
          type: string
          totalMs: number
          problemCount: number
          avgProblemMs: number
        }>
        saveMs: number
      }
    }

/**
 * Error thrown when a player already has an active session
 */
export class ActiveSessionExistsError extends Error {
  code = 'ACTIVE_SESSION_EXISTS' as const
  existingSession: SessionPlan

  constructor(existingSession: SessionPlan) {
    super('An active session already exists for this player')
    this.name = 'ActiveSessionExistsError'
    this.existingSession = existingSession
  }
}

/**
 * Error thrown when trying to generate a session for a student with no skills enabled
 */
export class NoSkillsEnabledError extends Error {
  code = 'NO_SKILLS_ENABLED' as const

  constructor() {
    super(
      'Cannot generate a practice session: no skills are enabled for this student. ' +
        'Please enable at least one skill in the skill selector before starting a session.'
    )
    this.name = 'NoSkillsEnabledError'
  }
}

/**
 * Error thrown when every requested part type gates out (e.g. abacus was disabled
 * by the caller and there are no visual-ready / linear-ready skills). Previously
 * this produced a 0-part plan that crashed downstream with a NaN weight.
 */
export class NoEligiblePartsError extends Error {
  code = 'NO_ELIGIBLE_PARTS' as const
  /** Why each requested part was gated out — the same reasons a successful plan reports. */
  skippedParts: SkippedPart[]

  constructor(skippedParts: SkippedPart[] = []) {
    const detail =
      skippedParts.length > 0 ? ` ${skippedParts.map(describeSkippedPart).join('. ')}.` : ''
    super(
      'Cannot generate a practice session: none of the requested part types have ' +
        `eligible skills.${detail} Enable abacus practice, or advance skills to visual/linear readiness.`
    )
    this.skippedParts = skippedParts
    this.name = 'NoEligiblePartsError'
  }
}

/**
 * Generate a session plan for a student from a practice plan (A28.2)
 *
 * @throws {ActiveSessionExistsError} If the player already has an active session that hasn't timed out
 * @throws {NoSkillsEnabledError} If the player has no skills enabled for practice (arithmetic's load)
 * @throws {NoEligiblePartsError} If every part of the plan sits out
 */
export async function generateSessionPlan(
  options: GenerateSessionPlanOptions
): Promise<SessionPlan> {
  const {
    playerId,
    durationMinutes,
    config: configOverrides,
    enabledParts,
    problemGenerationMode = DEFAULT_PROBLEM_GENERATION_MODE,
    sessionMode,
    gameBreakSettings = DEFAULT_GAME_BREAK_SETTINGS,
    overrideProblemsPerPart,
    shufflePurposes = true,
    comfortAdjustment = 0,
    onProgress,
  } = options

  const totalStartTime = performance.now()
  const config = { ...DEFAULT_PLAN_CONFIG, ...configOverrides }

  // Check for existing active session (one active session per kid rule)
  const existingActive = await getActiveSessionPlan(playerId)
  if (existingActive) {
    const sessionAgeMs = Date.now() - new Date(existingActive.createdAt).getTime()
    const timeoutMs = config.sessionTimeoutHours * 60 * 60 * 1000

    if (sessionAgeMs > timeoutMs) {
      // Session has timed out - auto-abandon it
      await abandonSessionPlan(existingActive.id)
    } else {
      // Session is still active - throw error with session data
      throw new ActiveSessionExistsError(existingActive)
    }
  }

  // The plan (A28.1's precedence): the body's; an older tab's toggles and
  // weights; the kid's stored plan; derived from the stored weights or the
  // defaults'.
  let requestedPlan: PracticePlan
  let planSource: PlanSource
  if (options.plan) {
    requestedPlan = options.plan
    planSource = options.planSource ?? 'body'
  } else if (enabledParts !== undefined || configOverrides?.partTimeWeights !== undefined) {
    requestedPlan = planFromLegacy(enabledParts, config.partTimeWeights)
    planSource = options.planSource ?? 'legacy-body'
  } else {
    const stored = planOfPreferences(await loadPreferences(playerId))
    requestedPlan = stored.plan
    planSource = stored.source
  }
  const { plan: practicePlan, dropped } = canonicalize(requestedPlan)

  onProgress?.({ type: 'plan_loading_data', message: 'Loading student data...' })

  // 1. Every registered planner's context (A28.2), in one `Promise.all`, and
  // the facts they tell each other. A planner reports its own progress; the
  // host keeps each built part's timing for `plan_complete`. No callback
  // without the caller's: a planner yields to the event loop only for one.
  const partTimings: Array<{
    type: string
    totalMs: number
    problemCount: number
    avgProblemMs: number
  }> = []
  const loadRequest: LoadRequest = {
    durationMinutes,
    config,
    confidenceThreshold: options.confidenceThreshold,
    problemGenerationMode,
    sessionMode,
    shufflePurposes,
    comfortAdjustment,
    overrideProblemsPerPart,
    onProgress: onProgress
      ? (event) => {
          if (event.type === 'plan_part_complete') {
            partTimings.push({
              type: event.partType,
              totalMs: event.durationMs,
              problemCount: event.problemCount,
              avgProblemMs: event.problemCount > 0 ? event.durationMs / event.problemCount : 0,
            })
          }
          onProgress(event)
        }
      : undefined,
  }
  const loadStart = performance.now()
  const loaded = await loadPlanners(playerId, new Date(), loadRequest)
  const hostLoadMs = performance.now() - loadStart
  const request: PlanRequest = { ...loadRequest, facts: loaded.facts }

  // 2. Which plan parts run: each part's standing through its kind's planner
  // (a `not-yet` part sits out), then the minutes (A28.3), where a part under
  // the floor sits out. A count fixed by `overrideProblemsPerPart` does not
  // follow the minutes, so it has no floor.
  const standings: Record<string, Standing> = {}
  const satOut: PlanTraceSatOut[] = dropped.map((d) =>
    d.detail ? { key: d.key, reason: d.reason, detail: d.detail } : { key: d.key, reason: d.reason }
  )
  const skippedParts: SkippedPart[] = []
  const candidates: PlanPart[] = []
  for (const planPart of practicePlan.parts) {
    const key = planKey(planPart)
    const standing = standingOf(loaded, planPart.kind, planPart.presentation)
    if (!standing) {
      satOut.push({ key, reason: 'unknown', detail: 'no planner' })
      continue
    }
    standings[key] = standing
    if (standing.state === 'not-yet') {
      const reason = standing.code as SkippedPart['reason']
      satOut.push({ key, reason: reason as PlanTraceSatOut['reason'] })
      skippedParts.push({ type: planPart.presentation as SkippedPart['type'], reason, key })
      continue
    }
    candidates.push(planPart)
  }

  const floorMinutes = overrideProblemsPerPart !== undefined ? 0 : FLOOR_MINUTES
  const allotted = allotMinutes(
    candidates.map((p) => ({ key: planKey(p), share: p.share })),
    durationMinutes,
    floorMinutes
  )
  for (const out of allotted.satOut) {
    const planPart = candidates.find((p) => planKey(p) === out.key)!
    const detail = `too short at ${durationMinutes} min`
    satOut.push({ key: out.key, reason: 'too-short', detail })
    skippedParts.push({
      type: planPart.presentation as SkippedPart['type'],
      reason: 'too-short',
      key: out.key,
      detail,
    })
  }

  // Every plan part sat out (e.g. abacus left out and no visual/linear skills).
  // Fail loudly instead of persisting a 0-part plan.
  if (allotted.running.length === 0) {
    throw new NoEligiblePartsError(skippedParts)
  }

  // 3. Each running plan part's spec, and its session parts' outline (fast)
  // for the progress report, before any is built
  const specs: Array<{ planner: AnyPartPlanner; ctx: unknown; spec: PlanSpec }> = []
  const previewParts: PartOutline[] = []
  let firstPartNumber = 1
  for (const allotment of allotted.running) {
    const planPart = candidates.find((p) => planKey(p) === allotment.key)!
    const planner = partPlanners().get(planPart.kind)!
    const ctx = loaded.contexts.get(planPart.kind)
    const spec: PlanSpec = {
      part: planPart,
      firstPartNumber,
      minutes: allotment.minutes,
      fraction: allotment.fraction,
      level: null,
    }
    const outline = planner.outline(spec, ctx, request)
    specs.push({ planner, ctx, spec })
    previewParts.push(...outline)
    firstPartNumber += outline.length
  }

  onProgress?.({
    type: 'plan_structure_ready',
    message: `Generating ${previewParts.reduce((s, p) => s + p.problemCount, 0)} problems...`,
    parts: previewParts,
    skippedParts: legacySkippedParts(skippedParts),
    satOut: skippedParts,
  })

  // 4. The session parts, plan part by plan part, in order
  const parts: PlannedPart[] = []
  const sessionPartsOf: number[][] = []
  for (const { planner, ctx, spec } of specs) {
    const built = await planner.plan(spec, ctx, request)
    parts.push(...built)
    sessionPartsOf.push(built.map((part) => part.partNumber))
  }

  // 5. Build summary, with the trace of how the plan became these parts (A28.9)
  const traceParts: PlanTracePart[] = allotted.running.map((allotment, i) => {
    const planPart = specs[i].spec.part
    return {
      key: allotment.key,
      share: allotment.share,
      minutes: allotment.minutes,
      estimatedMinutes: displayMinutes(allotment.minutes),
      gameAfter: planPart.gameAfter,
      level: null,
      settings: settingsOf(planPart) ?? null,
      sessionParts: sessionPartsOf[i],
    }
  })
  const composition: PlanTrace = {
    version: 1,
    source: planSource,
    durationMinutes,
    floorMinutes,
    plan: practicePlan,
    parts: traceParts,
    satOut,
    standing: standings,
  }
  const fields = sessionFieldsOf(loaded)
  const summary: SessionSummary = {
    ...buildSummary(parts, fields.focusDescription, durationMinutes, skippedParts),
    composition,
  }

  // 6. Calculate total problems
  const totalProblemCount = parts.reduce((sum, part) => sum + plannedItemCount(part), 0)

  onProgress?.({ type: 'plan_saving', message: 'Saving session plan...' })
  const saveStart = performance.now()

  const plan: NewSessionPlan = {
    id: createId(),
    playerId,
    targetDurationMinutes: durationMinutes,
    estimatedProblemCount: totalProblemCount,
    avgTimePerProblemSeconds: fields.avgTimePerProblemSeconds ?? config.defaultSecondsPerProblem,
    gameBreakSettings,
    // The column's type is arithmetic's part; every kind's part is a StoredPart (A14)
    parts: parts as unknown as SessionPart[],
    summary,
    masteredSkillIds: fields.masteredSkillIds ?? [],
    status: 'draft',
    currentPartIndex: 0,
    sessionHealth: null,
    adjustments: [],
    results: [],
    createdAt: new Date(),
  }

  const [savedPlan] = await db.insert(schema.sessionPlans).values(plan).returning()

  const saveMs = performance.now() - saveStart
  const totalMs = performance.now() - totalStartTime
  const loadDataMs = fields.loadDataMs ?? hostLoadMs
  const bktMs = fields.bktMs ?? 0

  const timing = {
    totalMs,
    loadDataMs,
    bktMs,
    parts: partTimings,
    saveMs,
  }

  if (process.env.DEBUG_SESSION_PLANNER === 'true') {
    console.log(
      `[SessionPlanner] Timing: total=${totalMs.toFixed(0)}ms, ` +
        `loadData=${loadDataMs.toFixed(0)}ms, bkt=${bktMs.toFixed(0)}ms, ` +
        `save=${saveMs.toFixed(0)}ms`
    )
    for (const pt of partTimings) {
      console.log(
        `  ${pt.type}: ${pt.totalMs.toFixed(0)}ms (${pt.problemCount} problems, ` +
          `avg ${pt.avgProblemMs.toFixed(1)}ms/problem)`
      )
    }
  }

  onProgress?.({
    type: 'plan_complete',
    planId: savedPlan.id,
    timing,
  })

  return savedPlan
}

// ============================================================================
// Plan Management
// ============================================================================

/**
 * Get a session plan by ID
 */
export async function getSessionPlan(planId: string): Promise<SessionPlan | null> {
  const result = await db.query.sessionPlans.findFirst({
    where: eq(schema.sessionPlans.id, planId),
  })
  return result ?? null
}

/**
 * Whether every part of a session can be played (its kind's `isPlayable`).
 * Old arithmetic sessions from before problem pre-generation fail this check.
 */
function sessionIsPlayable(plan: SessionPlan): boolean {
  return plan.parts.every(isPartPlayable)
}

/**
 * Get active session plan for a player (in_progress status)
 * Returns the most recent in_progress session if multiple exist
 * Auto-abandons sessions that are missing pre-generated problems (legacy data)
 */
export async function getActiveSessionPlan(playerId: string): Promise<SessionPlan | null> {
  // Find any session that's not completed or abandoned
  // This includes: draft, approved, in_progress
  // IMPORTANT: Also check completedAt IS NULL to handle inconsistent data
  // where status may be in_progress but completedAt is set
  const result = await db.query.sessionPlans.findFirst({
    where: and(
      eq(schema.sessionPlans.playerId, playerId),
      inArray(schema.sessionPlans.status, ['draft', 'approved', 'in_progress']),
      isNull(schema.sessionPlans.completedAt)
    ),
    orderBy: (plans, { desc }) => [desc(plans.createdAt)],
  })

  if (!result) {
    return null
  }

  // Validate every part is playable (old sessions may lack pre-generated
  // problems) - auto-abandon those
  if (!sessionIsPlayable(result)) {
    console.warn(
      `[getActiveSessionPlan] Session ${result.id} missing pre-generated problems, auto-abandoning`
    )
    await abandonSessionPlan(result.id)
    // Recursively check for another active session
    return getActiveSessionPlan(playerId)
  }

  return result
}

/**
 * Get the most recently completed session plan for a player
 * Used for the summary page after completing a session
 */
export async function getMostRecentCompletedSession(playerId: string): Promise<SessionPlan | null> {
  const result = await db.query.sessionPlans.findFirst({
    where: and(
      eq(schema.sessionPlans.playerId, playerId),
      eq(schema.sessionPlans.status, 'completed')
    ),
    orderBy: (plans, { desc }) => [desc(plans.completedAt)],
  })
  return result ?? null
}

/**
 * One recorded try in a student's history, with its session and what it is
 * evidence of (practice-kinds plan §1.3, K1b). The stored row is whole, so
 * every reader of its shared fields reads it as before; the evidence readers
 * read `evidence` and `mode` (`evidenceSkillsOf`, `try-evidence.ts`).
 *
 * The plan names this `Try & { … }`; the history reads the row as stored,
 * not normalized, because normalizing needs the plan's `parts` (its slots),
 * which this query skips by design (amendment A7).
 */
export interface HistoryTry extends SlotResult {
  /** Session ID this result came from */
  sessionId: string
  /** When the session was completed */
  sessionCompletedAt: Date
  /** What the try is evidence of: stamped, else derived (§3.1) */
  evidence: TryEvidence
  /** The presentation it was practiced in (`evidence.presentation`) */
  presentation: string
  /** The mastery mode it counts toward, resolved now (`masteryModeOf`) */
  mode: string
}

/** The history row's name before K1b, kept for its readers */
export type ProblemResultWithContext = HistoryTry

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

/**
 * Approve a plan (teacher says "Let's Go!")
 */
export async function approveSessionPlan(planId: string): Promise<SessionPlan> {
  return setPlanFields(planId, { status: 'approved', approvedAt: new Date() })
}

/**
 * Start a session (first problem displayed)
 */
export async function startSessionPlan(planId: string): Promise<SessionPlan> {
  const now = new Date()
  const initialHealth: SessionHealth = {
    overall: 'good',
    accuracy: 1,
    pacePercent: 100,
    currentStreak: 0,
    avgResponseTimeMs: 0,
  }

  return setPlanFields(planId, (plan) => ({
    status: 'in_progress',
    flowState: 'practicing',
    flowUpdatedAt: now,
    flowVersion: (plan.flowVersion ?? 0) + 1,
    startedAt: now,
    sessionHealth: initialHealth,
  }))
}

// ============================================================================
// Recording tries: one recorder, `recordTry` (practice-kinds K2, record-try.ts)
// ============================================================================

export {
  MalformedDoOverError,
  MalformedTrySubmissionError,
  NotPracticingError,
  type RecordTryResult,
  type RedoContext,
  recordTry,
  SlotResultMismatchError,
  type TrySubmission,
  type TryVerdict,
  UnknownKindError,
} from './record-try'

export class StaleFlowVersionError extends Error {
  constructor(
    public readonly expectedFlowVersion: number,
    public readonly actualFlowVersion: number
  ) {
    super(
      `Stale flow event: expected flowVersion ${expectedFlowVersion}, actual ${actualFlowVersion}`
    )
    this.name = 'StaleFlowVersionError'
  }
}

/** Apply a machine event chosen from the row as read, in one CAS write. */
async function applyMachineEvent(
  planId: string,
  eventOf: (plan: SessionPlan) => SessionFlowEvent
): Promise<SessionPlan> {
  const { plan } = await withRowCas(planId, (current) => {
    const applied = applyFlowEvent(current, eventOf(current))
    return applied.changed ? { write: applied.patch, value: undefined } : noWrite(undefined)
  })
  return plan
}

/**
 * Apply a client flow event (transition, break). `expectedFlowVersion` is the
 * client's optimistic token: a stale one is a no-op when the event changes
 * nothing from the fresh state, else StaleFlowVersionError. Server-only events
 * (a recorded try, ending, worksheets) are refused here.
 */
export async function applySessionFlowEvent(
  planId: string,
  event: ClientFlowEvent,
  expectedFlowVersion?: number
): Promise<SessionPlan> {
  const { plan } = await withRowCas(planId, (current) => {
    if (!CLIENT_FLOW_EVENT_TYPES.has(event?.type)) {
      throw new InvalidFlowTransitionError(
        `${String(event?.type).slice(0, 40)} is not a client flow event`,
        current.flowState ?? 'practicing',
        event?.type
      )
    }
    if (
      expectedFlowVersion !== undefined &&
      expectedFlowVersion !== null &&
      expectedFlowVersion !== (current.flowVersion ?? 0)
    ) {
      if (!applyFlowEvent(current, event).changed) return noWrite(undefined)
      throw new StaleFlowVersionError(expectedFlowVersion, current.flowVersion ?? 0)
    }
    const applied = applyFlowEvent(current, event)
    return applied.changed ? { write: applied.patch, value: undefined } : noWrite(undefined)
  })
  return plan
}

/**
 * Complete a session early (teacher ends it): one machine event, so `status`,
 * `flowState`, `completedAt` and the adjustment land in one write.
 */
export async function completeSessionPlanEarly(
  planId: string,
  reason?: string
): Promise<SessionPlan> {
  const updated = await applyMachineEvent(planId, (plan) => ({
    type: 'SESSION_ENDED_EARLY',
    adjustment: {
      timestamp: new Date(),
      type: 'ended_early',
      reason,
      previousHealth: plan.sessionHealth || {
        overall: 'good',
        accuracy: 1,
        pacePercent: 100,
        currentStreak: 0,
        avgResponseTimeMs: 0,
      },
    },
  }))

  // Revoke any active share links
  try {
    await revokeSharesForSession(planId)
  } catch (shareError) {
    console.error(`[completeSessionPlanEarly] revokeSharesForSession FAILED:`, shareError)
  }

  return updated
}

/**
 * Abandon a session (user navigates away, closes browser, etc.): one machine
 * event, one write.
 */
export async function abandonSessionPlan(planId: string): Promise<SessionPlan> {
  const updated = await applyMachineEvent(planId, () => ({ type: 'SESSION_ABANDONED' }))

  // Revoke any active share links
  try {
    await revokeSharesForSession(planId)
  } catch (shareError) {
    console.error(`[abandonSessionPlan] revokeSharesForSession FAILED:`, shareError)
  }

  return updated
}

/** Worksheet approval: append its tries, complete the session (one write). */
export async function approveWorksheetTries(
  planId: string,
  triesOf: (plan: SessionPlan) => SlotResult[]
): Promise<SessionPlan> {
  return applyMachineEvent(planId, (plan) => ({
    type: 'WORKSHEET_APPROVED',
    tries: triesOf(plan),
  }))
}

/** Worksheet unapproval: void its tries (never remove them), status follows (one write). */
export async function unapproveWorksheetTries(
  planId: string,
  tryIdsOf: (plan: SessionPlan) => string[]
): Promise<SessionPlan> {
  return applyMachineEvent(planId, (plan) => ({
    type: 'WORKSHEET_UNAPPROVED',
    tryIds: tryIdsOf(plan),
  }))
}

export async function completePartTransition(planId: string): Promise<SessionPlan> {
  // The server decides whether a break runs (gameBreakSettings); see session-flow.ts
  return applySessionFlowEvent(planId, { type: 'PART_TRANSITION_COMPLETED' })
}

export async function finishGameBreak(
  planId: string,
  reason: 'timeout' | 'gameFinished' | 'skipped',
  results?: GameResultsReport | null
): Promise<SessionPlan> {
  return applySessionFlowEvent(planId, {
    type: 'BREAK_FINISHED',
    reason,
    results,
  })
}

export async function acknowledgeGameBreakResults(planId: string): Promise<SessionPlan> {
  return applySessionFlowEvent(planId, { type: 'BREAK_RESULTS_ACKED' })
}

/**
 * Update session plan results directly.
 * Used for teacher/parent edits (mark correct, exclude, etc.). Pass a function
 * of the row to have the edit re-applied to a newer row if another write
 * lands first (CAS on `rowVersion`; not a flow change).
 */
export async function updateSessionPlanResults(
  planId: string,
  results: SlotResult[] | ((plan: SessionPlan) => SlotResult[])
): Promise<SessionPlan> {
  return setPlanFields(planId, (plan) => {
    const nextResults = typeof results === 'function' ? results(plan) : results

    // Calculate elapsed time since session started. For a finished session being
    // edited (the review/repair path), measure against completedAt — using
    // Date.now() would report a nonsense (days-long) elapsed for an old session.
    const startedAt =
      plan.startedAt instanceof Date ? plan.startedAt : new Date(plan.startedAt ?? 0)
    const endAt =
      plan.completedAt instanceof Date
        ? plan.completedAt
        : plan.completedAt != null
          ? new Date(plan.completedAt)
          : new Date()
    const elapsedTimeMs = endAt.getTime() - startedAt.getTime()

    return {
      results: nextResults,
      sessionHealth: calculateSessionHealth({ ...plan, results: nextResults }, elapsedTimeMs),
    }
  })
}

/**
 * Update the remote camera session ID for a session plan.
 * Used when setting up phone camera for vision-based practice.
 */
export async function updateSessionPlanRemoteCamera(
  planId: string,
  remoteCameraSessionId: string | null
): Promise<SessionPlan> {
  return setPlanFields(planId, { remoteCameraSessionId })
}

/**
 * Get user-friendly description for a session part type
 */
function getPartDescription(type: string): string {
  // The pause screen's name (K5b): 'Use Abacus', 'Mental Math (Visualization)', 'Linear Math'
  return presentationLabelOf(type, 'pause').label
}

function buildSummary(
  parts: PlannedPart[],
  focusDescription: string | undefined,
  durationMinutes: number,
  skippedParts: SkippedPart[] = []
): SessionSummary {
  // Each part by its presentation and its kind's item count (arithmetic's
  // presentation is its `type`, and its items are its slots)
  const partSummaries: PartSummary[] = parts.map((part) => ({
    partNumber: part.partNumber,
    type: part.presentation,
    description: getPartDescription(part.presentation),
    problemCount: plannedItemCount(part),
    estimatedMinutes: part.estimatedMinutes,
  }))

  const totalProblemCount = parts.reduce((sum, part) => sum + plannedItemCount(part), 0)

  return {
    focusDescription: focusDescription || 'General practice',
    totalProblemCount,
    estimatedMinutes: durationMinutes,
    parts: partSummaries,
    ...(skippedParts.length > 0 ? { skippedParts } : {}),
  }
}
