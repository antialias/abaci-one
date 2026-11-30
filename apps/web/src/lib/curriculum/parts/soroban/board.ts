/**
 * The soroban's working rods as one number (multiply-divide §8.1, D4): every
 * step of the school methods is `board ← board ± d × 10^x`, so the board is
 * a number and a picture of it is its digits, one per rod. Pure.
 *
 * Rods are counted 0-based from the left of an R-rod picture; the rightmost
 * rod (R − 1) is 10^0.
 */

/** One digit per rod, left to right; `length` is the rods R */
export type Board = readonly number[]

/** The board as one number (the rightmost rod is 10^0) */
export function boardValue(board: Board): number {
  let value = 0
  for (const digit of board) value = value * 10 + digit
  return value
}

/** The number's digits on `rods` rods, right-aligned (leading rods 0) */
export function boardOf(value: number, rods: number): Board {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`A board holds a whole number of 0 or more, not ${value}`)
  }
  const digits = new Array<number>(rods).fill(0)
  let rest = value
  for (let rod = rods - 1; rod >= 0 && rest > 0; rod--) {
    digits[rod] = rest % 10
    rest = Math.floor(rest / 10)
  }
  if (rest > 0) throw new RangeError(`${value} does not fit on ${rods} rods`)
  return digits
}

/** What one bead's worth on `rod` is, on an R-rod board */
export const placeValue = (rod: number, rods: number): number => 10 ** (rods - 1 - rod)

/** The decimal digits of a whole number, the leading digit first */
export const digitsOf = (n: number): number[] => String(n).split('').map(Number)
