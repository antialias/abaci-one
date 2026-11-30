/**
 * Divide's words (multiply-divide §16, the copy lock): the sentence, the
 * not-yet reasons, the remainder note, the help button, the cap note and
 * the slip lines (§9). Pure, client-safe: the planner, the server and the
 * screen read the same strings.
 */

import type { DivideSlip } from '../soroban/slips'
import type { DivideAnswer, DivideProblem } from './content'

/** DV1 */
export const DIVIDE_SENTENCE = 'Divide on the abacus, with remainders.'

/** DV2: Multiply has not reached level 6 */
export const notYetByMultiply = (level: number) =>
  `opens when Multiply reaches level 6. Multiply is at level ${level}.`

/** DV3: the subtraction skills are not all solid */
export const notYetBySkills = (done: number) =>
  `opens when taking away on the abacus is solid: ${done} of 3 skills.`

/** DV5, once per part at level 2 */
export const REMAINDER_NOTE = 'Some of these leave a remainder.'

/** DV6 */
export const SHOW_ME = 'Show me'

/** SH1: the ladder past this abacus's rods */
export const capNote = (fit: number, name: string, rods: number) =>
  `Levels past ${fit} need a wider abacus. ${name}'s abacus is set to ${rods} rods — if it has more, change it in Abacus Studio.`

/** SH2 = C15 */
export const HELD_TOP_DETAIL = 'At the top level for three sessions in a row.'

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const PLURALS = [
  'zeros',
  'ones',
  'twos',
  'threes',
  'fours',
  'fives',
  'sixes',
  'sevens',
  'eights',
  'nines',
]

/** "5 fours are 20", "1 four is 4", "2 24s are 48": the help's English (§8.5) */
function tableLine(count: number, of: number): string {
  const said = of < 10 ? (count === 1 ? ONES[of] : PLURALS[of]) : `${of}s`
  return `${count} ${said} ${count === 1 ? 'is' : 'are'} ${count * of}`
}

/**
 * The slip's line (§9, DV-E1 … DV-E4), for the problem and what was typed;
 * null when no slip was named
 */
export function slipLineOf(
  slip: DivideSlip | null,
  problem: DivideProblem,
  said: DivideAnswer
): string | null {
  const { dividend, divisor } = problem
  switch (slip) {
    case 'remainder-too-big':
      return `${said.remainder} is not smaller than ${divisor}: ${divisor} fits one more time.`
    case 'quotient-rod-off':
      return `Right digits, wrong rod: the answer's last digit sits ${String(divisor).length + 1} rods in from the right edge.`
    case 'remainder-forgotten':
      return "The answer is right. Something is still on the rods — that's the remainder."
    case 'quotient-too-high':
      return `${tableLine(said.quotient, divisor)} — more than ${dividend}. Try one fewer.`
    default:
      return null
  }
}

/**
 * A slip line in its two weights, as the accepted picture sets it: the
 * first clause strong, the rest under it. Split at the first `: `, `. ` or
 * ` — `; the words are the copy row's, unchanged.
 */
export function slipParts(line: string): [string, string] {
  const match = /^(.+?(?::|\.| —))\s+(.+)$/s.exec(line)
  return match ? [match[1], match[2]] : [line, '']
}

/** DV7: `Last time: {slip line}` */
export const lastTimeLine = (line: string) => `Last time: ${line}`
