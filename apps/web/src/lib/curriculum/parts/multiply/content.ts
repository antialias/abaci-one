/**
 * What a Multiply part holds (multiply-divide §12.3 I5, I6): its level, the
 * rods the server built it for, and its items, each `a × b` with only `a`
 * set on the rods (D3). The lines the screen and the cards say about an item
 * and a named slip (§7.2, §9, MU-E1 … MU-E3, MU5). Pure, client-safe: the
 * screen, the server's kind and the planner read it.
 */

import type { TryPayload } from '@/db/schema/session-plans'
import type { StoredPart } from '../kind'
import type { MultiplyItem } from '../soroban/generate'
import { type MultiplySlip, type MultiplySlipDetail, multiplySlipDetailOf } from '../soroban/slips'
import { multiplySteps, rodsOf, tableLine, type Worked } from '../soroban/steps'

export type { MultiplyItem }

export const MULTIPLY_KIND = 'multiply'
export const MULTIPLY_PRESENTATION = 'multiply'

/** One problem: the multiplicand `a` (set on the rods) times the multiplier `b` (on the screen) */
export interface MultiplyFact {
  a: number
  b: number
}

export interface MultiplyContent {
  level: number
  /** The rods the part was built for (`facts.abacusRods`); the help's picture reads it */
  rods: number
  items: MultiplyItem[]
  /**
   * The top level the kid's rods and bead skills reached when the part was
   * built (amendment 11); the level Multiply publishes never passes it.
   * Absent on a part built before it was stored: uncapped.
   */
  top?: number
}

export interface MultiplyPart extends StoredPart {
  kind: 'multiply'
  presentation: 'multiply'
  content: MultiplyContent
}

/**
 * A try's payload, built by the server from the part (I6): the item with its
 * step skills, the level and rods, the slip named from a wrong answer, and
 * whether the kid opened Show me before answering
 */
export interface MultiplyPayload extends TryPayload {
  kind: 'multiply'
  presentation: 'multiply'
  level: number
  rods: number
  item: MultiplyFact & { skills: string[] }
  slip?: MultiplySlip
  help?: boolean
}

/** The rods a part is built for when the kid's are not known (the rods leaf's default) */
export const DEFAULT_RODS = 4

const EMPTY: MultiplyContent = { level: 1, rods: DEFAULT_RODS, items: [] }

/** A stored part's content; an absent or malformed one has no items */
export function multiplyContentOf(part: StoredPart): MultiplyContent {
  const content = (part as Partial<MultiplyPart>).content
  if (!content || !Array.isArray(content.items)) return EMPTY
  return typeof content.rods === 'number' ? content : { ...content, rods: DEFAULT_RODS }
}

export const multiplyAnswerOf = (fact: MultiplyFact): number => fact.a * fact.b

/** Whether a value is a product the kid could type: a whole number of 0 or more */
export const isWholeAnswer = (v: unknown): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 0

/**
 * The item worked on its own rods (the help's steps and their skills); null
 * for numbers the engine does not take (a malformed stored item)
 */
export function workedOf(fact: MultiplyFact, rods?: number): Worked | null {
  try {
    const needed = rodsOf({ op: 'multiply', multiplicand: fact.a, multiplier: fact.b })
    return multiplySteps(fact.a, fact.b, Math.max(needed, rods ?? needed))
  } catch {
    return null
  }
}

/** A stored try's item, when its payload holds one */
export function multiplyPayloadItem(payload: unknown): MultiplyFact | null {
  const item = (payload as { item?: unknown } | null | undefined)?.item as
    | Partial<MultiplyFact>
    | undefined
  return item && Number.isInteger(item.a) && Number.isInteger(item.b)
    ? { a: item.a as number, b: item.b as number }
    : null
}

/** A stored try's slip, when its payload names one */
export function multiplyPayloadSlip(payload: unknown): MultiplySlip | null {
  const slip = (payload as { slip?: unknown } | null | undefined)?.slip
  return slip === 'rod-off' || slip === 'leading-zero' || slip === 'digit-skipped' ? slip : null
}

/** The problem as a line of text: `23 × 4`, or with its answer, `23 × 4 = 92` */
export function multiplyLine(fact: MultiplyFact, answer: number | null = null): string {
  return answer === null ? `${fact.a} × ${fact.b}` : `${fact.a} × ${fact.b} = ${answer}`
}

/**
 * The line a named slip says (§9): MU-E1 one rod off; MU-E2 a one-digit
 * product put down without its 0; MU-E3 a digit of the multiplicand never
 * used. Null when the detail lacks what its line names.
 */
export function slipLineOf(detail: MultiplySlipDetail, multiplicand: number): string | null {
  switch (detail.slip) {
    case 'rod-off':
      // MU-E1
      return 'Right digits, wrong rod: the answer ends on the very last rod.'
    case 'leading-zero': {
      const { d, e, product } = detail
      if (d === undefined || e === undefined || product === undefined) return null
      // MU-E2
      return `${tableLine(d, e)} — that's 0${product}: nothing on the first rod, ${product} on the next.`
    }
    case 'digit-skipped':
      if (detail.d === undefined) return null
      // MU-E3
      return `The ${detail.d} was never used. Each digit of ${multiplicand} gets its turn.`
  }
}

/**
 * The slip line of a typed answer, for display: the slip the stored try
 * names (`stored`, the server's) when given, with the numbers its line needs
 * worked out again from the typed answer; without `stored`, the screen's own
 * reading of the answer (display only, as the optimistic check). Null when
 * no slip is named.
 */
export function slipLineOfTry(
  fact: MultiplyFact,
  typed: number,
  stored?: MultiplySlip | null
): string | null {
  if (stored === null || !isWholeAnswer(typed)) return null
  const detail = multiplySlipDetailOf(fact.a, fact.b, typed)
  if (!detail || (stored !== undefined && detail.slip !== stored)) return null
  return slipLineOf(detail, fact.a)
}

/**
 * MU5: last time's slip line, over the problem when it comes back. The slip
 * line goes mid-sentence, so its first letter is lower case.
 */
export function lastTimeLine(slipLine: string): string {
  return `Last time: ${slipLine.charAt(0).toLowerCase()}${slipLine.slice(1)}`
}

/**
 * A slip line as the feedback card draws it (concept 3): the part before
 * its colon, or its first sentence, said strongly, then the rest on a line
 * of its own
 */
export function splitSlipLine(line: string): [string, string] {
  const colon = line.indexOf(': ')
  if (colon >= 0) {
    // The rest goes on its own line, so it starts as a sentence does
    const rest = line.slice(colon + 2)
    return [line.slice(0, colon + 1), rest.charAt(0).toUpperCase() + rest.slice(1)]
  }
  const match = /^(.+?[.!?])\s+(.+)$/s.exec(line)
  return match ? [match[1], match[2]] : [line, '']
}

/** MU4 */
export const SHOW_ME = 'Show me'
