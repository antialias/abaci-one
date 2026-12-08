/**
 * The planner registry (practice-kinds A28.7, S1): each kind's server-side
 * planner, by kind id, and the contract `generateSessionPlan` (the host) and
 * `/offers` call it through.
 *
 * The host knows no kind: it loads every registered planner's context in one
 * `Promise.all`, merges their `facts`, asks each plan part's planner for its
 * standing, allots the minutes, then asks each running part's planner to
 * outline and build its session parts. Adding a kind is a folder and a line
 * here (and its flag's name, when it has one); neither the host nor
 * `/offers` changes.
 *
 * Server by convention, not by `import 'server-only'` (§8 A31 (2)): the
 * package is not installed, and the unit tests load `session-planner.ts`
 * under plain Node. The kind-folder gate holds the importers to three
 * (`session-planner.ts`, `plan/offers.ts` and the dev route) and walks every
 * `'use client'` module's runtime imports to keep it out of the browser.
 */

import type { PlanPart, PracticePlan } from '@/db/schema/player-session-preferences'
import type { PlanGenerationConfig } from '@/db/schema/session-plans'
import { getFlag } from '@/lib/feature-flags'
import type { ProblemGenerationMode } from '../config'
import type { FocusLean, FocusSlotCounts } from '../plan/trace'
import type { SessionMode } from '../session-mode'
import { arithmeticPlanner } from './arithmetic/planner'
import { countingPlanner } from './counting-by/planner'
import { dividePlanner } from './divide/planner'
import { friendsPlanner } from './friends/planner'
import type { KidFacts, LevelInfo, Standing, StoredPart } from './kind'
import { multiplyPlanner } from './multiply/planner'
import { readAbacusPlanner } from './read-abacus/planner'
import { timesTablesPlanner } from './times-tables/planner'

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
  /**
   * The practice plan this session builds (canonicalized), for a kind whose
   * part reads another part's settings (number size: Visualize and Linear
   * are never wider than the plan's Abacus)
   */
  plan?: PracticePlan
  /**
   * The move a grown-up asked this session to lean on (A57), read by the host
   * from the kid's stored request; never a caller's option. A part that leans
   * (`leansOn`) aims its focus and reinforce slots at it alone.
   */
  focusMove?: string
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
 * The host takes each from the planners of the running parts, in plan order
 * (`sessionFieldsOf`), and its own default when none gives it.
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
   * The feature flag that turns this kind on (A28.5); none = always on. A kind
   * whose flag is off is absent from `/offers`, and its plan parts sit out
   * with reason `off` (`availableKinds`).
   */
  readonly flag?: string
  /**
   * The feature flags that turn single presentations of this kind on (K8),
   * by presentation id; a presentation not named here follows the kind. An
   * off presentation is absent from `/offers`, and its plan parts sit out
   * with reason `off`, as an off kind's do (`availableKinds`).
   */
  readonly presentationFlags?: Readonly<Record<string, string>>
  /**
   * The kinds this one needs (kind ids): it is on only while each of them is
   * registered and on (`availableKinds`). A kind whose standing reads
   * another's fact (Divide reads Multiply's level) names it here, so it never
   * shows while that fact can never come.
   */
  readonly needs?: readonly string[]
  /**
   * The kid's context. With a request, the session's load; without one,
   * `/offers`' read of the standing alone. Never throws for want of the
   * kind's own content: the context records it, the standing answers
   * not-yet, and `blocker` names it (§8 A31).
   */
  loadContext(playerId: string, now: Date, request?: LoadRequest): Promise<Ctx>
  /** What this kind tells the others (A28.7); no kind publishes a fact yet */
  facts?(ctx: Ctx): KidFacts
  /** Pure; the readiness and mastered rules */
  standing(ctx: Ctx, presentation: string, facts: KidFacts): Standing
  level?(ctx: Ctx, presentation: string, settings: unknown, facts: KidFacts): LevelInfo | null
  /**
   * The seconds one item takes; `settings` are the plan part's, when it is in
   * the plan (a level nudge); `facts` the kid's, as `level` has them (a kind
   * whose ladder the kid's facts cap reads the capped level)
   */
  secondsPerItem?(
    ctx: Ctx,
    presentation: string,
    settings?: unknown,
    facts?: KidFacts
  ): number | null
  /**
   * Why none of this kind's parts can run, in the kind's own error (arithmetic:
   * `NoSkillsEnabledError`); null when they could. When no part of a plan
   * runs, the host throws the first blocker among the plan's kinds, in plan
   * order, else `NoEligiblePartsError`.
   */
  blocker?(ctx: Ctx): Error | null
  /**
   * What to do when every part sits out, as one sentence; the end of
   * `NoEligiblePartsError`'s message, in plan order.
   */
  readonly remedy?: string
  /** The session parts `plan` will build for this spec and their item counts, without building them */
  outline(spec: PlanSpec, ctx: Ctx, request: PlanRequest): PartOutline[]
  /** One plan part → one or more session parts, numbered from `spec.firstPartNumber` */
  plan(spec: PlanSpec, ctx: Ctx, request: PlanRequest): Promise<PlannedPart<Part>[]>
  sessionFields?(ctx: Ctx): SessionFields
  /**
   * Whether this plan part leans on a requested move (A57), and why not; the
   * rule `plan` follows when `request.focusMove` is set. Absent: the kind
   * cannot lean.
   */
  leansOn?(spec: PlanSpec, ctx: Ctx, skillId: string): FocusLean
  /**
   * What the parts this plan part built did with a requested move (A57), for
   * the plan's record; the kind reads its own items. Absent: all zero.
   */
  focusCounts?(built: readonly PlannedPart<Part>[], skillId: string): FocusSlotCounts
}

