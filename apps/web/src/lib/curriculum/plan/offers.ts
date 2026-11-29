/**
 * What the start screen and MCP show of a kid's practice (practice-kinds
 * A28.5, A28.6): the stored plan (derived when the row has none), every
 * registered part with the kid's standing on it, and at most one offer.
 *
 * The standing is the one `generateSessionPlan` uses: the same loads (the
 * kid's skills, the recent history, the teacher's vetoes, the
 * `linear_readiness.enabled` flag), here unconditionally, through the same
 * `parts/arithmetic/standing.ts`. With no skill turned on the standings are
 * what today's gates give, and Start fails as today.
 *
 * Server-only: reads the database and the flags.
 */

import { and, desc, eq, gt } from 'drizzle-orm'
import { db, schema } from '@/db'
import {
  DEFAULT_SESSION_PREFERENCES,
  type OfferPutAway,
  type PlayerSessionPreferencesConfig,
  type PracticePlan,
} from '@/db/schema/player-session-preferences'
import { isVisualReady } from '@/db/schema/player-skill-mastery'
import { getFlag } from '@/lib/feature-flags'
import { computeBktFromHistory } from '../bkt'
import { BKT_INTEGRATION_CONFIG } from '../config'
import { resolveLinearEntryPolicy } from '../linear-entry-policy'
import { explainLinearReadiness } from '../linear-readiness'
import { arithmeticStanding, arithmeticStandingInputOf } from '../parts/arithmetic/standing'
import type { Family, LevelInfo, Standing } from '../parts/kind'
import { partKinds } from '../parts/registry'
import { getAllSkillMastery, getLinearReadinessVetoes } from '../progress-manager'
import { getRecentSessionResults } from '../session-planner'
import { canonicalize, planKey } from './practice-plan'
import { loadPreferences, planOfPreferences } from './preferences'
import { type PlanTrace, traceOf } from './trace'

export type { Family, LevelInfo, Standing }

export interface KindOffer {
  /** `${kind}:${presentation}` */
  key: string
  kind: string
  presentation: string
  /** The registered label and emoji (A28.0) */
  name: string
  emoji: string
  family: Family
  /** The one sentence (A28.11 C20–C24) */
  sentence: string
  inPlan: boolean
  standing: Standing
  level: LevelInfo | null
  startingMinutes: number
  /** A settings panel exists (arithmetic: its shared settings) */
  hasSettings: boolean
  /** The kind's pace for the "~N problems" estimate; null = arithmetic (the screen keeps today's estimate) */
  secondsPerItem: number | null
}

export type Offer = { type: 'ready'; key: string } | { type: 'mastered'; key: string }

export interface OffersResponse {
  /** Canonical; derived when the row has none */
  plan: PracticePlan
  durationMinutes: number
  /** Every registered (kind, presentation) whose flag is on, in canonical order */
  kinds: KindOffer[]
  /** At most one: the first `ready` in canonical order, else the first `mastered` */
  offer: Offer | null
}

/** Completed plans an offer put away once (`times: 1`) waits for before it returns (A28.6). */
export const PUT_AWAY_SESSIONS = 5

/** The arithmetic standings of the kid, from the loads `generateSessionPlan` makes. */
async function loadArithmeticStandingInput(playerId: string) {
  const [skillMastery, problemHistory, vetoes, linearFlag] = await Promise.all([
    getAllSkillMastery(playerId),
    getRecentSessionResults(playerId, BKT_INTEGRATION_CONFIG.sessionHistoryDepth),
    getLinearReadinessVetoes(playerId),
    getFlag('linear_readiness.enabled'),
  ])
  const linearReadinessEnabled = linearFlag?.enabled ?? false
  const bktResults =
    problemHistory.length > 0
      ? new Map(computeBktFromHistory(problemHistory).skills.map((s) => [s.skillId, s]))
      : undefined
  const explanation = linearReadinessEnabled
    ? explainLinearReadiness({
        skillMastery,
        problemHistory,
        bktResults,
        vetoedCategories: vetoes,
        policy: resolveLinearEntryPolicy(linearFlag?.config),
      })
    : null
  return arithmeticStandingInputOf({
    hasVisualSkills: skillMastery.some((s) => isVisualReady(s.practiceLevel)),
    linearReadinessEnabled,
    explanation,
    vetoedCategories: vetoes,
  })
}

/**
 * Whether an offer is put away (A28.6): for good (`times: 2`), or once and
 * fewer than five of the kid's plans completed since.
 */
export function isPutAway(record: OfferPutAway | undefined, completedAt: readonly Date[]): boolean {
  if (!record) return false
  if (record.times >= 2) return true
  const at = new Date(record.at).getTime()
  if (Number.isNaN(at)) return false
  return completedAt.filter((d) => d.getTime() > at).length < PUT_AWAY_SESSIONS
}

