/**
 * One Flash problem at a set of dials (A47), for a slot of the part as it is
 * built and for the slot the server makes anew after a try. Up to four
 * generator calls at the dials asked (`paced/problem.ts`); when they all
 * fail, the same at one sums step easier, else one number fewer, and so on
 * down to the easiest the bounds offer. The slot stores the dials its
 * problem was made at, which are the dials asked unless the chain stepped
 * down. Null only when even the easiest fails. Pure.
 */

import type { GeneratedProblem, ProblemConstraints } from '@/db/schema/session-plans'
import type { SkillCostCalculator } from '@/utils/skillComplexity'
import { ProblemGenerationError } from '../../../../problem-generator'
import { problemOf } from '../paced/problem'
import { clampDials, constraintsOf, type FlashBounds, type FlashDials, stepDial } from './dials'

/** The dials a slot tries in turn: these, then one sums step easier, else one number fewer, … */
export function fallbackDialsOf(dials: FlashDials, bounds: FlashBounds): FlashDials[] {
  const chain = [clampDials(dials, bounds)]
  for (;;) {
    const at = chain[chain.length - 1]
    const easier = stepDial(at, 'sums', -1, bounds) ?? stepDial(at, 'numbers', -1, bounds)
    if (!easier) return chain
    chain.push(easier)
  }
}

/** A problem made at a slot's dials, with the dials and constraints it was made at */
export interface FlashMade {
  dials: FlashDials
  problem: GeneratedProblem
  constraints: ProblemConstraints
}

/**
 * A problem at these dials, down the fallback chain; null when every step
 * fails. `base` is the kid's allowed skills (a stored Flash slot's
 * `constraints.allowedSkills`); the base forbids nothing beyond the dials.
 */
export function flashProblemAt(
  dials: FlashDials,
  base: Pick<ProblemConstraints, 'allowedSkills'>,
  bounds: FlashBounds,
  costCalculator?: SkillCostCalculator
): FlashMade | null {
  for (const at of fallbackDialsOf(dials, bounds)) {
    const constraints = constraintsOf(at, { allowedSkills: base.allowedSkills })
    try {
      return { dials: at, problem: problemOf(constraints, costCalculator), constraints }
    } catch (error) {
      if (!(error instanceof ProblemGenerationError)) throw error
    }
  }
  return null
}
