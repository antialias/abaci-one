/**
 * Naming the slip from the typed answer alone (multiply-divide §9). A slip is
 * named only when exactly one candidate story matches the typed answer; two
 * matching name nothing (the line stays `Not quite.`), but for the one tie
 * `multiplySlipDetailOf` breaks (rod-off with leading-zero). Nothing reads the
 * board. Pure; the server computes it, never the client.
 */

import { multiplySteps, rodsOf } from './steps'

export type MultiplySlip = 'rod-off' | 'leading-zero' | 'digit-skipped'
export type DivideSlip =
  | 'remainder-too-big'
  | 'quotient-rod-off'
  | 'remainder-forgotten'
  | 'quotient-too-high'

/** A multiplication slip with what its line names (MU-E2: the table line; MU-E3: the digit) */
export interface MultiplySlipDetail {
  slip: MultiplySlip
  /** The multiplicand digit (MU-E2, MU-E3) */
  d?: number
  /** The multiplier digit (MU-E2) */
  e?: number
  /** The one-digit product placed without its 0 (MU-E2) */
  product?: number
}

/**
 * Every story that explains `typed` for `a × b` (none for the right answer).
 * The stories come from the worked steps: the product one rod off (MU-E1);
 * exactly one one-digit partial product placed one rod left, without its 0
 * (MU-E2); all of one multiplicand digit's products left out (MU-E3). A
 * carry slip is never a story.
 */
export function multiplyStoriesOf(a: number, b: number, typed: number): MultiplySlipDetail[] {
  const answer = a * b
  if (typed === answer) return []
  const stories: Array<{ value: number; detail: MultiplySlipDetail }> = [
    { value: answer * 10, detail: { slip: 'rod-off' } },
  ]
  if (answer % 10 === 0) stories.push({ value: answer / 10, detail: { slip: 'rod-off' } })
  // On its own rods the board's unit rod is the answer's, so a step's delta is its share of the answer
  const worked = multiplySteps(a, b, rodsOf({ op: 'multiply', multiplicand: a, multiplier: b }))
  let digitTotal = 0
  for (const step of worked.steps) {
    if (step.kind === 'add' && step.table) {
      digitTotal += step.delta
      const { a: d, b: e, product } = step.table
      if (product < 10) {
        stories.push({
          value: answer + 9 * step.delta,
          detail: { slip: 'leading-zero', d, e, product },
        })
      }
    } else if (step.kind === 'clear') {
      const d = -step.delta / 10 ** (worked.rods - 1 - step.rods[0])
      stories.push({ value: answer - digitTotal, detail: { slip: 'digit-skipped', d } })
      digitTotal = 0
    }
  }
  return stories.filter((s) => s.value === typed).map((s) => s.detail)
}

/**
 * The one story that explains `typed`, or null (right, no story, or more
 * than one). One tie is broken: an answer both one rod off and a one-digit
 * product put down without its 0 (2 × 3 typed 60) names `leading-zero`, the
 * likelier story at those levels (06 put down as 6).
 */
export function multiplySlipDetailOf(
  a: number,
  b: number,
  typed: number
): MultiplySlipDetail | null {
  const matching = multiplyStoriesOf(a, b, typed)
  const zero = matching.filter((d) => d.slip === 'leading-zero')
  const rest = matching.filter((d) => d.slip !== 'leading-zero' && d.slip !== 'rod-off')
  if (zero.length === 1 && rest.length === 0) return zero[0]
  return matching.length === 1 ? matching[0] : null
}

export function multiplySlipOf(a: number, b: number, typed: number): MultiplySlip | null {
  return multiplySlipDetailOf(a, b, typed)?.slip ?? null
}

/**
 * Every story that explains a typed `{ quotient, remainder }`, in the order
 * they are tested: the quotient one rod off (DV-E2); a remainder at least
 * the divisor and less than twice it that still makes the dividend (DV-E1); the right quotient
 * with the remainder left on the rods (DV-E3); the trial quotient left one
 * too high (DV-E4). None for the right answer.
 */
export function divideStoriesOf(
  dividend: number,
  divisor: number,
  typed: { quotient: number; remainder: number }
): DivideSlip[] {
  const q = Math.floor(dividend / divisor)
  const r = dividend % divisor
  const { quotient, remainder } = typed
  if (quotient === q && remainder === r) return []
  const stories: DivideSlip[] = []
  if ((quotient === q * 10 || quotient * 10 === q) && remainder === r) {
    stories.push('quotient-rod-off')
  }
  // Only one divisor too many in the remainder: the line says it fits one more time
  if (
    remainder >= divisor &&
    remainder < 2 * divisor &&
    quotient * divisor + remainder === dividend
  ) {
    stories.push('remainder-too-big')
  }
  if (quotient === q && remainder === 0 && r !== 0) stories.push('remainder-forgotten')
  if (quotient === q + 1) stories.push('quotient-too-high')
  return stories
}

/** The story that explains a typed answer, or null; the four never both match one answer */
export function divideSlipOf(
  dividend: number,
  divisor: number,
  typed: { quotient: number; remainder: number }
): DivideSlip | null {
  return divideStoriesOf(dividend, divisor, typed)[0] ?? null
}
