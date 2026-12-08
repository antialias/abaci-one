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
  /** The kid's "Make it the focus" request this plan was made with (A57); absent when none was stored */
  focusRequest?: FocusRequestTrace
}

/**
 * Why a running plan part did not lean on the requested move (A57):
 * `not-open` the move is not in the skills this part may use yet;
 * `kind-cannot-lean` the part's kind or presentation has no lean (only
 * arithmetic's Abacus, Visualize and Linear do); `no-focus-slots` the part
 * could lean but had no focus or reinforce slot to aim at the move (a part
 * too short for one). Only the record says `no-focus-slots`; a planner's
 * `leansOn` never does.
 */
export type FocusNoLeanReason = 'not-open' | 'kind-cannot-lean' | 'no-focus-slots'

/** Whether a part leans on the move, as its planner says (`PartPlanner.leansOn`) */
export type FocusLean =
  | { leans: true }
  | { leans: false; reason: Exclude<FocusNoLeanReason, 'no-focus-slots'> }

/** What a part's built items did with the move, counted by its kind */
export interface FocusSlotCounts {
  /** Slots whose target skills are exactly the move */
  targetedSlots: number
  /** Slots whose generated problem needs the move (`skillsRequired`) */
  slotsUsingMove: number
  /** Slots with a generated problem */
  slots: number
}

/**
 * One running plan part under a focus request, counted from the generated
 * session parts: true of the plan as generated, never a promise
 */
export interface FocusRequestTracePart extends FocusSlotCounts {
  /** The plan part's key (`kind:presentation`) */
  part: string
  /** Its presentation */
  type: string
  /** The `partNumber`s it became */
  sessionParts: number[]
  /** It leaned: at least one of its slots was aimed at the move alone */
  leaned: boolean
  /** Why not, when it did not */
  reason?: FocusNoLeanReason
}

/** The stored request as the plan read it, and what each running part did with it */
export interface FocusRequestTrace {
  id: string
  skillId: string
  requestedBy: string
  requestedAt: string
  parts: FocusRequestTracePart[]
}

/** The trace a session summary carries, or null for a plan from before K6a-1. */
export function traceOf(summary: { composition?: PlanTrace } | null | undefined): PlanTrace | null {
  const composition = summary?.composition
  return composition && composition.version === 1 ? composition : null
}
