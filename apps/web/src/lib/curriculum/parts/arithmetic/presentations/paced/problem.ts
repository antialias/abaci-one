/**
 * One paced problem from its constraints (Flash K8 and A47, Listening K10):
 * up to `CALLS_PER_SLOT` generator calls before the constraints are judged
 * too much for the kid's skills. Pure: the generator holds no outside state
 * (it draws from `Math.random`), so the server may call it inside a try's
 * write.
 */

import type { GeneratedProblem, ProblemSlot } from '@/db/schema/session-plans'
import type { SkillCostCalculator } from '@/utils/skillComplexity'
import {
  generateProblemFromConstraints,
  ProblemGenerationError,
} from '../../../../problem-generator'

/** Generator calls a slot gets before its level is judged too long for the kid's skills */
export const CALLS_PER_SLOT = 4

/** A problem, or the last call's `ProblemGenerationError` after `CALLS_PER_SLOT` calls */
export function problemOf(
  constraints: ProblemSlot['constraints'],
  costCalculator: SkillCostCalculator | undefined
): GeneratedProblem {
  for (let call = 1; ; call++) {
    try {
      return generateProblemFromConstraints(constraints, costCalculator)
    } catch (error) {
      if (!(error instanceof ProblemGenerationError) || call >= CALLS_PER_SLOT) throw error
    }
  }
}
