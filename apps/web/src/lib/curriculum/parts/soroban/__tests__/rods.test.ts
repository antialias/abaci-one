/**
 * @vitest-environment node
 *
 * The ladders and the rods (multiply-divide §3, §5, T5): each level's
 * `rodsFor` is the most `rodsOf` gives over the level's shape (every problem
 * of every level), `fit` is a prefix at 3 … 21 rods, and the two ends: 3 rods
 * fit Multiply 2 and Divide 2, 4 rods Multiply 6 and Divide 8, 5 the whole.
 */
import { describe, expect, it } from 'vitest'
import { divideShape, multiplyShape } from '../generate'
import { DIVIDE_LEVELS, fit as levelsFit, MULTIPLY_LEVELS } from '../levels'
import { rodsOf } from '../steps'

describe('rodsFor', () => {
  it.each(
    MULTIPLY_LEVELS.map((l) => [l.level, l.rodsFor])
  )('Multiply %i needs %i rods at most', (level, rodsFor) => {
    let most = 0
    for (const [multiplicand, multiplier] of multiplyShape(level)) {
      most = Math.max(most, rodsOf({ op: 'multiply', multiplicand, multiplier }))
    }
    expect(most).toBe(rodsFor)
  })

  it.each(
    DIVIDE_LEVELS.map((l) => [l.level, l.rodsFor])
  )('Divide %i needs %i rods at most', (level, rodsFor) => {
    let most = 0
    for (const [dividend, divisor] of divideShape(level)) {
      most = Math.max(most, rodsOf({ op: 'divide', dividend, divisor }))
    }
    expect(most).toBe(rodsFor)
  })

  it('every shape has problems, and the examples of L2 and L3 are in their levels', () => {
    const has = (shape: readonly (readonly [number, number])[], a: number, b: number) =>
      shape.some(([x, y]) => x === a && y === b)
    for (const l of MULTIPLY_LEVELS) expect(multiplyShape(l.level).length).toBeGreaterThan(0)
    for (const l of DIVIDE_LEVELS) expect(divideShape(l.level).length).toBeGreaterThan(0)
    const multiply: Array<[number, number, number]> = [
      [1, 2, 3],
      [1, 3, 1],
      [2, 2, 7],
      [2, 6, 4],
      [3, 20, 3],
      [3, 70, 8],
      [4, 21, 3],
      [4, 34, 2],
      // The draft's 16 × 4 does not carry on the board (6 fours on an empty rod): level 4's
      [4, 16, 4],
      [5, 75, 4],
      [6, 5, 30],
      [6, 3, 46],
      [7, 300, 5],
      [7, 537, 3],
      [8, 16, 30],
      [8, 72, 68],
    ]
    for (const [level, a, b] of multiply) expect(has(multiplyShape(level), a, b)).toBe(true)
    const divide: Array<[number, number, number]> = [
      [1, 6, 2],
      [1, 28, 7],
      [2, 7, 2],
      [2, 14, 3],
      [3, 80, 4],
      [4, 68, 2],
      [4, 93, 3],
      [5, 52, 4],
      [5, 86, 4],
      [5, 76, 3],
      [5, 62, 3],
      [6, 60, 20],
      [6, 72, 24],
      [7, 81, 27],
      [7, 62, 21],
      [8, 240, 6],
      [8, 315, 7],
      [8, 156, 4],
      [8, 317, 5],
      [9, 600, 3],
      [9, 486, 2],
      [9, 736, 4],
      [10, 552, 24],
      [10, 546, 21],
    ]
    for (const [level, n, d] of divide) expect(has(divideShape(level), n, d)).toBe(true)
  })
})

describe('fit', () => {
  it('is a prefix of both ladders at 3 … 21 rods', () => {
    for (const levels of [MULTIPLY_LEVELS, DIVIDE_LEVELS]) {
      for (let rods = 3; rods <= 21; rods++) {
        const n = levelsFit(levels, rods)
        levels.forEach((l, i) => expect(l.rodsFor <= rods).toBe(i < n))
      }
    }
  })

  it('3 rods fit Multiply 2 and Divide 2; 4 rods Multiply 6 and Divide 8; 5 the whole', () => {
    expect(levelsFit(MULTIPLY_LEVELS, 3)).toBe(2)
    expect(levelsFit(DIVIDE_LEVELS, 3)).toBe(2)
    expect(levelsFit(MULTIPLY_LEVELS, 4)).toBe(6)
    expect(levelsFit(DIVIDE_LEVELS, 4)).toBe(8)
    expect(levelsFit(MULTIPLY_LEVELS, 5)).toBe(8)
    expect(levelsFit(DIVIDE_LEVELS, 5)).toBe(10)
    expect(levelsFit(MULTIPLY_LEVELS, 17)).toBe(8)
    expect(levelsFit(MULTIPLY_LEVELS, 2)).toBe(0)
  })

  it('the ladders are numbered 1 … n and rod-monotone (D7)', () => {
    for (const levels of [MULTIPLY_LEVELS, DIVIDE_LEVELS]) {
      levels.forEach((l, i) => {
        expect(l.level).toBe(i + 1)
        if (i > 0) expect(l.rodsFor).toBeGreaterThanOrEqual(levels[i - 1].rodsFor)
      })
    }
    expect(MULTIPLY_LEVELS.map((l) => l.secondsPerItem)).toEqual([20, 20, 25, 30, 35, 40, 50, 60])
    expect(DIVIDE_LEVELS.map((l) => l.secondsPerItem)).toEqual([
      25, 30, 30, 35, 45, 45, 60, 50, 55, 70,
    ])
    expect(DIVIDE_LEVELS.map((l) => l.showRemainder)).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ])
  })
})