/** The registry holds planners of every context type */
export type AnyPartPlanner = PartPlanner<any, StoredPart>

/** The registered planners, by kind id, in registry order. */
export const partPlanners: ReadonlyMap<string, AnyPartPlanner> = new Map<string, AnyPartPlanner>([
  [arithmeticPlanner.kind, arithmeticPlanner as AnyPartPlanner],
  [readAbacusPlanner.kind, readAbacusPlanner as AnyPartPlanner],
  [friendsPlanner.kind, friendsPlanner as AnyPartPlanner],
  [countingPlanner.kind, countingPlanner as AnyPartPlanner],
  [timesTablesPlanner.kind, timesTablesPlanner as AnyPartPlanner],
  [multiplyPlanner.kind, multiplyPlanner as AnyPartPlanner],
  [dividePlanner.kind, dividePlanner as AnyPartPlanner],
])

/**
 * Whether a kind is on, or, given a presentation, whether that presentation
 * of it is (A28.5, K8)
 */
export type IsKindOn = (kind: string, presentation?: string) => boolean

/**
 * Whether a kind is on, given the kinds whose own flag is off: not one of
 * them, and every kind it `needs` registered and on, all the way down (a
 * cycle is off). Pure.
 */
export function kindOnWithNeeds(
  planners: ReadonlyMap<string, Pick<AnyPartPlanner, 'needs'>>,
  offKinds: ReadonlySet<string>
): (kind: string) => boolean {
  const on = (kind: string, path: readonly string[]): boolean =>
    !offKinds.has(kind) &&
    !path.includes(kind) &&
    (planners.get(kind)?.needs ?? []).every(
      (need) => planners.has(need) && on(need, [...path, kind])
    )
  return (kind) => on(kind, [])
}

/**
 * Which kinds and presentations are on (A28.5, K8): a kind is off when its
 * planner names a flag that is off, or a kind it `needs` is not registered
 * or not on; a presentation is off when its kind is, or when its planner
 * names a presentation flag for it that is off. A kind with no planner or
 * no flag (and no needs) is on. Reads only the flags some planner names.
 */
export async function availableKinds(): Promise<IsKindOn> {
  const flags: { kind: string; presentation?: string; flag: string }[] = []
  for (const planner of partPlanners.values()) {
    if (planner.flag !== undefined) flags.push({ kind: planner.kind, flag: planner.flag })
    for (const [presentation, flag] of Object.entries(planner.presentationFlags ?? {})) {
      flags.push({ kind: planner.kind, presentation, flag })
    }
  }
  const read = await Promise.all(flags.map((f) => getFlag(f.flag)))
  const off = flags.filter((_, i) => !read[i]?.enabled)
  const offKinds = new Set(off.filter((f) => f.presentation === undefined).map((f) => f.kind))
  const offPresentations = new Set(
    off.filter((f) => f.presentation !== undefined).map((f) => `${f.kind}:${f.presentation}`)
  )
  const kindOn = kindOnWithNeeds(partPlanners, offKinds)
  return (kind, presentation) =>
    kindOn(kind) && (presentation === undefined || !offPresentations.has(`${kind}:${presentation}`))
}

