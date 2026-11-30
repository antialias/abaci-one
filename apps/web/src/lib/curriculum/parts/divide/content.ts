/**
 * What a Divide part holds (multiply-divide §12.3 I7–I9): its level, the rods
 * the server built it for, whether the remainder box shows, and its items,
 * each a division set on the rods as its dividend alone (D3). The answer is
 * `{ quotient, remainder }` on the wire at every level (I9). Pure,
 * client-safe: the screen, the server's kind and the planner read it.
 */

import type { TryPayload } from '@/db/schema/session-plans'
import type { StoredPart } from '../kind'
import type { DivideItem } from '../soroban/generate'
import type { DivideSlip } from '../soroban/slips'
import { divideSteps, rodsOf, type Worked } from '../soroban/steps'
import { divideLevel } from './levels'

export type { DivideItem }

export const DIVIDE_KIND = 'divide'
export const DIVIDE_PRESENTATION = 'abacus'

/** One division: the dividend set on the rods, the divisor held on the screen */
export interface DivideProblem {
  dividend: number
  divisor: number
}

export interface DivideContent {
  level: number
  /** The rods the part was built for (`facts.abacusRods`; §3.1): every picture reads it */
  rods: number
  /** From level 2 the remainder box is on screen (L3) */
  showRemainder: boolean
  items: DivideItem[]
}

export interface DividePart extends StoredPart {
  kind: 'divide'
  presentation: 'abacus'
  content: DivideContent
}

/** The answer on the wire (I9): both whole numbers from 0 */
export interface DivideAnswer {
  quotient: number
  remainder: number
}

/**
 * A try's payload, built by the server from the part (I6, I8), whatever the
 * client sent: the level and rods, the item with its step skills, what the
 * kid said, the slip the server named, and whether the help was opened
 */
export interface DividePayload extends TryPayload {
  kind: 'divide'
  presentation: 'abacus'
  level: number
  rods: number
  item: { dividend: number; divisor: number; skills: string[] }
  said?: DivideAnswer
  slip?: DivideSlip
  help?: boolean
}

/** The most digits either box takes (the widest quotient is 3 digits, a remainder 2) */
export const MAX_ANSWER_DIGITS = 4
const MAX_ANSWER = 10 ** MAX_ANSWER_DIGITS - 1

const EMPTY: DivideContent = { level: 1, rods: 4, showRemainder: false, items: [] }

/** A stored part's content; an absent or malformed one has no items */
export function divideContentOf(part: StoredPart): DivideContent {
  const content = (part as Partial<DividePart>).content
  if (!content || !Array.isArray(content.items)) return EMPTY
  return content
}

/** The quotient and remainder */
export const divideAnswerOf = ({ dividend, divisor }: DivideProblem): DivideAnswer => ({
  quotient: Math.floor(dividend / divisor),
  remainder: dividend % divisor,
})

const isCount = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_ANSWER

/** Whether a value is a Divide answer (I9): two whole numbers from 0, and nothing else */
export function isDivideAnswer(v: unknown): v is DivideAnswer {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const keys = Object.keys(v)
  if (keys.length !== 2) return false
  const { quotient, remainder } = v as Record<string, unknown>
  return isCount(quotient) && isCount(remainder)
}

export const sameAnswer = (a: DivideAnswer, b: DivideAnswer) =>
  a.quotient === b.quotient && a.remainder === b.remainder

/** A stored try's item, when its payload holds one */
export function dividePayloadItem(payload: unknown): DivideProblem | null {
  const item = (payload as { item?: unknown } | null | undefined)?.item as
    | Partial<DivideProblem>
    | undefined
  return item &&
    Number.isInteger(item.dividend) &&
    Number.isInteger(item.divisor) &&
    (item.divisor as number) >= 1
    ? { dividend: item.dividend as number, divisor: item.divisor as number }
    : null
}

/** What a stored try says the kid answered (`payload.said`), when it holds one */
export function dividePayloadSaid(payload: unknown): DivideAnswer | null {
  const said = (payload as { said?: unknown } | null | undefined)?.said
  return isDivideAnswer(said) ? said : null
}

/** The slip the server named on a stored try, when it named one */
export function dividePayloadSlip(payload: unknown): DivideSlip | null {
  const slip = (payload as { slip?: unknown } | null | undefined)?.slip
  return slip === 'remainder-too-big' ||
    slip === 'quotient-rod-off' ||
    slip === 'remainder-forgotten' ||
    slip === 'quotient-too-high'
    ? slip
    : null
}

/** The answer as said: `21 r 2`; `3` where the level shows no remainder and there is none */
export function answerText(answer: DivideAnswer, showRemainder: boolean): string {
  return showRemainder || answer.remainder !== 0
    ? `${answer.quotient} r ${answer.remainder}`
    : String(answer.quotient)
}

/** The problem as a line: `86 ÷ 4`, or with an answer, `86 ÷ 4 = 21 r 2` */
export function divideLine(
  problem: DivideProblem,
  answer: DivideAnswer | null = null,
  showRemainder = true
): string {
  const line = `${problem.dividend} ÷ ${problem.divisor}`
  return answer ? `${line} = ${answerText(answer, showRemainder)}` : line
}

/**
 * The problem worked the way the help shows it (§8.1, §8.2): on its own rods
 * (amendment 15: the help's picture takes no `abacusRods`), the level's
 * estimate. Null when the engine refuses the numbers (a malformed item).
 */
export function divideWorkedOf(problem: DivideProblem, level: number): Worked | null {
  try {
    return divideSteps(
      problem.dividend,
      problem.divisor,
      rodsOf({ op: 'divide', ...problem }),
      divideLevel(level).estimate
    )
  } catch {
    return null
  }
}

/** The bead skills of the item's steps, each once, in step order (I8's `item.skills`) */
export function divideSkillsOf(worked: Worked | null): string[] {
  return worked ? [...new Set(worked.steps.flatMap((s) => s.skills))] : []
}
