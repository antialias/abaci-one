/**
 * Divide's part content (multiply-divide §6): the shared generator's
 * problems for the kid's level, rods, skills and table facts, the level
 * clamped into what the rods fit (§3.4). Pure but for the random draws and
 * the ids, which are injected as Friends' are. Never throws; an abacus too
 * narrow for level 1 gets a part with no items.
 */

import type { KidFacts } from '../kind'
import { clampLevel, divideItems } from '../soroban/generate'
import { DIVIDE_LEVELS, fit as levelsFit } from '../soroban/levels'
import type { DivideContent } from './content'
import { divideLevel } from './levels'

/** The rods the kid's abacus has (`facts.abacusRods`; absent = 4, the leaf's own default) */
export const rodsOfFacts = (facts: Pick<KidFacts, 'abacusRods'>) => facts.abacusRods ?? 4

/** The levels an abacus of `rods` rods fits: a prefix of the ladder (D7) */
export const divideFit = (rods: number) => levelsFit(DIVIDE_LEVELS, rods)

/** `count` problems at `level` (clamped into what the rods fit) for the kid's facts */
export function divideContent(
  build: {
    level: number
    rods: number
    count: number
    facts: Pick<KidFacts, 'learnedSkillIds' | 'practisingSkillIds' | 'tableFacts'>
  },
  random: () => number = Math.random,
  newId: () => string = () => crypto.randomUUID()
): DivideContent {
  const level = clampLevel(build.level, divideFit(build.rods)) ?? 1
  const table = build.facts.tableFacts
  const items = divideItems(
    {
      level,
      rods: build.rods,
      learned: new Set(build.facts.learnedSkillIds ?? []),
      practising: new Set(build.facts.practisingSkillIds ?? []),
      tableFacts: table ? { known: new Set(table.known), shaky: new Set(table.shaky) } : null,
      count: build.count,
    },
    random,
    newId
  )
  return { level, rods: build.rods, showRemainder: divideLevel(level).showRemainder, items }
}
