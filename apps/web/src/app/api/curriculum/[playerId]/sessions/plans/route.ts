import { and, eq, gte, inArray } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { db, schema } from '@/db'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import type { GameBreakSettings, SessionPlan } from '@/db/schema/session-plans'
import { withAuth } from '@/lib/auth/withAuth'
import { canPerformAction } from '@/lib/classroom'
import {
  ActiveSessionExistsError,
  type EnabledParts,
  getActiveSessionPlan,
  NoEligiblePartsError,
  NoSkillsEnabledError,
} from '@/lib/curriculum'
import type { ProblemGenerationMode } from '@/lib/curriculum/config'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import { getEffectiveTierForStudent, getLimitsForTier } from '@/lib/subscription'
import { startSessionPlanGeneration } from '@/lib/tasks/session-plan'
import { getUserId } from '@/lib/viewer'

/** Whether a body's `plan` has the shape of a `PracticePlan` (the planner checks the kinds). */
function isPracticePlanBody(value: unknown): value is PracticePlan {
  if (typeof value !== 'object' || value === null) return false
  const parts = (value as { parts?: unknown }).parts
  if (!Array.isArray(parts)) return false
  return parts.every((part) => {
    if (typeof part !== 'object' || part === null) return false
    const p = part as Record<string, unknown>
    return (
      typeof p.kind === 'string' &&
      typeof p.presentation === 'string' &&
      typeof p.share === 'number' &&
      Number.isFinite(p.share) &&
      p.share > 0 &&
      typeof p.gameAfter === 'boolean'
    )
  })
}

/**
 * Serialize a SessionPlan for JSON response.
 * Converts Date objects to timestamps (milliseconds) for consistent client handling.
 */
function serializePlan(plan: SessionPlan) {
  return {
    ...plan,
    createdAt: plan.createdAt instanceof Date ? plan.createdAt.getTime() : plan.createdAt,
    approvedAt: plan.approvedAt instanceof Date ? plan.approvedAt.getTime() : plan.approvedAt,
    startedAt: plan.startedAt instanceof Date ? plan.startedAt.getTime() : plan.startedAt,
    completedAt: plan.completedAt instanceof Date ? plan.completedAt.getTime() : plan.completedAt,
  }
}

/**
 * GET /api/curriculum/[playerId]/sessions/plans
 * Get the active session plan for a player (if any)
 */
export const GET = withAuth(async (_request, { params }) => {
  const { playerId } = (await params) as { playerId: string }

  try {
    // Authorization check
    const userId = await getUserId()
    const canView = await canPerformAction(userId, playerId, 'view')
    if (!canView) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }

    const plan = await getActiveSessionPlan(playerId)
    return NextResponse.json({ plan: plan ? serializePlan(plan) : null })
  } catch (error) {
    console.error('Error fetching active plan:', error)
    return NextResponse.json({ error: 'Failed to fetch active plan' }, { status: 500 })
  }
})

/**
 * POST /api/curriculum/[playerId]/sessions/plans
 * Generate a new session plan
 *
 * Body:
 * - durationMinutes: number (required) - Total session duration
 * - abacusTermCount?: { min: number, max: number } - Term count for abacus part
 *   (visualization auto-calculates as 75% of abacus)
 * - plan?: PracticePlan - the practice plan to build the session from (practice-kinds
 *   A28.2: the start screen's draft); the session is built from it alone
 * - enabledParts?: { abacus: boolean, visualization: boolean, linear: boolean } - Which parts to include
 *   (an older tab's body; with partTimeWeights it derives the plan when `plan` is absent)
 * - problemGenerationMode?: 'adaptive' | 'classic' - Problem generation algorithm
 *   - 'adaptive': BKT-based continuous scaling (default)
 *   - 'classic': Fluency-based discrete states
 *
 * The plan will include the selected parts:
 * - Part 1: Abacus (use physical abacus, vertical format)
 * - Part 2: Visualization (mental math, vertical format)
 * - Part 3: Linear (mental math, sentence format)
 */
