/**
 * What arithmetic tells other kinds (A28.7 `KidFacts`), from what its
 * planner already loaded. Pure.
 */

import type { KidFacts } from '../kind'

/**
 * The digits of the widest answer among the kid's recent counted tries
 * (arithmetic's history, newest first): the columns the kid has already
 * worked on the abacus. Undefined with no such try.
 */
export function widestAnswerDigitsOf(
  history: readonly { problem?: { answer?: unknown } | null }[]
): number | undefined {
  let widest = 0
  for (const row of history) {
    const answer = row.problem?.answer
    if (typeof answer !== 'number' || !Number.isFinite(answer)) continue
    widest = Math.max(widest, String(Math.trunc(Math.abs(answer))).length)
  }
  return widest > 0 ? widest : undefined
}

/** The ids of the skills in practice (`practiceLevel` other than `none`), in load order */
export function practisingSkillIdsOf(
  skillMastery: readonly { skillId: string; practiceLevel: string }[]
): string[] {
  return skillMastery.filter((s) => s.practiceLevel !== 'none').map((s) => s.skillId)
}

/** What a load holds toward its facts (each as the load found it) */
export interface ArithmeticFactInputs {
  widestAnswerDigits?: number
  practisingSkillIds?: readonly string[]
  abacusRods?: number
  abacusRodsSaved?: boolean
  weakSkillIds?: readonly string[]
  /** The linear-readiness explanation's learned skills (`learnedSkillIds`), when the load computed one */
  learnedSkillIds?: ReadonlySet<string>
}

/** The facts of a context; a fact it does not hold (or an empty list) is absent */
export function arithmeticFacts({
  widestAnswerDigits,
  practisingSkillIds,
  abacusRods,
  abacusRodsSaved,
  weakSkillIds,
  learnedSkillIds,
}: ArithmeticFactInputs): KidFacts {
  return {
    ...(widestAnswerDigits === undefined ? {} : { widestAnswerDigits }),
    ...(practisingSkillIds && practisingSkillIds.length > 0 ? { practisingSkillIds } : {}),
    ...(abacusRods === undefined ? {} : { abacusRods }),
    // Said only beside the rods, and only when true: absent reads as not saved
    ...(abacusRods !== undefined && abacusRodsSaved ? { abacusRodsSaved } : {}),
    ...(weakSkillIds && weakSkillIds.length > 0 ? { weakSkillIds } : {}),
    ...(learnedSkillIds && learnedSkillIds.size > 0
      ? { learnedSkillIds: [...learnedSkillIds] }
      : {}),
  }
}
