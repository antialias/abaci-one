/**
 * The errors a plan ends in when nothing of it can run (practice-kinds
 * A28.2, §8 A31). A leaf: the route, a kind's planner and the host import
 * them without loading the planner or its registry.
 */

import type { SkippedPart } from '@/db/schema/session-plans'
import { describeSkippedPart } from '../skipped-parts'

/**
 * Arithmetic's blocker (its planner's `blocker`): no skill is turned on for
 * the kid, so none of its parts can run.
 */
export class NoSkillsEnabledError extends Error {
  code = 'NO_SKILLS_ENABLED' as const

  constructor() {
    super(
      'Cannot generate a practice session: no skills are enabled for this student. ' +
        'Please enable at least one skill in the skill selector before starting a session.'
    )
    this.name = 'NoSkillsEnabledError'
  }
}

/**
 * Error thrown when every part of the plan sits out and no kind names a
 * blocker of its own (e.g. abacus left out and no visual/linear skills).
 * Previously this produced a 0-part plan that crashed downstream with a NaN
 * weight.
 *
 * The message names each sat-out part by its registered label
 * (`describeSkippedPart`), then what the plan's kinds say to do
 * (`PartPlanner.remedy`, in plan order).
 */
export class NoEligiblePartsError extends Error {
  code = 'NO_ELIGIBLE_PARTS' as const
  /** Why each requested part was gated out — the same reasons a successful plan reports. */
  skippedParts: SkippedPart[]

  constructor(skippedParts: SkippedPart[] = [], remedies: readonly string[] = []) {
    const detail =
      skippedParts.length > 0 ? ` ${skippedParts.map(describeSkippedPart).join('. ')}.` : ''
    const remedy = remedies.map((r) => ` ${r}`).join('')
    super(
      'Cannot generate a practice session: none of the requested part types have ' +
        `eligible skills.${detail}${remedy}`
    )
    this.skippedParts = skippedParts
    this.name = 'NoEligiblePartsError'
  }
}
