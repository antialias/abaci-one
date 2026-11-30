/**
 * @vitest-environment node
 *
 * The soroban engine (multiply-divide §8, T1–T4): every worked example of
 * §8.3 board by board, the zero digits of T2, the first-digit estimate and its
 * revision over every 2-digit by 2-digit division (T3), and the bead skills
 * every step names (T4).
 */
import { describe, expect, it } from 'vitest'
import { yieldToRunner } from '@/test/golden-plan-sample'
import { createEmptySkillSet } from '@/types/tutorial'
import { boardValue } from '../board'
import { boardsOf, divideSteps, multiplySteps, RodsError, rodsOf, type Worked } from '../steps'

/** The boards after every step but `read`, which leaves the board as it is */
const boards = (worked: Worked) => boardsOf(worked).slice(0, -1)

/** §8.3, every row: the boards after each step, digits left to right */
const MULTIPLY_EXAMPLES: Array<[number, number, number, string[], number]> = [
  [23, 4, 4, ['2 3 0 0', '2 3 1 2', '2 0 1 2', '2 0 9 2', '0 0 9 2'], 92],
  [47, 6, 4, ['4 7 0 0', '4 7 4 2', '4 0 4 2', '4 2 8 2', '0 2 8 2'], 282],
  [75, 4, 4, ['7 5 0 0', '7 5 2 0', '7 0 2 0', '7 3 0 0', '0 3 0 0'], 300],
  [306, 7, 5, ['3 0 6 0 0', '3 0 6 4 2', '3 0 0 4 2', '3 2 1 4 2', '0 2 1 4 2'], 2142],
  [
    23,
    47,
    5,
    ['2 3 0 0 0', '2 3 1 2 0', '2 3 1 4 1', '2 0 1 4 1', '2 0 9 4 1', '2 1 0 8 1', '0 1 0 8 1'],
    1081,
  ],
]

const DIVIDE_EXAMPLES: Array<
  [number, number, number, 'exact' | 'first-digit', string[], number, number]
> = [
  [84, 4, 4, 'exact', ['0 0 8 4', '2 0 8 4', '2 0 0 4', '2 1 0 4', '2 1 0 0'], 21, 0],
  [96, 3, 4, 'exact', ['0 0 9 6', '3 0 9 6', '3 0 0 6', '3 2 0 6', '3 2 0 0'], 32, 0],
  [315, 7, 5, 'exact', ['0 0 3 1 5', '0 4 3 1 5', '0 4 0 3 5', '0 4 5 3 5', '0 4 5 0 0'], 45, 0],
  [315, 7, 4, 'exact', ['0 3 1 5', '4 3 1 5', '4 0 3 5', '4 5 3 5', '4 5 0 0'], 45, 0],
  [
    552,
    24,
    5,
    'exact',
    ['0 0 5 5 2', '2 0 5 5 2', '2 0 1 5 2', '2 0 0 7 2', '2 3 0 7 2', '2 3 0 1 2', '2 3 0 0 0'],
    23,
    0,
  ],
  // §8.2: put 4, take 8, leaving 1; 28 can't come off; 4 → 3, give back 2; take 21
  [
    81,
    27,
    4,
    'first-digit',
    ['0 0 8 1', '4 0 8 1', '4 0 0 1', '3 0 0 1', '3 0 2 1', '3 0 0 0'],
    3,
    0,
  ],
  [62, 3, 4, 'exact', ['0 0 6 2', '2 0 6 2', '2 0 0 2'], 20, 2],
  [7, 2, 3, 'exact', ['0 0 7', '3 0 7', '3 0 1'], 3, 1],
  [60, 20, 4, 'exact', ['0 0 6 0', '3 0 6 0', '3 0 0 0'], 3, 0],
]

/** The engine's own checks on any worked problem */
function expectSound(worked: Worked) {
  let board = 0
  for (const step of worked.steps) {
    expect(step.before).toBe(board)
    expect(step.after).toBe(step.before + step.delta)
    expect(boardValue(step.boardAfter)).toBe(step.after)
    expect(step.boardAfter).toHaveLength(worked.rods)
    if (step.kind === 'read') expect(step.skills).toEqual([])
    else expect(step.skills.length).toBeGreaterThan(0)
    board = step.after
  }
  expect(worked.steps.at(-1)?.kind).toBe('read')
}

