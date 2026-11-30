/**
 * Multiply's part, built from the kid's facts (multiply-divide §6): the top
 * level the kid's rods and bead skills reach, and the items the shared
 * generator draws there (`multiplyItems`, which clamps the level the same
 * way and never throws). Pure but for the random draws and the ids, which
 * are injected as Friends' are. Never throws.
 */

import type { KidFacts } from '../kind'
import { clampLevel, multiplyItems } from '../soroban/generate'
import { fit as levelsFit, MULTIPLY_NEEDS, multiplySkillFit } from '../soroban/levels'
import { DEFAULT_RODS, type MultiplyContent } from './content'
import { MULTIPLY_LEVELS, MULTIPLY_STEPS, multiplyLevel } from './levels'

/** The facts a Multiply part is built from */
export type MultiplyFacts = Pick<
  KidFacts,
  'abacusRods' | 'learnedSkillIds' | 'practisingSkillIds' | 'tableFacts'
>

/** The kid's rods (the leaf's default, 4, when none is published) */
export const rodsOf = (facts: MultiplyFacts): number => facts.abacusRods ?? DEFAULT_RODS

/** The bead skills a problem's product steps may use (§6.1): solid, practising, the gate's three */
export function allowedSkillsOf(facts: MultiplyFacts): Set<string> {
  return new Set([
    ...(facts.learnedSkillIds ?? []),
    ...(facts.practisingSkillIds ?? []),
    ...MULTIPLY_NEEDS,
  ])
}

/** The levels the kid's rods fit (§3.2) */
export const rodsTopOf = (facts: MultiplyFacts): number => levelsFit(MULTIPLY_LEVELS, rodsOf(facts))

/** The levels the kid's bead skills reach (amendment 11): 4 without a ten-complement */
export const skillsTopOf = (facts: MultiplyFacts): number =>
  multiplySkillFit(allowedSkillsOf(facts))

/** The fewest rods any level fits on: level 1's */
export const MULTIPLY_MIN_RODS = MULTIPLY_LEVELS[0].rodsFor

/** Whether the kid's abacus is too narrow for level 1 (no part can be built) */
export const tooFewRods = (facts: MultiplyFacts): boolean => rodsTopOf(facts) < 1

/**
 * The top of the kid's ladder: `min(fit(rods), multiplySkillFit(allowed))`
 * (amendment 11), at least 1 (an abacus too narrow for level 1 is `tooFewRods`,
 * which the standing says and the plan builds no part for)
 */
export const multiplyTopOf = (facts: MultiplyFacts): number =>
  Math.max(1, Math.min(rodsTopOf(facts), skillsTopOf(facts)))

/** Items for `minutes` at a level's pace (at least 2), or the count asked for */
export function multiplyItemCount(level: number, minutes: number, override?: number): number {
  return override ?? Math.max(2, Math.floor((minutes * 60) / multiplyLevel(level).secondsPerItem))
}

/** A part's content at `level` (clamped into what the kid's rods and skills reach) */
export function drawMultiplyContent(
  build: { level: number; count: number; facts: MultiplyFacts },
  random?: () => number,
  newId?: () => string
): MultiplyContent {
  const { facts } = build
  const rods = rodsOf(facts)
  const allowed = allowedSkillsOf(facts)
  const top = Math.min(levelsFit(MULTIPLY_LEVELS, rods), multiplySkillFit(allowed))
  const level = clampLevel(build.level, Math.min(top, MULTIPLY_STEPS)) ?? 1
  const items = multiplyItems(
    {
      level,
      rods,
      learned: new Set(facts.learnedSkillIds ?? []),
      practising: new Set(facts.practisingSkillIds ?? []),
      tableFacts: facts.tableFacts
        ? { known: new Set(facts.tableFacts.known), shaky: new Set(facts.tableFacts.shaky) }
        : null,
      count: build.count,
    },
    random,
    newId
  )
  return { level, rods, items, top: Math.max(1, Math.min(top, MULTIPLY_STEPS)) }
}
