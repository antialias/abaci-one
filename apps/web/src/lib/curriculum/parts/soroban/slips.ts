/**
 * Naming the slip from the typed answer alone (multiply-divide §9). A slip is
 * named only when exactly one candidate story matches the typed answer; two
 * matching name nothing (the line stays `Not quite.`). Nothing reads the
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
 * The one story that explains `typed` for `a × b`, or null (right, no story,
 * or more than one). The stories come from the worked steps: the product one
 * rod off (MU-E1); exactly one one-digit partial product placed one rod left,
 * without its 0 (MU-E2); all of one multiplicand digit's products left out
 * (MU-E3). A carry slip is never named.
 */
export function multiplySlipDetailOf(
  a: number,
  b: number,
  typed: number
): MultiplySlipDetail | null {
  const answer = a * b
  if (typed === answer) return null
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
  const matching = stories.filter((s) => s.value === typed)
  return matching.length === 1 ? matching[0].detail : null
}

export function multiplySlipOf(a: number, b: number, typed: number): MultiplySlip | null {
  return multiplySlipDetailOf(a, b, typed)?.slip ?? null
}

/**
 * The one story that explains a typed `{ quotient, remainder }`, or null.
 * The quotient one rod off is tested first (DV-E2); a remainder not smaller
 * than the divisor that still makes the dividend (DV-E1); the right quotient
 * with the remainder left on the rods (DV-E3); the trial quotient left one too
 * high (DV-E4). The four cannot both match one answer.
 */
export function divideSlipOf(
  dividend: number,
  divisor: number,
  typed: { quotient: number; remainder: number }
): DivideSlip | null {
  const q = Math.floor(dividend / divisor)
  const r = dividend % divisor
  const { quotient, remainder } = typed
  if (quotient === q && remainder === r) return null
  if ((quotient === q * 10 || quotient * 10 === q) && remainder === r) return 'quotient-rod-off'
  if (remainder >= divisor && quotient * divisor + remainder === dividend)
    return 'remainder-too-big'
  if (quotient === q && remainder === 0 && r !== 0) return 'remainder-forgotten'
  if (quotient === q + 1) return 'quotient-too-high'
  return null
}