const SKILL_IDS = new Set(
  Object.entries(createEmptySkillSet()).flatMap(([category, skills]) =>
    Object.keys(skills).map((skill) => `${category}.${skill}`)
  )
)

describe('multiplySteps (T1)', () => {
  it.each(
    MULTIPLY_EXAMPLES
  )('%i × %i on %i rods, board by board', (a, b, rods, expected, answer) => {
    const worked = multiplySteps(a, b, rods)
    expect(boards(worked)).toEqual(expected)
    expect(worked.answer).toBe(answer)
    expect(worked.unitRod).toBe(rods - 1)
    expectSound(worked)
    // The answer reads on rods ending at the rightmost
    const read = worked.steps.at(-1)!
    expect(read.rods.at(-1)).toBe(rods - 1)
    expect(read.rods).toHaveLength(String(answer).length)
  })

  it('works 23 × 4 in the six steps of the help, saying the table line', () => {
    const worked = multiplySteps(23, 4, 4)
    expect(worked.steps.map((s) => s.kind)).toEqual(['set', 'add', 'clear', 'add', 'clear', 'read'])
    expect(worked.steps.map((s) => s.say)).toEqual([
      'Put 23 on the abacus so its last digit sits 2 rods in from the right edge. Leave the 2 rods to its right empty: the answer will land there.',
      '3 fours are 12. Put 12 on these two rods: the 1 here, the 2 next to it.',
      'The 3 is finished. Take it off.',
      "2 fours are 8 — that's 08. Nothing on this rod, 8 on the next.",
      'The 2 is finished. Take it off.',
      'Read the answer from the right edge: 92.',
    ])
    expect(worked.steps[1]).toMatchObject({
      rods: [2, 3],
      delta: 12,
      table: { a: 3, b: 4, product: 12 },
    })
    expect(worked.steps[3]).toMatchObject({
      rods: [1, 2],
      delta: 80,
      table: { a: 2, b: 4, product: 8 },
    })
  })

  it('says a carry when the product fills a rod (75 × 4)', () => {
    const add = multiplySteps(75, 4, 4).steps[3]
    expect(add.skills.some((s) => s.startsWith('tenComplements.'))).toBe(true)
    expect(add.say).toBe(
      '7 fours are 28. Put 28 on these two rods: the 2 here, the 8 next to it. This rod fills up: carry one to the left.'
    )
  })

  it('places the problem at the right edge of a wider abacus, the answer on the last rod', () => {
    const worked = multiplySteps(23, 4, 9)
    expect(boards(worked)[0]).toBe('0 0 0 0 0 2 3 0 0')
    expect(boards(worked).at(-1)).toBe('0 0 0 0 0 0 0 9 2')
    expect(worked.unitRod).toBe(8)
    expectSound(worked)
  })
})

describe('the zero digits (T2)', () => {
  it('a zero multiplier digit shifts a rod and adds nothing (78 × 503, Kojima, 6 rods)', () => {
    const worked = multiplySteps(78, 503, 6)
    expect(boards(worked)).toEqual([
      '7 8 0 0 0 0',
      '7 8 4 0 0 0', // 8 fives are 40, tens on rod 2
      '7 8 4 0 2 4', // the 0 skipped: 8 threes are 24 two rods further right
      '7 0 4 0 2 4',
      '7 3 9 0 2 4', // 7 fives are 35, tens on rod 1
      '7 3 9 2 3 4', // 7 threes are 21 two rods further right
      '0 3 9 2 3 4',
    ])
    expect(worked.answer).toBe(39234)
    expect(worked.steps.filter((s) => s.kind === 'add')).toHaveLength(4)
    expect(worked.steps[2].say).toMatch(/^503 has a 0 here: skip one rod and keep going\. 8 threes/)
    expectSound(worked)
  })

  it('a zero multiplicand digit adds and clears nothing (306 × 7)', () => {
    const worked = multiplySteps(306, 7, 5)
    expect(worked.steps.map((s) => s.kind)).toEqual(['set', 'add', 'clear', 'add', 'clear', 'read'])
    expect(worked.steps.filter((s) => s.kind === 'clear').map((s) => s.rods)).toEqual([[2], [0]])
  })
})