/** Every registered planner's context and the merged facts. */
export interface LoadedPlanners {
  contexts: ReadonlyMap<string, unknown>
  facts: KidFacts
}

/**
 * Each available planner's `loadContext`, in one `Promise.all`, then their
 * `facts`. A planner whose kind is off is not loaded.
 */
export async function loadPlanners(
  playerId: string,
  now: Date,
  request?: LoadRequest,
  isKindOn: IsKindOn = () => true
): Promise<LoadedPlanners> {
  const planners = [...partPlanners.values()].filter((p) => isKindOn(p.kind))
  const loaded = await Promise.all(planners.map((p) => p.loadContext(playerId, now, request)))
  const contexts = new Map<string, unknown>()
  let facts: KidFacts = {}
  planners.forEach((planner, i) => {
    contexts.set(planner.kind, loaded[i])
    if (planner.facts) facts = { ...facts, ...planner.facts(loaded[i]) }
  })
  return { contexts, facts }
}

/** The loaded planner of a kind and its context; null when the kind has none or was not loaded. */
function loadedPlanner(
  loaded: LoadedPlanners,
  kind: string
): { planner: AnyPartPlanner; ctx: unknown } | null {
  const planner = partPlanners.get(kind)
  if (!planner || !loaded.contexts.has(kind)) return null
  return { planner, ctx: loaded.contexts.get(kind) }
}

/** A part's standing through its kind's planner; null when the kind has no planner. */
export function standingOf(
  loaded: LoadedPlanners,
  kind: string,
  presentation: string
): Standing | null {
  const own = loadedPlanner(loaded, kind)
  return own ? own.planner.standing(own.ctx, presentation, loaded.facts) : null
}

/** A part's level through its kind's planner (A28.8); null when it has none. */
export function levelOf(
  loaded: LoadedPlanners,
  kind: string,
  presentation: string,
  settings: unknown
): LevelInfo | null {
  const own = loadedPlanner(loaded, kind)
  return own?.planner.level?.(own.ctx, presentation, settings, loaded.facts) ?? null
}

/** A presentation's pace through its kind's planner; null when the kind gives none. */
export function secondsPerItemOf(
  loaded: LoadedPlanners,
  kind: string,
  presentation: string,
  settings?: unknown
): number | null {
  const own = loadedPlanner(loaded, kind)
  return own?.planner.secondsPerItem?.(own.ctx, presentation, settings, loaded.facts) ?? null
}

/** The distinct kinds of some plan parts, in plan order. */
function kindsInOrder(parts: readonly Pick<PlanPart, 'kind'>[]): string[] {
  return [...new Set(parts.map((p) => p.kind))]
}

/** The first blocker among the plan's kinds, in plan order (§8 A31); null when none names one. */
export function blockerOf(
  loaded: LoadedPlanners,
  parts: readonly Pick<PlanPart, 'kind'>[]
): Error | null {
  for (const kind of kindsInOrder(parts)) {
    const own = loadedPlanner(loaded, kind)
    const blocker = own?.planner.blocker?.(own.ctx) ?? null
    if (blocker) return blocker
  }
  return null
}

/** What the plan's kinds say to do when every part sat out, in plan order. */
export function remediesOf(parts: readonly Pick<PlanPart, 'kind'>[]): string[] {
  return kindsInOrder(parts).flatMap((kind) => {
    const remedy = partPlanners.get(kind)?.remedy
    return remedy ? [remedy] : []
  })
}

/**
 * The session-wide fields, each from the planners of the running parts, in
 * plan order (the first that gives it); a field none gives is absent, for
 * the host's own default.
 */
export function sessionFieldsOf(
  loaded: LoadedPlanners,
  running: readonly Pick<PlanPart, 'kind'>[]
): SessionFields {
  const fields: SessionFields = {}
  for (const kind of kindsInOrder(running)) {
    const own = loadedPlanner(loaded, kind)
    const given = own?.planner.sessionFields?.(own.ctx) ?? {}
    for (const [key, value] of Object.entries(given) as [keyof SessionFields, never][]) {
      if (value !== undefined && fields[key] === undefined) fields[key] = value
    }
  }
  return fields
}
