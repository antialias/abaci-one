/**
 * How a practice plan became a session (practice-kinds A28.9): written on the
 * session summary as `composition`, read by MCP's `get_practice_plan` and
 * `get_active_session`. Where the plan came from, its minutes, what sat out
 * and why, and each kid's standing on every plan key at plan time.
 *
 * Client-safe: types and one pure builder.
 */

import type { PracticePlan } from '@/db/schema/player-session-preferences'
import type { LevelInfo, Standing } from '../parts/kind'

/** Where the plan came from, in `generateSessionPlan`'s precedence (A28.1). */
export type PlanSource = 'body' | 'legacy-body' | 'stored' | 'derived' | 'mcp' | 'debug'

export type SatOutReason =
  | 'too-short'
  | 'not-ready'
  | 'vetoed'
  | 'no-visual-skills'
  | 'no-skills'
  | 'off'
  | 'unknown'

export interface PlanTracePart {
  key: string
  share: number
  /** Unrounded */
  minutes: number
  estimatedMinutes: number
  gameAfter: boolean
  level: LevelInfo | null
  settings: unknown
  /** The `partNumber`s this plan part became (half-and-half: two) */
  sessionParts: number[]
}

export interface PlanTraceSatOut {
  key: string
  reason: SatOutReason
  detail?: string
}

export interface PlanTrace {
  version: 1
  source: PlanSource
  durationMinutes: number
  floorMinutes: number
  /** As received, canonicalized */
  plan: PracticePlan
  parts: PlanTracePart[]
  satOut: PlanTraceSatOut[]
  /** Every plan key's standing at plan time */
  standing: Record<string, Standing>
}

/** The trace a session summary carries, or null for a plan from before K6a-1. */
export function traceOf(summary: { composition?: PlanTrace } | null | undefined): PlanTrace | null {
  const composition = summary?.composition
  return composition && composition.version === 1 ? composition : null
}