describe('divideSteps (T1)', () => {
  it.each(
    DIVIDE_EXAMPLES
  )('%i ÷ %i on %i rods (%s), board by board', (dividend, divisor, rods, mode, expected, quotient, remainder) => {
    const worked = divideSteps(dividend, divisor, rods, mode)
    expect(boards(worked)).toEqual(expected)
    expect(worked.answer).toBe(quotient)
    expect(worked.remainder).toBe(remainder)
    expectSound(worked)
  })

  it('works 84 ÷ 4 with the quotient two rods left, saying the table line quotient first', () => {
    const worked = divideSteps(84, 4, 4, 'exact')
    expect(worked.steps.map((s) => s.say)).toEqual([
      'Put 84 at the right edge, its last digit on the very last rod. The answer will grow on the empty rods to its left.',
      '4 fits into 8. Guess how many: 2. Put 2 two rods left of the 8.',
      "2 fours are 8 — that's 08. Take 8 off the second rod.",
      '4 fits into 4. Guess how many: 1. Put 1 two rods left of the 4.',
      "1 four is 4 — that's 04. Take 4 off the second rod.",
      'The answer is on the left: 21. Nothing is left over.',
    ])
    expect(worked.unitRod).toBe(1)
  })

  it('puts the quotient one rod left when the divisor is bigger (315 ÷ 7)', () => {
    const worked = divideSteps(315, 7, 5, 'exact')
    expect(worked.steps[1].say).toBe(
      '7 is bigger than 3, so look at 31. 4 sevens fit. Put 4 one rod left of the 3.'
    )
    expect(worked.steps[2]).toMatchObject({ table: { a: 4, b: 7, product: 28 } })
  })

  it('revises 81 ÷ 27 the textbook way', () => {
    const worked = divideSteps(81, 27, 4, 'first-digit')
    expect(worked.steps.map((s) => s.kind)).toEqual([
      'set',
      'quotient',
      'subtract',
      'revise',
      'add',
      'subtract',
      'read',
    ])
    expect(worked.steps[3].say).toBe(
      '4 sevens are 28 — too big to take off. The guess was one too many: make the 4 a 3.'
    )
    expect(worked.steps[4].say).toBe('Give back the 2 we took: put 2 back on this rod.')
    expect(worked.steps[4].rods).toEqual([1, 2])
  })

  it('says a zero quotient digit before the next step (62 ÷ 3)', () => {
    const worked = divideSteps(62, 3, 4, 'exact')
    expect(worked.steps.at(-1)?.say).toBe(
      "3 doesn't fit into 2: this answer rod stays 0. The answer is on the left: 20. What's left on the right is the remainder: 2."
    )
  })

  it('reads the remainder with the dividend’s unit rod (7 ÷ 2)', () => {
    const worked = divideSteps(7, 2, 3, 'exact')
    expect(worked.steps.at(-1)?.say).toBe(
      "The answer is on the left: 3. What's left on the right is the remainder: 1."
    )
  })
})

describe('rods (§3.2)', () => {
  it('needs more rods than given → RodsError', () => {
    expect(() => multiplySteps(23, 47, 4)).toThrow(RodsError)
    expect(() => divideSteps(486, 2, 4, 'exact')).toThrow(RodsError)
    expect(() => divideSteps(315, 7, 3, 'exact')).toThrow(RodsError)
    try {
      multiplySteps(23, 47, 4)
    } catch (e) {
      expect(e).toMatchObject({ needed: 5, given: 4 })
    }
  })

  it('rodsOf is exact per problem', () => {
    const div = (dividend: number, divisor: number) => rodsOf({ op: 'divide', dividend, divisor })
    expect(div(84, 4)).toBe(4)
    expect(div(28, 7)).toBe(3)
    expect(div(315, 7)).toBe(4)
    expect(div(486, 2)).toBe(5)
    expect(div(552, 24)).toBe(5)
    expect(rodsOf({ op: 'multiply', multiplicand: 23, multiplier: 4 })).toBe(4)
    expect(rodsOf({ op: 'multiply', multiplicand: 23, multiplier: 47 })).toBe(5)
  })
})