/** The completed plans' times after the earliest once-put-away offer (one query). */
async function completedSince(
  playerId: string,
  putAway: Record<string, OfferPutAway> | undefined
): Promise<Date[]> {
  const onceAt = Object.values(putAway ?? {})
    .filter((r) => r.times === 1)
    .map((r) => new Date(r.at).getTime())
    .filter((t) => !Number.isNaN(t))
  if (onceAt.length === 0) return []
  const rows = await db
    .select({ completedAt: schema.sessionPlans.completedAt })
    .from(schema.sessionPlans)
    .where(
      and(
        eq(schema.sessionPlans.playerId, playerId),
        eq(schema.sessionPlans.status, 'completed'),
        gt(schema.sessionPlans.completedAt, new Date(Math.min(...onceAt)))
      )
    )
  return rows.map((r) => r.completedAt).filter((d): d is Date => d instanceof Date)
}

/** The response from what was loaded (pure apart from the registry). */
export function buildOffers(params: {
  prefs: PlayerSessionPreferencesConfig | null
  standingOf: (kind: string, presentation: string) => Standing
  completedAt: readonly Date[]
}): OffersResponse {
  const { prefs, standingOf, completedAt } = params
  const { plan } = canonicalize(planOfPreferences(prefs).plan)
  const inPlan = new Set(plan.parts.map(planKey))
  const kinds: KindOffer[] = []
  for (const [kindId, kind] of partKinds) {
    for (const presentation of kind.presentations.values()) {
      const key = planKey({ kind: kindId, presentation: presentation.id })
      kinds.push({
        key,
        kind: kindId,
        presentation: presentation.id,
        name: presentation.label,
        emoji: presentation.emoji,
        family: presentation.family,
        sentence: presentation.sentence,
        inPlan: inPlan.has(key),
        standing: standingOf(kindId, presentation.id),
        level: null,
        startingMinutes: presentation.startingMinutes,
        hasSettings: kindId === 'arithmetic' || presentation.settings !== undefined,
        secondsPerItem: null,
      })
    }
  }
  // Canonical order: the same sort the plan uses
  const order = canonicalize({
    parts: kinds.map((k) => ({
      kind: k.kind,
      presentation: k.presentation,
      share: 1,
      gameAfter: true,
    })),
  }).plan.parts.map(planKey)
  kinds.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))

  const putAway = prefs?.offersPutAway ?? {}
  const ready = kinds.find(
    (k) =>
      !k.inPlan &&
      k.standing.state === 'ready' &&
      !isPutAway(putAway[`${k.key}:ready`], completedAt)
  )
  const mastered = kinds.find(
    (k) =>
      k.inPlan &&
      k.standing.state === 'looks-mastered' &&
      !isPutAway(putAway[`${k.key}:mastered`], completedAt)
  )
  const offer: Offer | null = ready
    ? { type: 'ready', key: ready.key }
    : mastered
      ? { type: 'mastered', key: mastered.key }
      : null

  return {
    plan,
    durationMinutes: prefs?.durationMinutes ?? DEFAULT_SESSION_PREFERENCES.durationMinutes,
    kinds,
    offer,
  }
}

/** `GET /api/curriculum/[playerId]/offers` and MCP's `get_practice_plan`. */
export async function getOffers(playerId: string): Promise<OffersResponse> {
  const [prefs, standingInput] = await Promise.all([
    loadPreferences(playerId),
    loadArithmeticStandingInput(playerId),
  ])
  const completedAt = await completedSince(playerId, prefs?.offersPutAway)
  return buildOffers({
    prefs,
    completedAt,
    // A kind without a planner standing is ready (A28.5)
    standingOf: (kind, presentation) =>
      kind === 'arithmetic' ? arithmeticStanding(standingInput, presentation) : { state: 'ready' },
  })
}

export interface RecentPlanTrace {
  sessionId: string
  /** When the session completed (ms) */
  date: number | null
  /** null for a plan from before K6a-1 */
  trace: PlanTrace | null
}

/**
 * How many completed sessions `get_practice_plan` traces: an integer from 1 to
 * 20, and 5 for anything that is not a finite number (MCP's argument is
 * whatever the caller sent).
 */
export function readoutSessionsOf(sessions: unknown): number {
  const n = typeof sessions === 'number' ? sessions : Number.NaN
  if (!Number.isFinite(n)) return 5
  return Math.max(1, Math.min(20, Math.floor(n)))
}

/** MCP's `get_practice_plan`: the offers, and the trace of the kid's last completed plans. */
export async function getPracticePlanReadout(
  playerId: string,
  sessions?: unknown
): Promise<{ offers: OffersResponse; recent: RecentPlanTrace[] }> {
  const [offers, rows] = await Promise.all([
    getOffers(playerId),
    db
      .select({
        id: schema.sessionPlans.id,
        completedAt: schema.sessionPlans.completedAt,
        summary: schema.sessionPlans.summary,
      })
      .from(schema.sessionPlans)
      .where(
        and(eq(schema.sessionPlans.playerId, playerId), eq(schema.sessionPlans.status, 'completed'))
      )
      .orderBy(desc(schema.sessionPlans.completedAt))
      .limit(readoutSessionsOf(sessions))
      .all(),
  ])
  return {
    offers,
    recent: rows.map((row) => ({
      sessionId: row.id,
      date: row.completedAt ? row.completedAt.getTime() : null,
      trace: traceOf(row.summary),
    })),
  }
}
