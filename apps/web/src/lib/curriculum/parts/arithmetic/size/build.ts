/**
 * A part's stretch slots (number size N2, N4): how many, their constraints,
 * where they go when purposes are not shuffled, and the fallback that makes
 * a stretch slot the generator cannot build an ordinary focus slot, so a
 * session never fails to build because of width. Pure apart from the
 * generator it calls; `plan.ts` builds the part around it.
 */

import type { GeneratedProblem, ProblemConstraints, ProblemSlot } from '@/db/schema/session-plans'
import type { SkillCostCalculator } from '@/utils/skillComplexity'
import { generateProblemFromConstraints, ProblemGenerationError } from '../../../problem-generator'
import type { TermCountExplanation } from '../config/term-count-scaling'
import { sampleCandidatesFor } from './levels'

/** What a part is asked to stretch with: the width, the share of its problems, the skills */
export interface StretchRequest {
  /** The stretch problems' widest term, in digits (`stretchDigitsAt(level)`) */
  digits: number
  /** The share of the part's problems that stretch (the flag's `stretchShare`) */
  share: number
  /** The solid skills as a skill set: the only skills a stretch problem may use */
  allowedSkills: NonNullable<ProblemConstraints['allowedSkills']>
}

/** The part's size: its ordinary width, and its stretch when it has one */
export interface PartSizeRequest {
  /** The ordinary slots' widest term, in digits (`sizeDigitsAt(level)`; today's is 2) */
  digits: number
  stretch?: StretchRequest
}

/** `round(share × n)`, at most n − 1, so a part keeps one ordinary problem */
export function stretchCountOf(problemCount: number, share: number): number {
  if (!(share > 0) || problemCount < 2) return 0
  return Math.max(0, Math.min(problemCount - 1, Math.round(share * problemCount)))
}

/**
 * One stretch slot: purpose `challenge` (a tab on an older bundle draws it as
 * a Challenge problem), `stretch.digits`, a wide first term and the rest to
 * the same width, the solid skills only (no targets), the part's forbidden
 * skills and the slot's own comfort range, under the part's focus maximum
 * with no minimum (a wide problem of direct additions is a fair stretch)
 */
export function stretchSlotOf(params: {
  index: number
  stretch: StretchRequest
  forbiddenSkills: ProblemConstraints['forbiddenSkills']
  termCount: { min: number; max: number }
  termCountExplanation: TermCountExplanation
  maxComplexityBudgetPerTerm: number | null | undefined
}): ProblemSlot {
  const { index, stretch, forbiddenSkills, termCount, termCountExplanation } = params
  const max = params.maxComplexityBudgetPerTerm ?? undefined
  const sampleCandidates = sampleCandidatesFor(stretch.digits)
  const constraints: ProblemConstraints = {
    allowedSkills: stretch.allowedSkills,
    targetSkills: undefined,
    forbiddenSkills,
    termCount,
    digitRange: { min: stretch.digits, max: stretch.digits },
    ...(sampleCandidates !== undefined && { sampleCandidates }),
    ...(max !== undefined && { maxComplexityBudgetPerTerm: max }),
  }
  return {
    slotId: crypto.randomUUID(),
    index,
    purpose: 'challenge',
    stretch: { digits: stretch.digits },
    constraints,
    problem: undefined,
    complexityBounds: max !== undefined ? { max } : {},
    termCountExplanation,
  }
}

/**
 * The slots in order when purposes are not shuffled: a stretch slot at every
 * `round(1 / share)`-th position (5th, 10th, … at 0.2), the rest after the
 * last ordinary slot; re-indexed
 */
export function placeStretchSlots(
  ordinary: readonly ProblemSlot[],
  stretch: readonly ProblemSlot[],
  share: number
): ProblemSlot[] {
  const every = Math.max(2, Math.round(1 / share))
  const out: ProblemSlot[] = []
  let o = 0
  let s = 0
  while (o < ordinary.length || s < stretch.length) {
    if (s < stretch.length && ((out.length + 1) % every === 0 || o >= ordinary.length)) {
      out.push(stretch[s++])
    } else {
      out.push(ordinary[o++])
    }
  }
  return out.map((slot, i) => ({ ...slot, index: i }))
}

/** Today's width: an ordinary slot's digits when it is not wider */
const TODAY_DIGITS = 2

/**
 * An ordinary slot at today's width: `digitRange` 1–2, enumerated (no
 * `sampleCandidates`), everything else as it was
 */
function atTodaysWidth(slot: ProblemSlot): ProblemSlot {
  const { sampleCandidates: _sampled, ...constraints } = slot.constraints
  return { ...slot, constraints: { ...constraints, digitRange: { min: 1, max: TODAY_DIGITS } } }
}

/**
 * An ordinary slot with its problem. A wider slot (size level 2 and up)
 * whose problem cannot be built (`ProblemGenerationError`) is built at
 * today's width instead, and is then an ordinary slot in every way; at
 * today's width any error is thrown as today.
 */
function ordinaryWithProblem(
  slot: ProblemSlot,
  costCalculator: SkillCostCalculator | undefined
): ProblemSlot {
  if ((slot.constraints.digitRange?.max ?? TODAY_DIGITS) <= TODAY_DIGITS) {
    return { ...slot, problem: generateProblemFromConstraints(slot.constraints, costCalculator) }
  }
  try {
    return { ...slot, problem: generateProblemFromConstraints(slot.constraints, costCalculator) }
  } catch (err) {
    if (!(err instanceof ProblemGenerationError)) throw err
    if (process.env.DEBUG_SESSION_PLANNER === 'true') {
      console.log(
        `[SessionPlanner] number size: a ${slot.constraints.digitRange?.max}-digit slot fell back to ${TODAY_DIGITS} digits`
      )
    }
    const narrow = atTodaysWidth(slot)
    return {
      ...narrow,
      problem: generateProblemFromConstraints(narrow.constraints, costCalculator),
    }
  }
}

/**
 * The slot with its problem; a session never fails to build because of size.
 * A stretch slot whose problem cannot be built (`ProblemGenerationError`)
 * becomes `fallback()`, an ordinary focus slot at its place; an ordinary
 * slot wider than today's that cannot be built is built at today's width
 * (`ordinaryWithProblem`). Any other error is thrown as today.
 */
export function slotWithProblem(
  slot: ProblemSlot,
  costCalculator: SkillCostCalculator | undefined,
  fallback: () => ProblemSlot
): ProblemSlot {
  if (!slot.stretch) return ordinaryWithProblem(slot, costCalculator)
  let problem: GeneratedProblem
  try {
    problem = generateProblemFromConstraints(slot.constraints, costCalculator)
  } catch (err) {
    if (!(err instanceof ProblemGenerationError)) throw err
    if (process.env.DEBUG_SESSION_PLANNER === 'true') {
      console.log(
        `[SessionPlanner] number size: a ${slot.stretch.digits}-digit stretch slot fell back to focus`
      )
    }
    return ordinaryWithProblem({ ...fallback(), index: slot.index }, costCalculator)
  }
  return { ...slot, problem }
}