describe('the first-digit estimate (T3)', () => {
  it('never under-shoots over every 2-digit ÷ 2-digit; revises down at most twice from a 2x divisor', () => {
    // The draft said at most twice for every divisor; a divisor in the teens
    // over-shoots by up to five (90 ÷ 19: 9 ÷ 1 says 9, the answer is 4)
    const most = new Map<number, number>()
    let revisedOnce = 0
    for (let dividend = 10; dividend <= 99; dividend++) {
      for (let divisor = 10; divisor <= dividend; divisor++) {
        const worked = divideSteps(dividend, divisor, 4, 'first-digit')
        // The engine throws when the board reads anything but the true answer
        expect(worked.answer).toBe(Math.floor(dividend / divisor))
        const revisions = worked.steps.filter((s) => s.kind === 'revise').length
        const first = Math.floor(divisor / 10)
        most.set(first, Math.max(most.get(first) ?? 0, revisions))
        if (revisions === 1) revisedOnce++
        // One guess per answer rod; every revision goes down
        expect(worked.steps.filter((s) => s.kind === 'quotient')).toHaveLength(1)
      }
    }
    expect(revisedOnce).toBeGreaterThan(0)
    expect(most.get(1)).toBe(5)
    for (let first = 2; first <= 9; first++) expect(most.get(first)).toBeLessThanOrEqual(2)
  })

  it('sets a 0 without a guess when the window is smaller than the divisor (164 ÷ 15)', () => {
    const worked = divideSteps(164, 15, 5, 'first-digit')
    expect(worked.steps.map((s) => s.kind)).toEqual([
      'set',
      'quotient',
      'subtract',
      'subtract',
      'read',
    ])
    expect(boardsOf(worked)).toEqual([
      '0 0 1 6 4',
      '1 0 1 6 4',
      '1 0 0 6 4',
      '1 0 0 1 4',
      '1 0 0 1 4',
    ])
    expect(worked.steps[1].say).toBe(
      '15 fits into 16. Guess how many: 1. Put 1 two rods left of the 1.'
    )
    expect(worked.steps[4].say).toBe(
      "15 doesn't fit into 14: this answer rod stays 0. The answer is on the left: 10. What's left on the right is the remainder: 14."
    )
    expect([worked.answer, worked.remainder]).toEqual([10, 14])
  })

  it('never revises a digit to 0, over every 2- and 3-digit ÷ 2-digit', async () => {
    for (let dividend = 10; dividend <= 999; dividend++) {
      for (let divisor = 10; divisor <= Math.min(99, dividend); divisor++) {
        const worked = divideSteps(dividend, divisor, 5, 'first-digit')
        for (const step of worked.steps) {
          if (step.kind === 'revise') expect(step.table?.a).toBeGreaterThan(1)
        }
      }
      if (dividend % 50 === 0) await yieldToRunner()
    }
    // 81,900 problems: room for a loaded machine (not a timing assertion)
  }, 120_000)

  it('agrees with the exact mode for one-digit divisors', () => {
    for (const [dividend, divisor] of [
      [84, 4],
      [315, 7],
      [736, 4],
      [62, 3],
    ]) {
      expect(boardsOf(divideSteps(dividend, divisor, 5, 'first-digit'))).toEqual(
        boardsOf(divideSteps(dividend, divisor, 5, 'exact'))
      )
    }
  })
})

describe('step skills (T4)', () => {
  it('every step names skills from the SkillSet vocabulary', () => {
    const workeds = [
      ...MULTIPLY_EXAMPLES.map(([a, b, rods]) => multiplySteps(a, b, rods)),
      ...DIVIDE_EXAMPLES.map(([a, b, rods, mode]) => divideSteps(a, b, rods, mode)),
      multiplySteps(72, 68, 5),
      multiplySteps(537, 3, 5),
      divideSteps(546, 21, 5, 'first-digit'),
      divideSteps(736, 4, 5, 'exact'),
    ]
    for (const worked of workeds) {
      for (const step of worked.steps) {
        for (const skill of step.skills) expect(SKILL_IDS).toContain(skill)
      }
      expectSound(worked)
    }
  })

  it('answers a non-empty skill list on 5-rod board values (§18)', () => {
    for (let a = 10; a <= 99; a += 7) {
      for (let b = 10; b <= 99; b += 11) {
        for (const step of multiplySteps(a, b, 5).steps) {
          if (step.kind !== 'read') expect(step.skills.length).toBeGreaterThan(0)
        }
      }
    }
  })
})
