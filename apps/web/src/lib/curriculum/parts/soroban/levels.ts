/**
 * Multiply's and Divide's ladders (multiply-divide §5 L2, L3), with the rods
 * each level's hardest problem needs (§3.2) and how many leading levels an
 * abacus fits. Both kind folders read them from here (D13). Pure data.
 *
 * The ladders are rod-monotone (D7): `rodsFor` never falls going up, so the
 * levels an abacus fits are a prefix of the ladder.
 */

import type { AbacusRods, KidFacts } from '../kind'

export interface SorobanLevel {
  /** 1-based */
  level: number
  /** The level panel's label (MU3, DV4) */
  label: string
  /** The time a problem of the level is planned to take */
  secondsPerItem: number
  /** The most rods any problem of the level's shape needs (`rodsOf`) */
  rodsFor: number
}

export type MultiplyLevel = SorobanLevel

export interface DivideLevel extends SorobanLevel {
  /** From level 2 the remainder box is on screen at every level */
  showRemainder: boolean
  /**
   * How the engine sets each quotient digit: `'first-digit'` where the level
   * is about the kid's estimate from the first digits (two-digit divisors),
   * `'exact'` where the estimate and the answer agree (one-digit divisors)
   */
  estimate: 'exact' | 'first-digit'
}

export const MULTIPLY_LEVELS: readonly MultiplyLevel[] = [
  { level: 1, label: 'One digit times one digit', secondsPerItem: 20, rodsFor: 3 },
  { level: 2, label: 'One digit times one digit, bigger', secondsPerItem: 20, rodsFor: 3 },
  { level: 3, label: 'Tens times one digit', secondsPerItem: 25, rodsFor: 4 },
  { level: 4, label: 'Two digits times one, no carries', secondsPerItem: 30, rodsFor: 4 },
  { level: 5, label: 'Two digits times one, with carries', secondsPerItem: 35, rodsFor: 4 },
  { level: 6, label: 'One digit times two', secondsPerItem: 40, rodsFor: 4 },
  { level: 7, label: 'Three digits times one', secondsPerItem: 50, rodsFor: 5 },
  { level: 8, label: 'Two digits times two', secondsPerItem: 60, rodsFor: 5 },
]

export const DIVIDE_LEVELS: readonly DivideLevel[] = [
  {
    level: 1,
    label: 'One-digit answers',
    secondsPerItem: 25,
    rodsFor: 3,
    showRemainder: false,
    estimate: 'exact',
  },
  {
    level: 2,
    label: 'One-digit answers with a remainder',
    secondsPerItem: 30,
    rodsFor: 3,
    showRemainder: true,
    estimate: 'exact',
  },
  {
    level: 3,
    label: 'Tens divided by one digit',
    secondsPerItem: 30,
    rodsFor: 4,
    showRemainder: true,
    estimate: 'exact',
  },
  {
    level: 4,
    label: 'Two digits by one, easy',
    secondsPerItem: 35,
    rodsFor: 4,
    showRemainder: true,
    estimate: 'exact',
  },
  {
    level: 5,
    label: 'Two digits by one, harder',
    secondsPerItem: 45,
    rodsFor: 4,
    showRemainder: true,
    estimate: 'exact',
  },
  {
    level: 6,
    label: 'Two-digit divisors',
    secondsPerItem: 45,
    rodsFor: 4,
    showRemainder: true,
    estimate: 'first-digit',
  },
  {
    level: 7,
    label: 'Two-digit divisors, fixing a guess',
    secondsPerItem: 60,
    rodsFor: 4,
    showRemainder: true,
    estimate: 'first-digit',
  },
  {
    level: 8,
    label: 'Three digits by one, two-digit answers',
    secondsPerItem: 50,
    rodsFor: 4,
    showRemainder: true,
    estimate: 'exact',
  },
  {
    level: 9,
    label: 'Three digits by one',
    secondsPerItem: 55,
    rodsFor: 5,
    showRemainder: true,
    estimate: 'exact',
  },
  {
    level: 10,
    label: 'Three digits by two',
    secondsPerItem: 70,
    rodsFor: 5,
    showRemainder: true,
    estimate: 'first-digit',
  },
]

/**
 * The number of leading levels whose problems fit `rods` rods (§3.2); a
 * prefix of the ladder by D7. 0 when even the first level does not fit.
 */
export function fit(levels: readonly SorobanLevel[], rods: number): number {
  let n = 0
  while (n < levels.length && levels[n].rodsFor <= rods) n++
  return n
}

/**
 * The bead skills each kind opens on (§4.2, §4.3): setting digits on empty
 * rods (Multiply), taking them off (Divide). The generator always allows
 * them, so a kid with no published skills still gets a part (§6.1).
 */
export const MULTIPLY_NEEDS = [
  'basic.directAddition',
  'basic.heavenBead',
  'basic.simpleCombinations',
] as const

export const DIVIDE_NEEDS = [
  'basic.directSubtraction',
  'basic.heavenBeadSubtraction',
  'basic.simpleCombinationsSub',
] as const

/**
 * The Multiply levels a kid's allowed bead skills reach: 4 when the set holds
 * no ten-complement addition skill (`tenComplements.*`; the `Sub` ones do not
 * count), so level 5's carries are out of reach; else the whole ladder. The
 * Multiply kind caps its ladder at `min(fit(rods), multiplySkillFit(allowed))`
 * and says so in the panel's note; `multiplyItems` clamps to it too.
 */
export function multiplySkillFit(allowed: Iterable<string>): number {
  for (const skill of allowed)
    if (skill.startsWith('tenComplements.')) return MULTIPLY_LEVELS.length
  return 4
}

/**
 * The rods a soroban kind worked its ladder out on, for the start screen
 * (`LevelInfo.rods`, a too-few-rods standing's `rods`): the count the kind
 * used and whether the kid's rods are saved for the kid (`KidFacts.abacusRodsSaved`)
 */
export const abacusRodsOfFacts = (
  facts: Pick<KidFacts, 'abacusRodsSaved'>,
  count: number
): AbacusRods => ({ count, saved: facts.abacusRodsSaved ?? false })
