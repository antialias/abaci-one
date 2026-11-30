/**
 * @vitest-environment node
 *
 * Naming the slip from the typed answer (multiply-divide §9, T10): each row
 * of the table names itself and nothing else; an answer two stories explain
 * names nothing; a right answer names nothing.
 */
import { describe, expect, it } from 'vitest'
import { divideSlipOf, multiplySlipDetailOf, multiplySlipOf } from '../slips'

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
    // 2 × 4 typed 80: one rod off, and the 8 put without its 0
    expect(multiplySlipDetailOf(2, 4, 80)).toBe(null)
  })
})

describe('divideSlipOf', () => {
  it('names a remainder not smaller than the divisor (DV-E1)', () => {
    expect(divideSlipOf(86, 4, { quotient: 20, remainder: 6 })).toBe('remainder-too-big')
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
            const q = Math.floor(dividend / divisor)
            const r = dividend % divisor
            const hits = [
              (quotient === q * 10 || quotient * 10 === q) && remainder === r,
              remainder >= divisor && quotient * divisor + remainder === dividend,
              quotient === q && remainder === 0 && r !== 0,
              quotient === q + 1,
            ].filter(Boolean).length
            if (hits > 1) throw new Error(`${dividend} ÷ ${divisor} as ${quotient} r ${remainder}`)
          }
        }
      }
    }
  })
})
