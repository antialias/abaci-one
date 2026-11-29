/**
 * Where a kid stands with each of arithmetic's presentations (practice-kinds
 * A28.5, A28.7): the readiness gates that decided which requested parts ran,
 * from `lib/curriculum/part-gating.ts`, which this file replaces.
 *
 * - `abacus` is always ready.
 * - `visualization` is ready when a skill is at the visual practice level.
 * - `linear`, with `linear_readiness.enabled` off, rides on the visual
 *   coupling (the legacy behaviour); with it on, it is ready when a skill is
 *   linear-ready after the teacher's vetoes, `vetoed` when some are ready
 *   only before them, else `not-ready`, with the frontier's progress.
 *
 * A part that is `not-yet` sits out of the session with its `code` as the
 * reason (`SkippedPartReason`). The sentences are the start screen's (A28.11
 * C40–C43; C41 is `LinearLockNote`'s words).
 *
 * `generateSessionPlan` and `lib/curriculum/plan/offers.ts` call this
 * directly until K6a-2 puts it behind the planner registry.
 *
 * Pure and client-safe: no database, no flags; the caller loads the inputs.
 */

import {
  getCategoryDisplayName,
  getSkillCategory,
  type SkillCategoryKey,
} from '@/constants/skillCategories'
import type { SessionPartType, SkippedPart, SkippedPartReason } from '@/db/schema/session-plans'
import type { LinearReadinessExplanation } from '../../linear-readiness'
import type { Standing } from '../kind'

export interface ArithmeticStandingInput {
  /** At least one skill is at the visual practice level */
  hasVisualSkills: boolean
  /** The L3 derived-readiness flag */
  linearReadinessEnabled: boolean
  /** Linear-ready skills after teacher vetoes (flag on only) */
  linearReadyCount: number
  /** Linear-ready skills ignoring vetoes (flag on only): separates "vetoed" from "not ready" */
  linearReadyBeforeVetoCount: number
  /** The stage holding number sentences back (flag on only), for the not-yet sentence and progress */
  frontier?: { name: string; solidCount: number; total: number } | null
  /** Display names of the vetoed categories that hold linear-ready skills (flag on only) */
  vetoedCategoryNames?: readonly string[]
}

const NO_VISUAL = 'no skill is marked ready for it yet.'

/**
 * Every presentation's standing in a session's load that found no skill
 * turned on (the planner's `noSkills`, §8 A31); `/offers` never answers it.
 */
export const NO_SKILLS_STANDING: Standing = {
  state: 'not-yet',
  code: 'no-skills',
  reason: 'no skill is turned on yet.',
}

function notYet(
  code: SkippedPartReason,
  reason: string,
  progress?: { done: number; of: number }
): Standing {
  return progress
    ? { state: 'not-yet', code, reason, progress }
    : { state: 'not-yet', code, reason }
}

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
}

/** The standing of one of arithmetic's presentations; an id it does not have is ready (A28.5). */
export function arithmeticStanding(input: ArithmeticStandingInput, presentation: string): Standing {
  if (presentation === 'visualization') {
    return input.hasVisualSkills ? { state: 'ready' } : notYet('no-visual-skills', NO_VISUAL)
  }
  if (presentation !== 'linear') return { state: 'ready' }
  if (!input.linearReadinessEnabled) {
    // Flag off: linear rides on the visual coupling (legacy behaviour)
    return input.hasVisualSkills ? { state: 'ready' } : notYet('no-visual-skills', NO_VISUAL)
  }
  if (input.linearReadyCount > 0) return { state: 'ready' }
  if (input.linearReadyBeforeVetoCount > 0) {
    const names = input.vetoedCategoryNames ?? []
    return notYet(
      'vetoed',
      names.length > 0 ? `you said 'not yet' for ${joinNames(names)}.` : "you said 'not yet'."
    )
  }
  const frontier = input.frontier
  if (frontier) {
    return notYet(
      'not-ready',
      `opens when ${frontier.name} are practiced and mastered. ${frontier.solidCount} of ${frontier.total} there.`,
      { done: frontier.solidCount, of: frontier.total }
    )
  }
  return notYet('not-ready', NO_VISUAL)
}

export interface ResolveEnabledPartTypesInput extends ArithmeticStandingInput {
  /** Parts the caller asked for */
  partsToInclude: Record<SessionPartType, boolean>
}

export interface ResolvedPartTypes {
  enabledPartTypes: SessionPartType[]
  skippedParts: SkippedPart[]
}

/**
 * Today's three parts the caller asked for, through their standing, in
 * canonical order: the ones that run and the ones that sit out, with why.
 */
export function resolveEnabledPartTypes(input: ResolveEnabledPartTypesInput): ResolvedPartTypes {
  const enabledPartTypes: SessionPartType[] = []
  const skippedParts: SkippedPart[] = []
  for (const type of ['abacus', 'visualization', 'linear'] as const) {
    if (!input.partsToInclude[type]) continue
    const standing = arithmeticStanding(input, type)
    if (standing.state === 'not-yet') {
      skippedParts.push({ type, reason: standing.code as SkippedPartReason })
    } else {
      enabledPartTypes.push(type)
    }
  }
  return { enabledPartTypes, skippedParts }
}

/**
 * The standing's inputs from what the planner loads: the visual gate, the
 * flag, and the linear-readiness explanation with the teacher's vetoes (the
 * categories, by key).
 */
export function arithmeticStandingInputOf(params: {
  hasVisualSkills: boolean
  linearReadinessEnabled: boolean
  explanation: LinearReadinessExplanation | null
  vetoedCategories: ReadonlySet<string>
}): ArithmeticStandingInput {
  const { hasVisualSkills, linearReadinessEnabled, explanation, vetoedCategories } = params
  const vetoed = new Set<SkillCategoryKey>()
  for (const skillId of explanation?.readyBeforeVetoSkillIds ?? []) {
    const category = getSkillCategory(skillId)
    if (category && vetoedCategories.has(category)) vetoed.add(category)
  }
  return {
    hasVisualSkills,
    linearReadinessEnabled,
    linearReadyCount: explanation?.readySkillIds.size ?? 0,
    linearReadyBeforeVetoCount: explanation?.readyBeforeVetoSkillIds.size ?? 0,
    frontier: explanation?.frontier ?? null,
    vetoedCategoryNames: [...vetoed].map(getCategoryDisplayName),
  }
}
