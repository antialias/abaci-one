/**
 * The planner registry (practice-kinds A28.7, S1): each kind's server-side
 * planner, by kind id, and the contract `generateSessionPlan` (the host) and
 * `/offers` call it through.
 *
 * The host knows no kind: it loads every registered planner's context in one
 * `Promise.all`, merges their `facts`, asks each plan part's planner for its
 * standing, allots the minutes, then asks each running part's planner to
 * outline and build its session parts. Adding a kind is a folder and a line
 * here; neither the host nor `/offers` changes.
 *
 * Server by convention, not by `import 'server-only'` (§8 A31 (2)): the
 * package is not installed, and the seed script and the unit tests load
 * `session-planner.ts` under plain Node. The kind-folder gate holds the
 * importers to three: `session-planner.ts`, `plan/offers.ts` and the dev route.
 */

import type { PlanPart } from '@/db/schema/player-session-preferences'
import type { PlanGenerationConfig } from '@/db/schema/session-plans'
import type { ProblemGenerationMode } from '../config'
import type { SessionMode } from '../session-mode'
import { arithmeticPlanner } from './arithmetic/planner'
import type { KidFacts, LevelInfo, Standing, StoredPart } from './kind'

/** One plan part, as the host hands it to its kind's planner. */
export interface PlanSpec {
  part: PlanPart
  /** The first session part's number; the planner numbers its parts from here */
  firstPartNumber: number
  /** The part's minutes, unrounded (`durationMinutes × fraction`, A28.3) */
  minutes: number
  /** `share / Σ running shares` (`Allotment.fraction`), for a planner that multiplies the length itself */
  fraction: number
  level: LevelInfo | null
}

/** What a planner may report while it loads and builds, for the plan task's events. */
export type PlannerProgressEvent =
  | { type: 'plan_analyzing_skills'; message: string; skillCount: number }
  | {
      type: 'plan_generating_problem'
      partType: string
      partLabel: string
      current: number
      total: number
    }
  /** One per session part built; the host reads its timing from it */
  | { type: 'plan_part_complete'; partType: string; problemCount: number; durationMs: number }

/**
 * Every option `generateSessionPlan` takes but the plan's own, passed through
 * untouched (A28.7); opaque to a kind that does not read them.
 */
export interface PlanRequest {
  durationMinutes: number
  facts: KidFacts
  /** `DEFAULT_PLAN_CONFIG` with the caller's overrides (MCP's `abacusTermCount`, …) */
  config: PlanGenerationConfig
  confidenceThreshold?: number
  problemGenerationMode: ProblemGenerationMode
  sessionMode?: SessionMode
  shufflePurposes: boolean
  comfortAdjustment: number
  overrideProblemsPerPart?: number
  onProgress?: (event: PlannerProgressEvent) => void
}

/** What a session load takes: the request, before the facts exist. */
export type LoadRequest = Omit<PlanRequest, 'facts'>

/** A session part as a planner returns it: it names its presentation and its minutes. */
export type PlannedPart<Part extends StoredPart = StoredPart> = Part & {
  presentation: string
  estimatedMinutes: number
}

/** One session part a plan part will make, before it is built (`plan_structure_ready`). */
export interface PartOutline {
  type: string
  problemCount: number
}

/**
 * The session-wide fields a kind's loads supply (§8 A31 (4)): the session
 * row's pace and skills, the summary's focus line, `plan_complete`'s timing.
 * The host takes each from the first planner, in registry order, that gives it.
 */
export interface SessionFields {
  avgTimePerProblemSeconds?: number
  masteredSkillIds?: string[]
  focusDescription?: string
  loadDataMs?: number
  bktMs?: number
}

export interface PartPlanner<Ctx, Part extends StoredPart = StoredPart> {
  readonly kind: string
  /**
   * The kid's context. With a request, the session's load (it may throw, as
   * arithmetic's `NoSkillsEnabledError`); without one, `/offers`' read of the
   * standing alone, which never throws for want of skills (A28.5).
   */
  loadContext(playerId: string, now: Date, request?: LoadRequest): Promise<Ctx>
  /** What this kind tells the others (A28.7); no kind publishes a fact yet */
  facts?(ctx: Ctx): KidFacts
  /** Pure; the readiness and mastered rules */
  standing(ctx: Ctx, presentation: string, facts: KidFacts): Standing
  level?(ctx: Ctx, presentation: string, settings: unknown, facts: KidFacts): LevelInfo | null
  secondsPerItem?(ctx: Ctx, presentation: string): number
  /** The session parts `plan` will build for this spec and their item counts, without building them */
  outline(spec: PlanSpec, ctx: Ctx, request: PlanRequest): PartOutline[]
  /** One plan part → one or more session parts, numbered from `spec.firstPartNumber` */
  plan(spec: PlanSpec, ctx: Ctx, request: PlanRequest): Promise<PlannedPart<Part>[]>
  sessionFields?(ctx: Ctx): SessionFields
}

/** The registry holds planners of every context type */
export type AnyPartPlanner = PartPlanner<any, StoredPart>

let registered: ReadonlyMap<string, AnyPartPlanner> | undefined

/**
 * The registered planners, by kind id, in registry order. Built on first use:
 * a kind's planner reaches `session-planner.ts`, which imports this module.
 */
export function partPlanners(): ReadonlyMap<string, AnyPartPlanner> {
  registered ??= new Map<string, AnyPartPlanner>([
    [arithmeticPlanner.kind, arithmeticPlanner as AnyPartPlanner],
  ])
  return registered
}

/** Every registered planner's context and the merged facts. */
export interface LoadedPlanners {
  contexts: ReadonlyMap<string, unknown>
  facts: KidFacts
}

/** Each registered planner's `loadContext`, in one `Promise.all`, then their `facts`. */
export async function loadPlanners(
  playerId: string,
  now: Date,
  request?: LoadRequest
): Promise<LoadedPlanners> {
  const planners = [...partPlanners().values()]
  const loaded = await Promise.all(planners.map((p) => p.loadContext(playerId, now, request)))
  const contexts = new Map<string, unknown>()
  let facts: KidFacts = {}
  planners.forEach((planner, i) => {
    contexts.set(planner.kind, loaded[i])
    if (planner.facts) facts = { ...facts, ...planner.facts(loaded[i]) }
  })
  return { contexts, facts }
}

/** A part's standing through its kind's planner; null when the kind has no planner. */
export function standingOf(
  loaded: LoadedPlanners,
  kind: string,
  presentation: string
): Standing | null {
  const planner = partPlanners().get(kind)
  if (!planner) return null
  return planner.standing(loaded.contexts.get(kind), presentation, loaded.facts)
}

/** The session-wide fields, each from the first planner that gives it. */
export function sessionFieldsOf(loaded: LoadedPlanners): SessionFields {
  const fields: SessionFields = {}
  for (const planner of partPlanners().values()) {
    const own = planner.sessionFields?.(loaded.contexts.get(planner.kind)) ?? {}
    for (const [key, value] of Object.entries(own) as [keyof SessionFields, never][]) {
      if (value !== undefined && fields[key] === undefined) fields[key] = value
    }
  }
  return fields
}
