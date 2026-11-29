/**
 * The part a paced presentation runs (Flash K8, Listening K10): problems of
 * exactly the level's numbers, one or two digits, on the kid's ready skills
 * only, sized by the level's seconds an item, stepping down a level when the
 * skills cannot make one (A33 F1). One function for both; each presentation
 * names its ladder and what its part stores of a level. Server-only (the
 * problem generator).
 */

import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import type { ProblemSlot, SessionPart } from '@/db/schema/session-plans'
import type { SkillCostCalculator } from '@/utils/skillComplexity'
import {
  generateProblemFromConstraints,
  ProblemGenerationError,
} from '../../../../problem-generator'
import type { PlannedPart, PlanSpec } from '../../../planner-registry'
import { buildConstraintsFromPracticingSkills } from '../../plan'

/** A presentation's ladder, as its part is built */
export interface PacedLadder<Extra extends object> {
  presentation: string
  /** The ladder's top step */
  steps: number
  /** The numbers in every problem at a level (clamped to the ladder) */
  termsAt(level: number): number
  /** Seconds one item takes at a level (sizes the part) */
  secondsPerItemAt(level: number): number
  /** What the part stores of its level beside `level` (its pacing) */
  extraAt(level: number): Extra
}

export type PacedPart<Extra extends object> = SessionPart & { level: number } & Extra

/** Items in the part at a level: minutes over the level's seconds an item, at least 2 */
export function pacedItemCount<Extra extends object>(
  spec: PlanSpec,
  ladder: PacedLadder<Extra>,
  level: number,
  override?: number
): number {
  return override ?? Math.max(2, Math.floor((spec.minutes * 60) / ladder.secondsPerItemAt(level)))
}

/** Generator calls a slot gets before its level is judged too long for the kid's skills */
const CALLS_PER_SLOT = 4

function problemOf(
  constraints: ProblemSlot['constraints'],
  costCalculator: SkillCostCalculator | undefined
) {
  for (let call = 1; ; call++) {
    try {
      return generateProblemFromConstraints(constraints, costCalculator)
    } catch (error) {
      if (!(error instanceof ProblemGenerationError) || call >= CALLS_PER_SLOT) throw error
    }
  }
}

/** The part at one level: `count` problems of exactly its numbers, or a generation error */
function pacedPartAt<Extra extends object>(
  spec: PlanSpec,
  readySkills: readonly PlayerSkillMastery[],
  costCalculator: SkillCostCalculator | undefined,
  ladder: PacedLadder<Extra>,
  level: number,
  override?: number
): PlannedPart<PacedPart<Extra>> {
  const base = buildConstraintsFromPracticingSkills([...readySkills])
  const terms = ladder.termsAt(level)
  const constraints = {
    allowedSkills: base.allowedSkills,
    targetSkills: base.targetSkills,
    forbiddenSkills: base.forbiddenSkills,
    termCount: { min: terms, max: terms },
    digitRange: { min: 1, max: 2 },
  }
  const count = pacedItemCount(spec, ladder, level, override)
  const slots: ProblemSlot[] = Array.from({ length: count }, (_, index) => ({
    slotId: crypto.randomUUID(),
    index,
    purpose: 'focus',
    constraints,
    problem: problemOf(constraints, costCalculator),
  }))
  return {
    kind: 'arithmetic',
    partNumber: spec.firstPartNumber,
    type: ladder.presentation as SessionPart['type'],
    presentation: ladder.presentation,
    format: 'vertical',
    useAbacus: false,
    slots,
    estimatedMinutes: Math.round(spec.minutes),
    gameAfter: spec.part.gameAfter,
    level,
    ...ladder.extraAt(level),
  } as PlannedPart<PacedPart<Extra>>
}

/**
 * The part at the highest level, at most the one asked, that the kid's ready
 * skills can make: a long sum of addition-only skills is often impossible
 * (seven numbers on `basic.directAddition` alone mostly are). A level whose
 * slot fails all its calls is dropped for the one below, the whole part
 * built again there (numbers, pacing, items); at level 1 the error stands.
 * The part stores the level it runs, so its tries and the ladder read the
 * truth.
 */
export function buildPacedPart<Extra extends object>(
  spec: PlanSpec,
  readySkills: readonly PlayerSkillMastery[],
  costCalculator: SkillCostCalculator | undefined,
  ladder: PacedLadder<Extra>,
  override?: number
): PlannedPart<PacedPart<Extra>> {
  const asked = Math.min(ladder.steps, Math.max(1, Math.round(spec.level?.level ?? 1)))
  for (let level = asked; ; level--) {
    try {
      return pacedPartAt(spec, readySkills, costCalculator, ladder, level, override)
    } catch (error) {
      if (!(error instanceof ProblemGenerationError) || level <= 1) throw error
    }
  }
}
