/**
 * One Flash problem at a set of dials (A47), for a slot of the part as it is
 * built and for the slot the server makes anew after a try. Up to four
 * generator calls at the dials asked (`paced/problem.ts`); when they all
 * fail, the same at one sums step easier, else one number fewer, and so on
 * down to the easiest the bounds offer. The slot stores the dials its
 * problem was made at, which are the dials asked unless the chain stepped
 * down. Null only when even the easiest fails. `flashSlotOf` makes the
 * slot a run's dials ask for and settles the run on what was made (review
 * F3). No skill cost calculator: the dials' constraints set no complexity
 * budget, and a problem made in a try's write has none to hand (review F8),
 * so every Flash problem is made the same way. Pure.
 */

import type { GeneratedProblem, ProblemConstraints } from '@/db/schema/session-plans'
import { ProblemGenerationError } from '../../../../problem-generator'
import { problemOf } from '../paced/problem'
import {
  clampDials,
  constraintsOf,
  type FlashBounds,
  type FlashDials,
  type FlashRun,
  sameDials,
  settleDials,
  stepDial,
} from './dials'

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
  bounds: FlashBounds
): FlashMade | null {
  for (const at of fallbackDialsOf(dials, bounds)) {
    const constraints = constraintsOf(at, { allowedSkills: base.allowedSkills })
    try {
      return { dials: at, problem: problemOf(constraints, undefined), constraints }
    } catch (error) {
      if (!(error instanceof ProblemGenerationError)) throw error
    }
  }
  return null
}

/**
 * Makes and settles in turn at most this many times: each settle takes the
 * made dials or finds a dial (three), and everyday always takes them
 */
const SETTLE_ROUNDS = 6

/** The slot a run asks for, and the run settled on it */
export interface FlashSlotMade {
  /** The run, its dials those `made` was made at (or the kept slot's) */
  run: FlashRun
  /** The new problem; null when the slot keeps its own (`keep`) or none could be made */
  made: FlashMade | null
  /** True when not even the easiest dials gave a problem */
  failed: boolean
}

/**
 * The next slot at the run's dials, the run settled on the dials it was made
 * at (`settleDials`, review F3): made again while the settle moves the run
 * on. `keep` is the slot's own dials: when the run asks for them the slot
 * keeps its problem. When nothing can be made the run takes the kept slot's
 * dials, so the run and the next slot still agree.
 */
export function flashSlotOf(
  run: FlashRun,
  base: Pick<ProblemConstraints, 'allowedSkills'>,
  at: string,
  keep: FlashDials | null = null
): FlashSlotMade {
  let current = run
  for (let round = 0; round < SETTLE_ROUNDS; round++) {
    if (keep && sameDials(keep, current.dials)) return { run: current, made: null, failed: false }
    const made = flashProblemAt(current.dials, base, current.bounds)
    if (!made) {
      return { run: keep ? { ...current, dials: keep } : current, made: null, failed: true }
    }
    const settled = settleDials(current, made.dials, at)
    if (sameDials(settled.dials, made.dials)) return { run: settled, made, failed: false }
    current = settled
  }
  // Not reached (see SETTLE_ROUNDS); the run still takes what was made last
  const made = flashProblemAt(current.dials, base, current.bounds)
  return made
    ? { run: { ...current, dials: made.dials }, made, failed: false }
    : { run: keep ? { ...current, dials: keep } : current, made: null, failed: true }
}
