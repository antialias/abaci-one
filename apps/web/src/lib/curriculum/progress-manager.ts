/**
 * Progress manager for curriculum tracking
 * Handles CRUD operations for student curriculum progress and skill mastery
 */

import { and, desc, eq, inArray, lt, ne, or, type SQL } from 'drizzle-orm'
import { db, schema } from '@/db'
import type { NewPlayerCurriculum, PlayerCurriculum } from '@/db/schema/player-curriculum'
import type { NewPlayerSkillMastery, PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import { isActive, type PracticeLevel } from '@/db/schema/player-skill-mastery'
import type { PracticeSession } from '@/db/schema/practice-sessions'
import { countedTries, isCountedTry, summarizeTries } from '@/db/schema/session-plan-helpers'
import { tryIdOf } from '@/db/schema/session-plan-normalize'
import type { SlotResult } from '@/db/schema/session-plans'
import {
  isTutorialSatisfied,
  type NewSkillTutorialProgress,
  type SkillTutorialProgress,
} from '@/db/schema/skill-tutorial-progress'
import { DEFAULT_SECONDS_PER_PROBLEM } from '@/lib/curriculum/config'
import { isSelfPacedTry } from '@/lib/curriculum/parts/presentations'
import { getRecentSessionResults } from '@/lib/curriculum/session-history'
import {
  type SessionReport,
  type SessionReportSummary,
  summarizeSessionReport,
} from '@/lib/curriculum/session-report'
import { buildSessionReports, reportRowColumns } from '@/lib/curriculum/session-report-batch'
import {
  type AttemptTimingReason,
  classifyAttemptTiming,
  countUnresolvedFlagged,
  getEffectiveResponseTimeMs,
  isFlagResolved,
} from '@/lib/curriculum/timing/effective-time'
import {
  assessPace,
  computeChildTimingStats,
  type PaceAssessment,
  type TimedAttempt,
} from '@/lib/curriculum/timing/pace-estimation'
import type {
  DeletedSessionSummary,
  FlaggedAttempt,
  SerializedSlotResult,
  TimingReviewData,
} from '@/lib/curriculum/timing/review-types'
import { evidenceSkillsOf } from '@/lib/curriculum/try-evidence'

// ============================================================================
// CURRICULUM POSITION OPERATIONS
// ============================================================================

/**
 * Get a player's curriculum position
 * Returns null if the player hasn't started the curriculum
 */
export async function getPlayerCurriculum(playerId: string): Promise<PlayerCurriculum | null> {
  const result = await db.query.playerCurriculum.findFirst({
    where: eq(schema.playerCurriculum.playerId, playerId),
  })
  return result ?? null
}

/**
 * Create or update a player's curriculum position
 */
export async function upsertPlayerCurriculum(
  playerId: string,
  data: Partial<Omit<NewPlayerCurriculum, 'playerId'>>
): Promise<PlayerCurriculum> {
  const existing = await getPlayerCurriculum(playerId)

  if (existing) {
    // Update existing record
    await db
      .update(schema.playerCurriculum)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(eq(schema.playerCurriculum.playerId, playerId))

    return (await getPlayerCurriculum(playerId))!
  }

  // Create new record with defaults
  const newRecord: NewPlayerCurriculum = {
    playerId,
    currentLevel: data.currentLevel ?? 1,
    currentPhaseId: data.currentPhaseId ?? 'L1.add.+1.direct',
    worksheetPreset: data.worksheetPreset ?? null,
    visualizationMode: data.visualizationMode ?? false,
  }

  await db.insert(schema.playerCurriculum).values(newRecord)
  return (await getPlayerCurriculum(playerId))!
}

/**
 * Advance a player to the next curriculum phase
 */
export async function advanceToNextPhase(
  playerId: string,
  nextPhaseId: string,
  nextLevel?: number
): Promise<PlayerCurriculum> {
  return upsertPlayerCurriculum(playerId, {
    currentPhaseId: nextPhaseId,
    ...(nextLevel !== undefined ? { currentLevel: nextLevel } : {}),
  })
}

// ============================================================================
// SKILL MASTERY OPERATIONS
// ============================================================================

/**
 * Get a player's mastery for a specific skill
 */
export async function getSkillMastery(
  playerId: string,
  skillId: string
): Promise<PlayerSkillMastery | null> {
  const result = await db.query.playerSkillMastery.findFirst({
    where: and(
      eq(schema.playerSkillMastery.playerId, playerId),
      eq(schema.playerSkillMastery.skillId, skillId)
    ),
  })
  return result ?? null
}

/**
 * Get all skill mastery records for a player
 */
export async function getAllSkillMastery(playerId: string): Promise<PlayerSkillMastery[]> {
  return db.query.playerSkillMastery.findMany({
    where: eq(schema.playerSkillMastery.playerId, playerId),
    orderBy: desc(schema.playerSkillMastery.lastPracticedAt),
  })
}

// ============================================================================
// Linear-readiness vetoes (L3)
// ============================================================================

/**
 * Get the set of skill categories the teacher has vetoed for linear (number
 * sentence) practice. A category's PRESENCE means "not yet"; its ABSENCE means
 * linear-readiness is auto-conferred once derived. Categories are `SkillCategoryKey`
 * strings (validated at the API boundary).
 */
export async function getLinearReadinessVetoes(playerId: string): Promise<Set<string>> {
  const rows = await db
    .select({ category: schema.linearReadinessVeto.category })
    .from(schema.linearReadinessVeto)
    .where(eq(schema.linearReadinessVeto.playerId, playerId))
  return new Set(rows.map((r) => r.category))
}

/**
 * Veto a skill category for linear practice. Idempotent — a repeat veto is a no-op
 * thanks to the (player, category) unique index.
 */
export async function setLinearReadinessVeto(
  playerId: string,
  category: string,
  reason?: string
): Promise<void> {
  await db
    .insert(schema.linearReadinessVeto)
    .values({ playerId, category, reason: reason ?? null })
    .onConflictDoUpdate({
      target: [schema.linearReadinessVeto.playerId, schema.linearReadinessVeto.category],
      set: { reason: reason ?? null },
    })
}

/** Lift a linear-practice veto for a skill category. Idempotent. */
export async function clearLinearReadinessVeto(playerId: string, category: string): Promise<void> {
  await db
    .delete(schema.linearReadinessVeto)
    .where(
      and(
        eq(schema.linearReadinessVeto.playerId, playerId),
        eq(schema.linearReadinessVeto.category, category)
      )
    )
}

/**
 * Get all skills in a player's active practice rotation (practiceLevel != 'none')
 */
export async function getPracticingSkills(playerId: string): Promise<PlayerSkillMastery[]> {
  return db.query.playerSkillMastery.findMany({
    where: and(
      eq(schema.playerSkillMastery.playerId, playerId),
      ne(schema.playerSkillMastery.practiceLevel, 'none')
    ),
    orderBy: desc(schema.playerSkillMastery.lastPracticedAt),
  })
}

/**
 * Set practice levels for a player's skills.
 *
 * @param playerId - The player to update
 * @param skillLevels - Map of skillId → PracticeLevel
 * @returns All skill mastery records for the player after update
 */
export async function setSkillPracticeLevels(
  playerId: string,
  skillLevels: Record<string, PracticeLevel>
): Promise<PlayerSkillMastery[]> {
  const now = new Date()

  // Get all existing skills for this player
  const existingSkills = await getAllSkillMastery(playerId)
  const existingSkillIds = new Set(existingSkills.map((s) => s.skillId))

  // Update existing skills
  for (const skill of existingSkills) {
    const newLevel = skillLevels[skill.skillId] ?? 'none'
    const isNowPracticing = isActive(newLevel)

    // Only update if something changed
    if (skill.practiceLevel !== newLevel || skill.isPracticing !== isNowPracticing) {
      await db
        .update(schema.playerSkillMastery)
        .set({
          practiceLevel: newLevel,
          isPracticing: isNowPracticing,
          updatedAt: now,
        })
        .where(eq(schema.playerSkillMastery.id, skill.id))
    }
  }

  // Create new skills that don't exist yet
  for (const [skillId, level] of Object.entries(skillLevels)) {
    if (!existingSkillIds.has(skillId) && isActive(level)) {
      const newRecord: NewPlayerSkillMastery = {
        playerId,
        skillId,
        isPracticing: true,
        practiceLevel: level,
        lastPracticedAt: now,
      }
      await db.insert(schema.playerSkillMastery).values(newRecord)
    }
  }

  return getAllSkillMastery(playerId)
}

/**
 * Set which skills are in a player's active practice rotation.
 * Backwards-compatible: treats all provided skills as 'visual' level.
 *
 * @deprecated Use setSkillPracticeLevels instead.
 */
export async function setPracticingSkills(
  playerId: string,
  practicingSkillIds: string[]
): Promise<PlayerSkillMastery[]> {
  // Get all existing skills to know which ones to set to 'none'
  const existingSkills = await getAllSkillMastery(playerId)
  const levels: Record<string, PracticeLevel> = {}

  // Set existing skills not in the list to 'none'
  for (const skill of existingSkills) {
    levels[skill.skillId] = 'none'
  }

  // Set all provided skills to 'visual' (preserves legacy behavior)
  for (const skillId of practicingSkillIds) {
    levels[skillId] = 'visual'
  }

  return setSkillPracticeLevels(playerId, levels)
}

/**
 * @deprecated Use setSkillPracticeLevels instead. Kept for backwards compatibility.
 */
export async function setMasteredSkills(
  playerId: string,
  masteredSkillIds: string[]
): Promise<PlayerSkillMastery[]> {
  return setPracticingSkills(playerId, masteredSkillIds)
}

/**
 * Refresh skill recency by inserting a sentinel record
 *
 * Use this when a teacher wants to mark a skill as "recently practiced"
 * (e.g., student did offline workbooks). This inserts a "recency-refresh"
 * sentinel record that BKT sees for lastPracticedAt but ignores for pKnown.
 *
 * The sentinel approach means:
 * - Single source of truth: all lastPracticedAt comes from problem history
 * - No abstraction gap: BKT naturally handles recency from the same data source
 * - Clear semantics: sentinel records are clearly marked with source='recency-refresh'
 *
 * @param playerId - The player's ID
 * @param skillId - The skill to refresh
 * @returns The created session plan containing the sentinel, or null if skill not found
 */
export async function refreshSkillRecency(
  playerId: string,
  skillId: string
): Promise<{ sessionId: string; timestamp: Date } | null> {
  const existing = await getSkillMastery(playerId, skillId)

  if (!existing) {
    return null
  }

  const now = new Date()

  // Create a minimal session plan with status='recency-refresh'
  // This contains a single sentinel SlotResult
  const sentinelResult: schema.SlotResult = {
    slotId: crypto.randomUUID(),
    partNumber: 1,
    slotIndex: 0,
    problem: {
      terms: [0],
      answer: 0,
      skillsRequired: [skillId],
    },
    studentAnswer: 0,
    isCorrect: true, // Doesn't matter - BKT ignores for recency-refresh
    responseTimeMs: 0,
    skillsExercised: [skillId],
    usedOnScreenAbacus: false,
    timestamp: now,
    hadHelp: false,
    incorrectAttempts: 0,
    source: 'recency-refresh', // This marks it as a sentinel record
  }

  const sessionPlan: schema.NewSessionPlan = {
    playerId,
    targetDurationMinutes: 0,
    estimatedProblemCount: 0,
    avgTimePerProblemSeconds: 0,
    parts: [], // No actual parts - just the sentinel result
    summary: {
      focusDescription: 'Recency refresh',
      totalProblemCount: 0,
      estimatedMinutes: 0,
      parts: [],
    },
    status: 'recency-refresh',
    results: [sentinelResult],
    // Spelled out: omitted, the columns' '[]' default is stored as the JSON string "[]"
    masteredSkillIds: [],
    adjustments: [],
    createdAt: now,
    completedAt: now,
  }

  const [inserted] = await db.insert(schema.sessionPlans).values(sessionPlan).returning()

  return {
    sessionId: inserted.id,
    timestamp: now,
  }
}

/**
 * Record a skill attempt (correct or incorrect)
 * Updates the lastPracticedAt timestamp on the skill mastery record.
 *
 * NOTE: Attempt/correct statistics are now computed on-the-fly from session results.
 * This function only updates metadata fields (lastPracticedAt) and ensures the
 * skill record exists.
 */
export async function recordSkillAttempt(
  playerId: string,
  skillId: string,
  _isCorrect: boolean
): Promise<PlayerSkillMastery> {
  const existing = await getSkillMastery(playerId, skillId)
  const now = new Date()

  if (existing) {
    // Update lastPracticedAt timestamp
    await db
      .update(schema.playerSkillMastery)
      .set({
        lastPracticedAt: now,
        updatedAt: now,
      })
      .where(eq(schema.playerSkillMastery.id, existing.id))

    return (await getSkillMastery(playerId, skillId))!
  }

  // Create new record - if we're recording an attempt, this skill is being practiced
  const newRecord: NewPlayerSkillMastery = {
    playerId,
    skillId,
    isPracticing: true,
    practiceLevel: 'abacus',
    lastPracticedAt: now,
  }

  await db.insert(schema.playerSkillMastery).values(newRecord)
  return (await getSkillMastery(playerId, skillId))!
}

/**
 * Record a skill attempt with help tracking
 *
 * Updates the lastPracticedAt timestamp and tracks whether help was used.
 * BKT handles mastery estimation via evidence weighting (helped answers get 0.5x weight).
 *
 * NOTE: BKT's conjunctive blame attribution identifies weak skills from multi-skill problems.
 */
export async function recordSkillAttemptWithHelp(
  playerId: string,
  skillId: string,
  _isCorrect: boolean,
  hadHelp: boolean,
  _responseTimeMs?: number
): Promise<PlayerSkillMastery> {
  const existing = await getSkillMastery(playerId, skillId)
  const now = new Date()

  if (existing) {
    await db
      .update(schema.playerSkillMastery)
      .set({
        lastPracticedAt: now,
        updatedAt: now,
        lastHadHelp: hadHelp,
      })
      .where(eq(schema.playerSkillMastery.id, existing.id))

    return (await getSkillMastery(playerId, skillId))!
  }

  // Create new record with help tracking - skill is being practiced
  const newRecord: NewPlayerSkillMastery = {
    playerId,
    skillId,
    isPracticing: true,
    practiceLevel: 'abacus',
    lastPracticedAt: now,
    lastHadHelp: hadHelp,
  }

  await db.insert(schema.playerSkillMastery).values(newRecord)

  return (await getSkillMastery(playerId, skillId))!
}

/**
 * Record multiple skill attempts with help tracking (for batch updates after a problem)
 * Response time is shared across all skills since they come from the same problem
 */
export async function recordSkillAttemptsWithHelp(
  playerId: string,
  skillResults: Array<{ skillId: string; isCorrect: boolean }>,
  hadHelp: boolean,
  responseTimeMs?: number
): Promise<PlayerSkillMastery[]> {
  const results: PlayerSkillMastery[] = []

  for (const { skillId, isCorrect } of skillResults) {
    const result = await recordSkillAttemptWithHelp(
      playerId,
      skillId,
      isCorrect,
      hadHelp,
      responseTimeMs
    )
    results.push(result)
  }

  return results
}

/**
 * Record multiple skill attempts at once (for batch updates after a problem)
 */
export async function recordSkillAttempts(
  playerId: string,
  skillResults: Array<{ skillId: string; isCorrect: boolean }>
): Promise<PlayerSkillMastery[]> {
  const results: PlayerSkillMastery[] = []

  for (const { skillId, isCorrect } of skillResults) {
    const result = await recordSkillAttempt(playerId, skillId, isCorrect)
    results.push(result)
  }

  return results
}

/**
 * Calculate what percentage of given skills are being practiced
 */
export async function calculatePracticingPercent(
  playerId: string,
  skillIds: string[]
): Promise<number> {
  if (skillIds.length === 0) return 0

  const masteryRecords = await getAllSkillMastery(playerId)
  const relevantRecords = masteryRecords.filter((r) => skillIds.includes(r.skillId))

  const practicingCount = relevantRecords.filter((r) => isActive(r.practiceLevel)).length

  return Math.round((practicingCount / skillIds.length) * 100)
}

/**
 * @deprecated Use calculatePracticingPercent instead.
 */
export async function calculateMasteryPercent(
  playerId: string,
  skillIds: string[]
): Promise<number> {
  return calculatePracticingPercent(playerId, skillIds)
}

// ============================================================================
// PRACTICE SESSION OPERATIONS
// ============================================================================

/**
 * A dashboard list row: the legacy `PracticeSession` fields, now filled from
 * the session report (§4, Phase 4d), plus the report's headline numbers.
 */
export interface SessionHistoryEntry extends PracticeSession {
  report: SessionReportSummary
}

type ReportRow = Awaited<ReturnType<typeof selectReportRows>>[number]

/** Ended sessions' report rows (slim `parts`, #141-safe), newest first. */
function selectReportRows(where: SQL | undefined, limit: number) {
  return db
    .select({ ...reportRowColumns(), createdAt: schema.sessionPlans.createdAt })
    .from(schema.sessionPlans)
    .where(where)
    .orderBy(desc(schema.sessionPlans.completedAt))
    .limit(limit)
}

/**
 * Transform a session_plans row and its report into the dashboard row.
 *
 * Single source of truth shared by `getRecentSessions` and
 * `getPaginatedSessions`. Every number comes from the report:
 * `problemsAttempted` = problems (attempted items), `problemsCorrect` = right
 * on the first try, `totalTimeMs` = active time (Σ effective response time),
 * `averageTimeMs` = active time per try. The timing-review badge count
 * (`unresolvedTimingCount`) is not a session number and stays as it was.
 */
function toPracticeSession(session: ReportRow, report: SessionReport): SessionHistoryEntry {
  // Practice-only do-overs count nowhere (not attempted, not timed)
  const results = countedTries(session.results)
  const skillsUsed = [...new Set(results.flatMap((r) => evidenceSkillsOf(r)))]
  const { totals, time } = report
  return {
    id: session.id,
    playerId: session.playerId,
    phaseId: 'session', // session_plans don't have phaseId
    problemsAttempted: totals.problems,
    problemsCorrect: totals.firstTryCorrect,
    averageTimeMs: totals.tries > 0 ? Math.round(time.activeMs / totals.tries) : null,
    totalTimeMs: time.activeMs,
    skillsUsed,
    visualizationMode: false, // Not tracked in session_plans
    startedAt: session.startedAt || session.createdAt,
    completedAt: session.completedAt,
    // Resolution-aware "needs review" count for the session-list badge
    // (the timing review's own rows: arithmetic's tries)
    unresolvedTimingCount: countUnresolvedFlagged(results.filter(isPaceTry)),
    report: summarizeSessionReport(report),
  }
}

async function toPracticeSessions(rows: ReportRow[]): Promise<SessionHistoryEntry[]> {
  const reports = await buildSessionReports(rows)
  // A row whose report cannot be built is skipped (logged by the batch)
  return rows.flatMap((row, i) => {
    const report = reports[i]
    return report ? [toPracticeSession(row, report)] : []
  })
}

/** Sessions the pace window pools attempts over (matches getRecentSessions). */
const PACE_WINDOW_SESSIONS = 10

/**
 * Pace is arithmetic's statistic: its planner sizes a part by it (K7 review
 * D), so only arithmetic's tries are timed into it, and the timing review
 * lists only them. A row without a payload is arithmetic's (legacy). A try
 * of a presentation that paces its own items (Flash, K8) is not timed into it.
 */
const PACE_KIND = 'arithmetic'
function isPaceTry(result: SlotResult): boolean {
  return (result.payload?.kind ?? PACE_KIND) === PACE_KIND && !isSelfPacedTry(result)
}

/** A session's counted tries that pace reads */
function paceTries(results: readonly SlotResult[]): SlotResult[] {
  return countedTries(results).filter(isPaceTry)
}

/**
 * Whether a session belongs in the pace window: one whose counted tries are
 * all another kind's (a session of Read the abacus only) does not, so it
 * never pushes an arithmetic session out. A session with no counted try is
 * in, as before.
 */
function inPaceWindow(results: readonly SlotResult[]): boolean {
  const counted = countedTries(results)
  return counted.length === 0 || counted.some(isPaceTry)
}

/** One row of the pace window: the projection every pace/review reader shares. */
interface PaceWindowSession {
  id: string
  results: SlotResult[]
  completedAt: Date | null
}

/**
 * Fetch the pace window — the N most-recent finished sessions the pace estimate
 * and the timing-review list are both computed over. Extracted so both readers
 * pool exactly the same sessions (never forked). Narrow projection avoids the
 * heavy `parts` column (issue #141).
 */
async function fetchPaceWindowSessions(playerId: string): Promise<PaceWindowSession[]> {
  const sessions = await db
    .select({
      id: schema.sessionPlans.id,
      results: schema.sessionPlans.results,
      completedAt: schema.sessionPlans.completedAt,
    })
    .from(schema.sessionPlans)
    .where(
      and(
        eq(schema.sessionPlans.playerId, playerId),
        inArray(schema.sessionPlans.status, ['completed', 'abandoned'])
      )
    )
    .orderBy(desc(schema.sessionPlans.completedAt))
    // Room for sessions of other kinds only, which the window skips
    .limit(PACE_WINDOW_SESSIONS * 3)

  return sessions
    .map((session) => ({
      id: session.id,
      results: (session.results as SlotResult[] | null) ?? [],
      completedAt: session.completedAt,
    }))
    .filter((session) => inPaceWindow(session.results))
    .slice(0, PACE_WINDOW_SESSIONS)
}

/** Flatten pace-window sessions into the `TimedAttempt[]` the estimator reads. */
function toTimedAttempts(sessions: readonly PaceWindowSession[]): TimedAttempt[] {
  const attempts: TimedAttempt[] = []
  for (const session of sessions) {
    const completedAt = session.completedAt ? session.completedAt.toISOString() : null
    for (const result of paceTries(session.results)) {
      attempts.push({
        sessionId: session.id,
        completedAt,
        termCount: result.problem?.terms?.length ?? 0,
        sample: result,
      })
    }
  }
  return attempts
}

/**
 * Assess pace over an already-fetched pace window. Extracted so callers that
 * already hold the window (e.g. {@link getTimingReviewData}) don't re-fetch it —
 * the single place the pace statistic is derived from a set of sessions.
 */
function assessPaceForSessions(sessions: readonly PaceWindowSession[]): PaceAssessment {
  return assessPace(toTimedAttempts(sessions), sessions.length, {
    defaultSecondsPerProblem: DEFAULT_SECONDS_PER_PROBLEM,
  })
}

/**
 * Compute the robust pace assessment for a player — the SINGLE producer of the
 * pace statistic (shared contract). Live-computed at read time from a narrow
 * projection of the recent session window; no cached aggregate, so #158 repairs
 * self-correct on the next call.
 */
export async function getPaceAssessment(playerId: string): Promise<PaceAssessment> {
  const sessions = await fetchPaceWindowSessions(playerId)
  return assessPaceForSessions(sessions)
}

/** Serialize a stored result for the wire (its only `Date`, `timestamp`, → ISO). */
function serializeResultForReview(result: SlotResult): SerializedSlotResult {
  const ts = result.timestamp as unknown
  return {
    ...result,
    timestamp: ts instanceof Date ? ts.toISOString() : String(ts),
  }
}

/**
 * Read-side data for the timing-review page (#158).
 *
 * The estimate (`assessment`) comes from the same producer as
 * {@link getPaceAssessment} (`assessPaceForSessions`, over one shared fetch of
 * the window) — this function NEVER computes its own pace number. It only
 * enumerates the flagged attempts (using the same shared classifier and
 * per-child stats the estimator uses) so a parent sees every unusual timing at
 * the player level without needing to know which session to open, plus the
 * soft-deleted sessions available to restore.
 */
export async function getTimingReviewData(playerId: string): Promise<TimingReviewData> {
  // Fetch the pace window ONCE and derive the assessment from it (rather than
  // calling getPaceAssessment, which would fetch the same window a second time).
  const [windowSessions, deletedRows] = await Promise.all([
    fetchPaceWindowSessions(playerId),
    db
      .select({
        id: schema.sessionPlans.id,
        results: schema.sessionPlans.results,
        completedAt: schema.sessionPlans.completedAt,
        deletedAt: schema.sessionPlans.deletedAt,
      })
      .from(schema.sessionPlans)
      .where(
        and(eq(schema.sessionPlans.playerId, playerId), eq(schema.sessionPlans.status, 'deleted'))
      )
      .orderBy(desc(schema.sessionPlans.deletedAt))
      .limit(PACE_WINDOW_SESSIONS),
  ])
  const assessment = assessPaceForSessions(windowSessions)

  // Rebuild the child's clean distribution exactly as the estimator does so the
  // Tier-2 classification here matches the assessment's counts (Tier-1 needs no
  // stats; Tier-2 is judged against the child's own windowed spread).
  const cleanEffectiveMs: number[] = []
  for (const session of windowSessions) {
    for (const result of paceTries(session.results)) {
      if (classifyAttemptTiming(result).tier === 'tier1') continue
      const effective = getEffectiveResponseTimeMs(result)
      if (effective != null) cleanEffectiveMs.push(effective)
    }
  }
  const childStats = computeChildTimingStats(cleanEffectiveMs)

  const flagged: FlaggedAttempt[] = []
  for (const session of windowSessions) {
    const completedAt = session.completedAt ? session.completedAt.toISOString() : null
    session.results.forEach((result, resultIndex) => {
      // Only arithmetic's tries are timed (and only they have a problem to show)
      if (!isCountedTry(result) || !isPaceTry(result)) return
      const classification = classifyAttemptTiming(result, childStats)

      let displayTier: 'tier1' | 'tier2'
      let displayReason: AttemptTimingReason | undefined

      if (classification.tier === 'ok') {
        // Acting on a flag can re-classify the attempt as 'ok' — omitting or
        // adjusting it both null-out / replace the effective time — which would
        // silently drop the card the instant it's touched, leaving the adult no
        // way to undo a mis-click. Keep any acted-on attempt as a resolved card
        // by recovering the tier it WOULD flag as without those overrides, so the
        // card (and its Ignore↔Count / Reset controls) stays reachable.
        // (`timingConfirmed` never forces 'ok', so it isn't handled here.)
        const review = result.timingReview
        const actedOn =
          review != null &&
          (review.omitFromTiming === true || review.adjustedResponseTimeMs != null)
        if (!actedOn) return
        const original = classifyAttemptTiming(
          {
            ...result,
            timingReview: { ...review, omitFromTiming: false, adjustedResponseTimeMs: undefined },
          },
          childStats
        )
        if (original.tier === 'ok') return
        displayTier = original.tier
        displayReason = original.reason
      } else {
        displayTier = classification.tier
        displayReason = classification.reason
      }

      flagged.push({
        sessionId: session.id,
        completedAt,
        tryId: tryIdOf(result, resultIndex, session.id),
        tier: displayTier,
        reason: displayReason,
        effectiveMs: getEffectiveResponseTimeMs(result),
        // Resolution-aware (#158 FIX A/B): a bare review stamp (e.g. mastery-only)
        // or an unconfirm doesn't resolve the timing flag — only omit/adjust/
        // confirm does. Keeps the review page's "to review" count and each card's
        // resolved state honest (and lets an unconfirm reopen the flag).
        resolved: isFlagResolved(result),
        result: serializeResultForReview(result),
      })
    })
  }

  // Worst (slowest) first; Tier-1 (unbounded/legacy) tends to sort to the top.
  // Omitted attempts (effectiveMs null) are resolved, so they sink to the bottom.
  flagged.sort((a, b) => (b.effectiveMs ?? 0) - (a.effectiveMs ?? 0))

  const deletedSessions: DeletedSessionSummary[] = deletedRows.map((row) => {
    const { completed, correct } = summarizeTries(row.results as SlotResult[] | null)
    return {
      sessionId: row.id,
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
      problemsAttempted: completed,
      problemsCorrect: correct,
    }
  })

  return { assessment, flagged, deletedSessions }
}

/**
 * Get recent practice sessions for a player
 *
 * NOTE: This queries from session_plans (the active session system) and
 * transforms results into PracticeSession format for the dashboard.
 * The old practice_sessions table is no longer populated.
 */
export async function getRecentSessions(
  playerId: string,
  limit: number = 10
): Promise<SessionHistoryEntry[]> {
  // Completed/abandoned sessions. The projection never selects the full
  // `parts` column (10–50 KB of generation traces per row blew libsql's
  // response cap on heavy users, #141): `reportRowColumns` slims it in SQL.
  const sessions = await selectReportRows(
    and(
      eq(schema.sessionPlans.playerId, playerId),
      inArray(schema.sessionPlans.status, ['completed', 'abandoned'])
    ),
    limit
  )
  return toPracticeSessions(sessions)
}

/** A finished session's id and dates: all the skill chart and "last practiced" read. */
export type SessionDates = Pick<PracticeSession, 'id' | 'startedAt' | 'completedAt'>

/**
 * The same sessions as `getRecentSessions`, ids and dates only: no report, no
 * JSON columns (Phase 4d). For callers that read only when sessions happened
 * (the dashboard's skill chart, the curriculum API, the MCP overview).
 */
export async function getRecentSessionDates(
  playerId: string,
  limit: number = 10
): Promise<SessionDates[]> {
  const rows = await db
    .select({
      id: schema.sessionPlans.id,
      startedAt: schema.sessionPlans.startedAt,
      createdAt: schema.sessionPlans.createdAt,
      completedAt: schema.sessionPlans.completedAt,
    })
    .from(schema.sessionPlans)
    .where(
      and(
        eq(schema.sessionPlans.playerId, playerId),
        inArray(schema.sessionPlans.status, ['completed', 'abandoned'])
      )
    )
    .orderBy(desc(schema.sessionPlans.completedAt))
    .limit(limit)
  return rows.map((row) => ({
    id: row.id,
    startedAt: row.startedAt || row.createdAt,
    completedAt: row.completedAt,
  }))
}

/**
 * Response type for paginated sessions
 */
export interface PaginatedSessionsResponse {
  sessions: SessionHistoryEntry[]
  nextCursor: string | null
  hasMore: boolean
}

/**
 * Get paginated sessions with cursor-based pagination
 * Cursor is the session ID to start after (for "load more" functionality)
 */
export async function getPaginatedSessions(
  playerId: string,
  limit: number = 20,
  cursor?: string
): Promise<PaginatedSessionsResponse> {
  console.log(`[getPaginatedSessions] playerId=${playerId}, limit=${limit}, cursor=${cursor}`)

  // If we have a cursor, we need to find sessions older than that cursor's completedAt.
  // Project only the two columns we read (id, completedAt) to avoid pulling
  // the heavy `parts`/`results` blobs just to check the cursor (#141).
  let cursorSession: { id: string; completedAt: Date | null } | null = null
  if (cursor) {
    cursorSession =
      (await db.query.sessionPlans.findFirst({
        where: eq(schema.sessionPlans.id, cursor),
        columns: { id: true, completedAt: true },
      })) ?? null
    console.log(
      `[getPaginatedSessions] cursorSession found: ${!!cursorSession}, completedAt=${cursorSession?.completedAt}`
    )
  }

  // Build the query conditions - include cursor condition in SQL for proper pagination
  const conditions = [
    eq(schema.sessionPlans.playerId, playerId),
    inArray(schema.sessionPlans.status, ['completed', 'abandoned']),
  ]

  // Add cursor condition to SQL query (sessions older than cursor)
  if (cursorSession?.completedAt) {
    // Sessions with earlier completedAt, OR same completedAt but smaller ID (for tie-breaking)
    conditions.push(
      or(
        lt(schema.sessionPlans.completedAt, cursorSession.completedAt),
        and(
          eq(schema.sessionPlans.completedAt, cursorSession.completedAt),
          lt(schema.sessionPlans.id, cursorSession.id)
        )
      )!
    )
  }

  // Query one extra to check if there are more (slim projection, #141).
  const sessions = await selectReportRows(and(...conditions), limit + 1)

  console.log(`[getPaginatedSessions] Raw query returned ${sessions.length} sessions`)

  // Check if there are more results
  const hasMore = sessions.length > limit
  const resultSessions = hasMore ? sessions.slice(0, limit) : sessions
  console.log(`[getPaginatedSessions] Final: ${resultSessions.length} sessions, hasMore=${hasMore}`)

  // Transform to PracticeSession format (shared transform).
  const practiceSessionsResult = await toPracticeSessions(resultSessions)

  // Next cursor is the last session's ID
  const nextCursor =
    hasMore && resultSessions.length > 0 ? resultSessions[resultSessions.length - 1].id : null

  return {
    sessions: practiceSessionsResult,
    nextCursor,
    hasMore,
  }
}

// ============================================================================
// COMPOSITE OPERATIONS
// ============================================================================

/**
 * Get full progress summary for a player
 */
export interface PlayerProgressSummary {
  curriculum: PlayerCurriculum | null
  totalSkills: number
  /** Number of skills with isPracticing=true */
  practicingSkillCount: number
  /** Percentage of skills being practiced */
  practicingPercent: number
  recentSessions: SessionHistoryEntry[]
  recentSkills: PlayerSkillMastery[]
  /** @deprecated Use practicingSkillCount instead */
  masteredSkills: number
  /** @deprecated No longer used - was always 0 */
  practicingSkills: number
  /** @deprecated No longer used */
  learningSkills: number
  /** @deprecated Use practicingPercent instead */
  masteryPercent: number
}

export async function getPlayerProgressSummary(playerId: string): Promise<PlayerProgressSummary> {
  const [curriculum, allSkills, recentSessions] = await Promise.all([
    getPlayerCurriculum(playerId),
    getAllSkillMastery(playerId),
    getRecentSessions(playerId, 5),
  ])

  const practicingSkillCount = allSkills.filter((s) => isActive(s.practiceLevel)).length
  const totalSkills = allSkills.length

  const practicingPercent =
    totalSkills > 0 ? Math.round((practicingSkillCount / totalSkills) * 100) : 0

  // Get 5 most recently practiced skills
  const recentSkills = allSkills.slice(0, 5)

  return {
    curriculum,
    totalSkills,
    practicingSkillCount,
    practicingPercent,
    recentSessions,
    recentSkills,
    // Backwards compat - deprecated fields
    masteredSkills: practicingSkillCount,
    practicingSkills: 0,
    learningSkills: totalSkills - practicingSkillCount,
    masteryPercent: practicingPercent,
  }
}

/**
 * Initialize a new student in the curriculum
 * Creates curriculum position if it doesn't exist
 */
export async function initializeStudent(playerId: string): Promise<PlayerCurriculum> {
  return upsertPlayerCurriculum(playerId, {
    currentLevel: 1,
    currentPhaseId: 'L1.add.+1.direct',
    visualizationMode: false,
  })
}

// ============================================================================
// SKILL PERFORMANCE ANALYSIS
// ============================================================================

/**
 * Skill performance data with calculated averages
 */
export interface SkillPerformance {
  skillId: string
  /** BKT-based mastery classification (null = insufficient data, computed client-side) */
  bktClassification: 'strong' | 'developing' | 'weak' | null
  attempts: number
  correct: number
  avgResponseTimeMs: number | null // null if no timing data
  responseTimeCount: number
}

/**
 * Analysis of a player's skill strengths and weaknesses
 */
export interface SkillPerformanceAnalysis {
  /** All skills with performance data */
  skills: SkillPerformance[]
  /** Overall average response time (ms) across all skills with timing data */
  overallAvgResponseTimeMs: number | null
  /** Skills where student is significantly faster than average (excelling) */
  fastSkills: SkillPerformance[]
  /** Skills where student is significantly slower than average (struggling) */
  slowSkills: SkillPerformance[]
}

/**
 * Thresholds for performance analysis
 */
const PERFORMANCE_THRESHOLDS = {
  /** Speed deviation threshold (percentage faster/slower than average to flag) */
  speedDeviationPercent: 0.3, // 30% faster/slower
  /** Minimum responses needed for timing analysis */
  minResponsesForTiming: 3,
} as const

/**
 * Analyze a player's skill performance to identify strengths and weaknesses
 * Uses response time data to find skills where the student excels vs struggles
 *
 * Note: BKT classification is computed client-side from session plan data,
 * so we return null here. The client enriches this with BKT data.
 *
 * Stats (attempts, correct, responseTime) are computed from session results,
 * not from the playerSkillMastery table, ensuring single source of truth.
 */
export async function analyzeSkillPerformance(playerId: string): Promise<SkillPerformanceAnalysis> {
  const allSkills = await getAllSkillMastery(playerId)
  const sessionResults = await getRecentSessionResults(playerId, 100)

  // Aggregate stats per skill from session results
  const skillStats = new Map<
    string,
    { attempts: number; correct: number; responseTimes: number[] }
  >()

  for (const result of sessionResults) {
    for (const skillId of evidenceSkillsOf(result)) {
      if (!skillStats.has(skillId)) {
        skillStats.set(skillId, { attempts: 0, correct: 0, responseTimes: [] })
      }
      const stats = skillStats.get(skillId)!
      stats.attempts++
      if (result.isCorrect) {
        stats.correct++
      }
      if (result.responseTimeMs > 0) {
        stats.responseTimes.push(result.responseTimeMs)
      }
    }
  }

  // Calculate performance data for each skill
  // Note: bktClassification is computed client-side from session history
  const skills: SkillPerformance[] = allSkills.map((s) => {
    const stats = skillStats.get(s.skillId)
    const attempts = stats?.attempts ?? 0
    const correct = stats?.correct ?? 0
    const responseTimes = stats?.responseTimes ?? []

    return {
      skillId: s.skillId,
      bktClassification: null, // Computed client-side from session plans
      attempts,
      correct,
      avgResponseTimeMs:
        responseTimes.length > 0
          ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
          : null,
      responseTimeCount: responseTimes.length,
    }
  })

  // Calculate overall average response time (only from skills with sufficient data)
  const skillsWithTiming = skills.filter(
    (s) =>
      s.avgResponseTimeMs !== null &&
      s.responseTimeCount >= PERFORMANCE_THRESHOLDS.minResponsesForTiming
  )
  const overallAvgResponseTimeMs =
    skillsWithTiming.length > 0
      ? Math.round(
          skillsWithTiming.reduce((sum, s) => sum + (s.avgResponseTimeMs ?? 0), 0) /
            skillsWithTiming.length
        )
      : null

  // Identify fast skills (significantly faster than average)
  const fastSkills =
    overallAvgResponseTimeMs !== null
      ? skillsWithTiming.filter(
          (s) =>
            s.avgResponseTimeMs !== null &&
            s.avgResponseTimeMs <
              overallAvgResponseTimeMs * (1 - PERFORMANCE_THRESHOLDS.speedDeviationPercent)
        )
      : []

  // Identify slow skills (significantly slower than average)
  const slowSkills =
    overallAvgResponseTimeMs !== null
      ? skillsWithTiming.filter(
          (s) =>
            s.avgResponseTimeMs !== null &&
            s.avgResponseTimeMs >
              overallAvgResponseTimeMs * (1 + PERFORMANCE_THRESHOLDS.speedDeviationPercent)
        )
      : []

  return {
    skills,
    overallAvgResponseTimeMs,
    fastSkills,
    slowSkills,
  }
}

/**
 * Get skills ranked by response time (slowest first)
 * Useful for identifying skills that need practice
 */
export async function getSkillsByResponseTime(
  playerId: string,
  order: 'slowest' | 'fastest' = 'slowest'
): Promise<SkillPerformance[]> {
  const analysis = await analyzeSkillPerformance(playerId)

  // Filter to only skills with timing data
  const skillsWithTiming = analysis.skills.filter(
    (s) =>
      s.avgResponseTimeMs !== null &&
      s.responseTimeCount >= PERFORMANCE_THRESHOLDS.minResponsesForTiming
  )

  // Sort by response time
  return skillsWithTiming.sort((a, b) => {
    const timeA = a.avgResponseTimeMs ?? 0
    const timeB = b.avgResponseTimeMs ?? 0
    return order === 'slowest' ? timeB - timeA : timeA - timeB
  })
}

// ============================================================================
// SKILL TUTORIAL PROGRESS OPERATIONS
// ============================================================================

/**
 * Get a player's tutorial progress for a specific skill
 */
export async function getSkillTutorialProgress(
  playerId: string,
  skillId: string
): Promise<SkillTutorialProgress | null> {
  const result = await db.query.skillTutorialProgress.findFirst({
    where: and(
      eq(schema.skillTutorialProgress.playerId, playerId),
      eq(schema.skillTutorialProgress.skillId, skillId)
    ),
  })
  return result ?? null
}

/**
 * Get all tutorial progress records for a player
 */
export async function getAllTutorialProgress(playerId: string): Promise<SkillTutorialProgress[]> {
  return db.query.skillTutorialProgress.findMany({
    where: eq(schema.skillTutorialProgress.playerId, playerId),
  })
}

/**
 * Check if a skill's tutorial requirement is satisfied for a player.
 * Returns true if tutorial completed OR teacher override applied.
 */
export async function isSkillTutorialSatisfied(
  playerId: string,
  skillId: string
): Promise<boolean> {
  const progress = await getSkillTutorialProgress(playerId, skillId)
  return isTutorialSatisfied(progress)
}

/**
 * Mark a skill's tutorial as completed
 */
export async function markTutorialComplete(
  playerId: string,
  skillId: string
): Promise<SkillTutorialProgress> {
  const existing = await getSkillTutorialProgress(playerId, skillId)
  const now = new Date()

  if (existing) {
    await db
      .update(schema.skillTutorialProgress)
      .set({
        tutorialCompleted: true,
        completedAt: now,
        updatedAt: now,
      })
      .where(eq(schema.skillTutorialProgress.id, existing.id))

    return (await getSkillTutorialProgress(playerId, skillId))!
  }

  // Create new record
  const newRecord: NewSkillTutorialProgress = {
    playerId,
    skillId,
    tutorialCompleted: true,
    completedAt: now,
    createdAt: now,
    updatedAt: now,
  }

  await db.insert(schema.skillTutorialProgress).values(newRecord)
  return (await getSkillTutorialProgress(playerId, skillId))!
}

/**
 * Apply teacher override to bypass tutorial requirement.
 * Use case: student learned the technique offline with their teacher.
 */
export async function applyTutorialOverride(
  playerId: string,
  skillId: string,
  reason?: string
): Promise<SkillTutorialProgress> {
  const existing = await getSkillTutorialProgress(playerId, skillId)
  const now = new Date()

  if (existing) {
    await db
      .update(schema.skillTutorialProgress)
      .set({
        teacherOverride: true,
        overrideAt: now,
        overrideReason: reason ?? null,
        updatedAt: now,
      })
      .where(eq(schema.skillTutorialProgress.id, existing.id))

    return (await getSkillTutorialProgress(playerId, skillId))!
  }

  // Create new record
  const newRecord: NewSkillTutorialProgress = {
    playerId,
    skillId,
    teacherOverride: true,
    overrideAt: now,
    overrideReason: reason ?? null,
    createdAt: now,
    updatedAt: now,
  }

  await db.insert(schema.skillTutorialProgress).values(newRecord)
  return (await getSkillTutorialProgress(playerId, skillId))!
}

/**
 * Record that a student skipped the tutorial prompt.
 * Used to surface to teachers if student is repeatedly avoiding tutorials.
 */
export async function recordTutorialSkip(
  playerId: string,
  skillId: string
): Promise<SkillTutorialProgress> {
  const existing = await getSkillTutorialProgress(playerId, skillId)
  const now = new Date()

  if (existing) {
    await db
      .update(schema.skillTutorialProgress)
      .set({
        skipCount: existing.skipCount + 1,
        lastSkippedAt: now,
        updatedAt: now,
      })
      .where(eq(schema.skillTutorialProgress.id, existing.id))

    return (await getSkillTutorialProgress(playerId, skillId))!
  }

  // Create new record
  const newRecord: NewSkillTutorialProgress = {
    playerId,
    skillId,
    skipCount: 1,
    lastSkippedAt: now,
    createdAt: now,
    updatedAt: now,
  }

  await db.insert(schema.skillTutorialProgress).values(newRecord)
  return (await getSkillTutorialProgress(playerId, skillId))!
}

/**
 * Get skills that have been skipped multiple times (for teacher dashboard).
 * Returns skills where the student has skipped the tutorial 3+ times.
 */
export async function getRepeatedlySkippedTutorials(
  playerId: string,
  minSkipCount: number = 3
): Promise<SkillTutorialProgress[]> {
  const allProgress = await getAllTutorialProgress(playerId)
  return allProgress.filter(
    (p) => p.skipCount >= minSkipCount && !p.tutorialCompleted && !p.teacherOverride
  )
}

// Re-export the helper function
export { isTutorialSatisfied }

// ============================================================================
// SKILL ACTIVATION OPERATIONS
// ============================================================================

/**
 * Enable a single skill for practice at the 'abacus' level (default entry after tutorial).
 * Creates a new skill mastery record if one doesn't exist, or updates to 'abacus' level.
 * Preserves existing 'visual' level if already set higher.
 *
 * @param playerId - The player's ID
 * @param skillId - The skill to enable
 * @returns Updated skill mastery record
 */
export async function enableSkillForPractice(
  playerId: string,
  skillId: string
): Promise<PlayerSkillMastery> {
  const existing = await getSkillMastery(playerId, skillId)
  const now = new Date()

  if (existing) {
    // Only upgrade if currently at 'none' level
    if (existing.practiceLevel === 'none') {
      await db
        .update(schema.playerSkillMastery)
        .set({
          isPracticing: true,
          practiceLevel: 'abacus',
          updatedAt: now,
        })
        .where(eq(schema.playerSkillMastery.id, existing.id))
    }
    return (await getSkillMastery(playerId, skillId))!
  }

  // Create new record with skill enabled for practice at abacus level
  const newRecord: NewPlayerSkillMastery = {
    playerId,
    skillId,
    isPracticing: true,
    practiceLevel: 'abacus',
    lastPracticedAt: now,
  }

  await db.insert(schema.playerSkillMastery).values(newRecord)
  return (await getSkillMastery(playerId, skillId))!
}
