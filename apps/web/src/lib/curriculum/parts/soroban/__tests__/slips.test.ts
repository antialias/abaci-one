/**
 * @vitest-environment node
 *
 * Naming the slip from the typed answer (multiply-divide §9, T10): each row
 * of the table names itself and nothing else; an answer two stories explain
 * names nothing, but rod-off tied with leading-zero names leading-zero; a
 * right answer names nothing.
 */
import { describe, expect, it } from 'vitest'
import {
  divideSlipOf,
  divideStoriesOf,
  multiplySlipDetailOf,
  multiplySlipOf,
  multiplyStoriesOf,
} from '../slips'

describe('multiplySlipOf', () => {
  it('names the product one rod off (MU-E1)', () => {
    expect(multiplySlipOf(23, 4, 920)).toBe('rod-off')
    expect(multiplySlipOf(23, 47, 108)).toBe(null) // 1081 / 10 is not whole
    expect(multiplySlipOf(75, 4, 30)).toBe('rod-off')
    expect(multiplySlipOf(75, 4, 3000)).toBe('rod-off')
  })

  it('names a one-digit product placed without its 0 (MU-E2), with its line', () => {
    // 2 fours are 08: the 8 put on the 0's rod makes 800 for 80, so 812
    expect(multiplySlipDetailOf(23, 4, 812)).toEqual({
      slip: 'leading-zero',
      d: 2,
      e: 4,
      product: 8,
    })
  })

  it('names a multiplicand digit never used (MU-E3)', () => {
    // 23 × 4 without the 2's products: 12
    expect(multiplySlipDetailOf(23, 4, 12)).toEqual({ slip: 'digit-skipped', d: 2 })
    // 23 × 4 without the 3's products: 80
    expect(multiplySlipDetailOf(23, 4, 80)).toEqual({ slip: 'digit-skipped', d: 3 })
    expect(multiplySlipOf(23, 47, 1081 - 141)).toBe('digit-skipped')
  })

  it('names nothing for a right answer, a carry slip, or an answer two stories explain', () => {
    expect(multiplySlipOf(23, 4, 92)).toBe(null)
    // 75 × 4 with the carry lost: 200
    expect(multiplySlipOf(75, 4, 200)).toBe(null)
    // 23 × 4 typed 812 and 12 are one story each; a typed 7 is none
    expect(multiplySlipOf(23, 4, 7)).toBe(null)
  })

  it('names leading-zero when it ties with rod-off (2 × 3 typed 60, 20 × 3 typed 600)', () => {
    expect(
      multiplyStoriesOf(2, 3, 60)
        .map((d) => d.slip)
        .sort()
    ).toEqual(['leading-zero', 'rod-off'])
    expect(multiplySlipDetailOf(2, 3, 60)).toEqual({
      slip: 'leading-zero',
      d: 2,
      e: 3,
      product: 6,
    })
    expect(multiplySlipOf(2, 4, 80)).toBe('leading-zero')
    expect(
      multiplyStoriesOf(20, 3, 600)
        .map((d) => d.slip)
        .sort()
    ).toEqual(['leading-zero', 'rod-off'])
    expect(multiplySlipOf(20, 3, 600)).toBe('leading-zero')
  })

  it('names a slip exactly when one story is left after the tie rule', () => {
    for (let a = 1; a <= 99; a++) {
      for (let b = 2; b <= 9; b++) {
        for (const typed of [a * b * 10, a * b + 9 * b, Math.floor((a * b) / 10), a * b + 1]) {
          const stories = multiplyStoriesOf(a, b, typed)
          const tie =
            stories.length === 2 &&
            stories.some((d) => d.slip === 'rod-off') &&
            stories.some((d) => d.slip === 'leading-zero')
          const named = multiplySlipDetailOf(a, b, typed)
          if (tie) expect(named?.slip).toBe('leading-zero')
          else expect(named).toEqual(stories.length === 1 ? stories[0] : null)
        }
      }
    }
  })
})

describe('divideSlipOf', () => {
  it('names a remainder not smaller than the divisor (DV-E1)', () => {
    expect(divideSlipOf(86, 4, { quotient: 20, remainder: 6 })).toBe('remainder-too-big')
  })

  it('names it only when the divisor fits exactly one more time (amended 2026-11-30)', () => {
    // 73 ÷ 6 as 11 r 7: 6 fits once more
    expect(divideSlipOf(73, 6, { quotient: 11, remainder: 7 })).toBe('remainder-too-big')
    // 73 ÷ 6 as 10 r 13: twice more; "fits one more time" would be false, so no slip
    expect(divideSlipOf(73, 6, { quotient: 10, remainder: 13 })).toBeNull()
    // remainder exactly twice the divisor: no slip
    expect(divideSlipOf(84, 4, { quotient: 19, remainder: 8 })).toBeNull()
  })

  it('names the quotient one rod off, tested first (DV-E2)', () => {
    expect(divideSlipOf(62, 3, { quotient: 2, remainder: 2 })).toBe('quotient-rod-off')
    expect(divideSlipOf(84, 4, { quotient: 210, remainder: 0 })).toBe('quotient-rod-off')
  })

  it('names the remainder forgotten (DV-E3)', () => {
    expect(divideSlipOf(86, 4, { quotient: 21, remainder: 0 })).toBe('remainder-forgotten')
  })

  it('names the trial quotient left one too high (DV-E4)', () => {
    expect(divideSlipOf(81, 27, { quotient: 4, remainder: 0 })).toBe('quotient-too-high')
  })

  it('names nothing for a right answer or no story', () => {
    expect(divideSlipOf(86, 4, { quotient: 21, remainder: 2 })).toBe(null)
    expect(divideSlipOf(86, 4, { quotient: 17, remainder: 3 })).toBe(null)
    // No remainder to forget
    expect(divideSlipOf(84, 4, { quotient: 21, remainder: 0 })).toBe(null)
  })

  it('no answer matches two stories (each row is its own)', () => {
    for (let dividend = 2; dividend <= 60; dividend++) {
      for (let divisor = 2; divisor <= Math.min(dividend, 12); divisor++) {
        for (let quotient = 0; quotient <= 70; quotient++) {
          for (let remainder = 0; remainder <= 15; remainder++) {
            const typed = { quotient, remainder }
            const stories = divideStoriesOf(dividend, divisor, typed)
            if (stories.length > 1) {
              throw new Error(`${dividend} ÷ ${divisor} as ${quotient} r ${remainder}: ${stories}`)
            }
            expect(divideSlipOf(dividend, divisor, typed)).toBe(stories[0] ?? null)
          }
        }
      }
    }
  })
})
