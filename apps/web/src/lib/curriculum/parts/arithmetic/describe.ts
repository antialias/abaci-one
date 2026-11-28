/**
 * How an arithmetic try and item are told (practice-kinds plan §1.3
 * `describe`, K5b `storyOf`/`itemFacts`): what the song's stats, the share
 * card, the observer, MCP and logs name a problem by. Moved from the song's
 * stats extraction (`extract-session-stats.ts`) and the share facts
 * (`song-share/sessionFacts.ts`), which read them through the kind.
 *
 * Pure, client-safe.
 */

import type { GeneratedProblem, ProblemSlot, SlotResult } from '@/db/schema/session-plans'
import { getSkillDisplayName } from '@/utils/skillSearch'
import type { ItemFacts, TryStory } from '../kind'

/** `12 + 5 - 3 = 14`: the terms as a sentence, then the answer. */
export function formatProblemExpression(terms: number[], answer: number): string {
  const expression = terms
    .map((term, index) => {
      if (index === 0) return String(term)
      return term < 0 ? ` - ${Math.abs(term)}` : ` + ${term}`
    })
    .join('')
  return `${expression} = ${answer}`
}

/** Trimmed, non-empty, first occurrence kept, at most `limit` */
function uniqueStrings(values: Array<string | null | undefined>, limit = Number.POSITIVE_INFINITY) {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const trimmed = value?.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    result.push(trimmed)
    if (result.length >= limit) break
  }
  return result
}

function displaySkill(skillId: string): string {
  return getSkillDisplayName(skillId).replace(/\s+/g, ' ').trim()
}

/** The skills a problem asks for: required, then its trace's (may repeat). */
function problemSkillIds(problem: GeneratedProblem): string[] {
  return [
    ...(problem.skillsRequired ?? []),
    ...(problem.generationTrace?.allSkills ?? []),
    ...(problem.generationTrace?.steps?.flatMap((step) => step.skillsUsed ?? []) ?? []),
  ]
}

/** The trace's steps with their skills, else "Used <skill>" per required skill. */
function strategyStepsOf(problem: GeneratedProblem): string[] {
  const trace = problem.generationTrace
  if (!trace?.steps?.length) {
    return uniqueStrings(
      (problem.skillsRequired ?? []).map((skill) => `Used ${displaySkill(skill)}`),
      3
    )
  }

  const stepNotes = trace.steps
    .filter((step) => step.skillsUsed?.length)
    .map((step) => {
      const skills = uniqueStrings(step.skillsUsed.map(displaySkill), 3).join(', ')
      return `${step.operation} using ${skills}`
    })

  return uniqueStrings(stepNotes, 4)
}

/**
 * The song's story of an arithmetic try (the kind's `storyOf`): the problem
 * the row answered and the kid's answer as stored (a skip stores the answer,
 * the frozen projection), the on-screen abacus as a help tag. Null for a row
 * without its problem, which the song has always left out.
 */
export function arithmeticTryStory(
  problem: GeneratedProblem | undefined,
  row: Pick<SlotResult, 'studentAnswer'>,
  usedOnScreenAbacus: unknown
): TryStory | null {
  if (!problem) return null
  const complexity = problem.generationTrace?.totalComplexityCost
  return {
    answer: problem.answer,
    kidAnswer: row.studentAnswer,
    itemSkills: problemSkillIds(problem),
    strategySteps: strategyStepsOf(problem),
    ...(complexity !== undefined && { complexity }),
    helpTags: usedOnScreenAbacus ? ['on-screen-abacus'] : [],
  }
}

/** Each slot's purpose, in slot order (the kind's `itemPurposes`), with or without a problem. */
export function arithmeticItemPurposes(slots: readonly ProblemSlot[]): Array<string | undefined> {
  return slots.map((slot) => slot?.purpose)
}

/**
 * Each slot's facts, in slot order (the kind's `itemFacts`): its problem's
 * terms and answer, and its purpose; null for a slot without a problem whose
 * terms and answer are there.
 */
export function arithmeticItemFacts(slots: readonly ProblemSlot[]): Array<ItemFacts | null> {
  return slots.map((slot) => {
    const problem = slot?.problem
    if (!problem?.terms || problem.answer == null) return null
    return {
      operands: problem.terms,
      answer: problem.answer,
      ...(slot.purpose !== undefined && { purpose: slot.purpose }),
    }
  })
}