export const POST = withAuth(async (request, { params }) => {
  const { playerId } = (await params) as { playerId: string }

  try {
    // Authorization check - only parents/present teachers can create sessions
    const userId = await getUserId()
    const canCreate = await canPerformAction(userId, playerId, 'start-session')
    if (!canCreate) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }

    // Enforce tier limits (duration cap + sessions-per-week)
    // Uses the *best* tier among all linked parents, not just the acting user's tier.
    const { tier: _effectiveTier } = await getEffectiveTierForStudent(playerId, userId)
    const limits = getLimitsForTier(_effectiveTier)

    const body = await request.json()
    let {
      durationMinutes,
      abacusTermCount,
      plan,
      enabledParts,
      partTimeWeights,
      purposeTimeWeights,
      shufflePurposes,
      problemGenerationMode,
      confidenceThreshold,
      sessionMode,
      gameBreakSettings,
      comfortAdjustment,
    } = body

    if (!durationMinutes || typeof durationMinutes !== 'number') {
      return NextResponse.json(
        { error: 'durationMinutes is required and must be a number' },
        { status: 400 }
      )
    }

    // Clamp duration to tier max
    if (durationMinutes > limits.maxSessionMinutes) {
      durationMinutes = limits.maxSessionMinutes
    }

    // Enforce sessions-per-week limit (rolling 7-day window)
    if (limits.maxSessionsPerWeek !== Infinity) {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
      // Include 'deleted' so soft-deleting a session never refunds a free-tier
      // weekly slot (anti-gaming). A deleted session still counts as "used".
      const completedStatuses = ['completed', 'in_progress', 'approved', 'deleted'] as const
      const recentSessions = await db
        .select({ id: schema.sessionPlans.id })
        .from(schema.sessionPlans)
        .where(
          and(
            eq(schema.sessionPlans.playerId, playerId),
            inArray(schema.sessionPlans.status, [...completedStatuses]),
            gte(schema.sessionPlans.createdAt, sevenDaysAgo)
          )
        )
        .all()
      if (recentSessions.length >= limits.maxSessionsPerWeek) {
        return NextResponse.json(
          {
            error: 'Weekly session limit reached',
            code: 'SESSION_LIMIT_REACHED',
            limit: limits.maxSessionsPerWeek,
            count: recentSessions.length,
          },
          { status: 403 }
        )
      }
    }

    // A plan must be one; a plan or an older tab's toggles must ask for at least one part
    if (plan !== undefined && !isPracticePlanBody(plan)) {
      return NextResponse.json(
        { error: 'plan must be { parts: [{ kind, presentation, share > 0, gameAfter }] }' },
        { status: 400 }
      )
    }
    if (plan && plan.parts.length === 0) {
      return NextResponse.json(
        { error: 'At least one part must be in the plan', code: 'NO_ELIGIBLE_PARTS' },
        { status: 400 }
      )
    }
    if (
      !plan &&
      enabledParts &&
      !['abacus', 'visualization', 'linear'].some((p) => enabledParts[p] === true)
    ) {
      // An older tab's message, as before
      return NextResponse.json(
        { error: 'At least one part must be enabled', code: 'NO_ELIGIBLE_PARTS' },
        { status: 400 }
      )
    }

    // Pre-check for active session before creating the task
    // This gives immediate feedback rather than waiting for the task to fail
    const existingActive = await getActiveSessionPlan(playerId)
    if (existingActive) {
      // Check if session has timed out (same logic as generateSessionPlan)
      const sessionAgeMs = Date.now() - new Date(existingActive.createdAt).getTime()
      const timeoutMs = 24 * 60 * 60 * 1000 // 24 hours default
      if (sessionAgeMs <= timeoutMs) {
        return NextResponse.json(
          {
            error: 'Active session exists',
            code: 'ACTIVE_SESSION_EXISTS',
            existingPlan: serializePlan(existingActive),
          },
          { status: 409 }
        )
      }
    }

    const configOverrides: Record<string, unknown> = {}
    if (abacusTermCount) configOverrides.abacusTermCount = abacusTermCount
    if (partTimeWeights) configOverrides.partTimeWeights = partTimeWeights
    if (purposeTimeWeights) {
      configOverrides.focusWeight = purposeTimeWeights.focus
      configOverrides.reinforceWeight = purposeTimeWeights.reinforce
      configOverrides.reviewWeight = purposeTimeWeights.review
      configOverrides.challengeWeight = purposeTimeWeights.challenge
    }

    // Create background task for session plan generation
    const taskId = await startSessionPlanGeneration(
      {
        playerId,
        durationMinutes,
        ...(plan && { plan: plan as PracticePlan }),
        enabledParts: enabledParts as EnabledParts | undefined,
        problemGenerationMode: problemGenerationMode as ProblemGenerationMode | undefined,
        confidenceThreshold:
          typeof confidenceThreshold === 'number' ? confidenceThreshold : undefined,
        sessionMode: sessionMode as SessionMode | undefined,
        gameBreakSettings: gameBreakSettings as GameBreakSettings | undefined,
        comfortAdjustment: typeof comfortAdjustment === 'number' ? comfortAdjustment : undefined,
        ...(Object.keys(configOverrides).length > 0 && {
          config: configOverrides,
        }),
        ...(shufflePurposes !== undefined && { shufflePurposes }),
      },
      userId
    )

    return NextResponse.json({ taskId }, { status: 202 })
  } catch (error) {
    // Handle active session conflict (from pre-check)
    if (error instanceof ActiveSessionExistsError) {
      return NextResponse.json(
        {
          error: 'Active session exists',
          code: 'ACTIVE_SESSION_EXISTS',
          existingPlan: serializePlan(error.existingSession),
        },
        { status: 409 }
      )
    }

    // Handle no skills enabled (from early validation)
    if (error instanceof NoSkillsEnabledError) {
      return NextResponse.json(
        {
          error: error.message,
          code: 'NO_SKILLS_ENABLED',
        },
        { status: 400 }
      )
    }

    // Handle every requested part gating out (e.g. abacus off + no visual/linear skills)
    if (error instanceof NoEligiblePartsError) {
      return NextResponse.json(
        {
          error: error.message,
          code: 'NO_ELIGIBLE_PARTS',
          skippedParts: error.skippedParts,
        },
        { status: 400 }
      )
    }

    console.error('Error creating session plan task:', error)
    return NextResponse.json({ error: 'Failed to create session plan task' }, { status: 500 })
  }
})
