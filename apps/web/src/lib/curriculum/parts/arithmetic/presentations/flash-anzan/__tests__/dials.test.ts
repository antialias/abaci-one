/**
 * Flash's dials (A47): the tables, the bounds, the generator constraints and
 * `fits`, the old level both ways, and every rule of the engine as a table:
 * finding (the owner's sample run, found at a bound, the foothold, a give-up
 * is a miss, a bound on its length) and everyday (points, two misses, which
 * dial moves, the warm-up). A right answer never moves a kid down.
 */

import { describe, expect, it } from 'vitest'
import type { ProblemConstraints } from '@/db/schema/session-plans'
import { FLASH_LEVELS } from '../levels'
import {
  boundsOf,
  clampDials,
  constraintsOf,
  crossesTen,
  dialOptionsOf,
  dialsOfLegacyLevel,
  everydayRunOf,
  FLASH_DIAL_ORDER,
  FLASH_DIALS,
  FLASH_EASIEST,
  FLASH_EVERYDAY,
  FLASH_FINDING,
  FLASH_SUMS,
  type FlashBounds,
  type FlashDials,
  type FlashEverydayRun,
  type FlashFindingRun,
  type FlashRun,
  type FlashVerdict,
  findingRunOf,
  fits,
  flashDialLabel,
  flashVerdictOf,
  legacyLevelOf,
  parseFlashDials,
  sameDials,
  secondsPerItemOf,
  settleDials,
  stepDial,
  stepDials,
  warmUpDialsOf,
  withinBounds,
} from '../dials'

const AT = '2026-12-06T10:00:00.000Z'
const TENS: FlashBounds = boundsOf(['basic.directAddition', 'tenComplements.9=10-1'])
const NO_TENS: FlashBounds = boundsOf(['basic.directAddition', 'fiveComplements.4=5-1'])

/** Right and quick, right and slow, a miss, a give-up */
const Q: FlashVerdict = { right: true, quick: true }
const S: FlashVerdict = { right: true, quick: false }
const M: FlashVerdict = { right: false, quick: false }
const G: FlashVerdict = { right: false, quick: false, gaveUp: true }

function d(numbers: number, perTermMs: number, sums: number): FlashDials {
  return { numbers, perTermMs, sums } as FlashDials
}

/** Every run after each verdict, in order */
function play(run: FlashRun, verdicts: readonly FlashVerdict[]): FlashRun[] {
  const runs: FlashRun[] = []
  let now = run
  for (const v of verdicts) {
    now = stepDials(now, v, AT)
    runs.push(now)
  }
  return runs
}

function everyday(dials: FlashDials, extra: Partial<FlashEverydayRun> = {}): FlashEverydayRun {
  return { ...everydayRunOf(dials, TENS), ...extra }
}

/** Steps easier than `b` on each dial, as indices (negative = easier) */
function movedOf(a: FlashDials, b: FlashDials): Record<string, number> {
  const at = (id: keyof FlashDials, x: FlashDials) =>
    (FLASH_DIALS[id] as readonly number[]).indexOf(x[id])
  return Object.fromEntries(FLASH_DIAL_ORDER.map((id) => [id, at(id, b) - at(id, a)]))
}

describe('the tables', () => {
  it('has the three dials, easiest first, with the copy lock’s labels', () => {
    expect(FLASH_DIALS).toEqual({
      numbers: [2, 3, 4, 5, 6, 7],
      perTermMs: [2000, 1500, 1000, 700],
      sums: [1, 2, 3, 4],
    })
    expect(FLASH_DIALS.numbers.map((n) => flashDialLabel('numbers', n))).toEqual([
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
    ])
    expect(FLASH_DIALS.perTermMs.map((ms) => flashDialLabel('perTermMs', ms))).toEqual([
      '2',
      '1.5',
      '1',
      '0.7',
    ])
    expect(FLASH_SUMS.map((s) => flashDialLabel('sums', s.sums))).toEqual([
      '3 + 5',
      '7 + 8',
      '23 + 50',
      '67 + 14',
    ])
    expect(FLASH_EASIEST).toEqual(d(2, 2000, 1))
  })

  it('keeps the everyday numbers in one object', () => {
    expect(FLASH_EVERYDAY).toEqual({
      runGoal: 10,
      quickPoints: 2,
      slowPoints: 1,
      quickMs: 5000,
      missesForEasier: 2,
      warmUpFewer: 1,
    })
  })

  it.each([
    [d(2, 2000, 1), 10],
    [d(4, 1500, 2), 12],
    [d(7, 700, 4), 10.9],
  ])('seconds an item at %o is %s', (dials, seconds) => {
    expect(secondsPerItemOf(dials)).toBeCloseTo(seconds, 6)
  })
})

describe('the bounds', () => {
  it.each([
    ['no ten-complement', ['basic.directAddition', 'fiveComplements.4=5-1'], [1, 3]],
    ['an adding ten-complement', ['basic.directAddition', 'tenComplements.1=10-9'], [1, 2, 3, 4]],
    ['a borrowing ten-complement only', ['tenComplementsSub.-9=+1-10'], [1, 3]],
    ['nothing', [], [1, 3]],
  ])('%s offers sums %o, and numbers end at 5 only at 3 + 5', (_, ids, sums) => {
    const bounds = boundsOf(ids)
    expect(bounds.sums).toEqual(sums)
    expect(bounds.numbersMaxAtSums).toEqual([5, 7, 7, 7])
  })

  it.each([
    [d(5, 2000, 1), TENS, true],
    [d(6, 2000, 1), TENS, false],
    [d(7, 700, 2), TENS, true],
    [d(7, 700, 2), NO_TENS, false],
    [d(7, 700, 3), NO_TENS, true],
    [d(7, 700, 4), NO_TENS, false],
  ])('%o within %o: %s', (dials, bounds, within) => {
    expect(withinBounds(dials, bounds)).toBe(within)
  })

  it.each([
    [d(7, 1500, 1), TENS, d(5, 1500, 1)],
    [d(7, 1500, 2), NO_TENS, d(5, 1500, 1)],
    [d(7, 1500, 4), NO_TENS, d(7, 1500, 3)],
    [d(6, 900, 3), TENS, d(6, 1000, 3)],
    [d(4, 1500, 2), TENS, d(4, 1500, 2)],
  ])('clamps %o within %o to %o', (dials, bounds, clamped) => {
    expect(clampDials(dials, bounds)).toEqual(clamped)
  })

  it.each([
    ['numbers harder at its last step', d(7, 1500, 3), 'numbers', 1, TENS, null],
    ['numbers past 5 at 3 + 5', d(5, 1500, 1), 'numbers', 1, TENS, null],
    ['sums back to 3 + 5 with 6 numbers', d(6, 1500, 2), 'sums', -1, TENS, null],
    [
      'sums from 3 + 5 skips 7 + 8 without a ten-friend',
      d(4, 1500, 1),
      'sums',
      1,
      NO_TENS,
      d(4, 1500, 3),
    ],
    ['seconds harder', d(4, 1500, 1), 'perTermMs', 1, TENS, d(4, 1000, 1)],
    ['seconds easier at 2 s', d(4, 2000, 1), 'perTermMs', -1, TENS, null],
  ] as const)('%s', (_, dials, id, direction, bounds, next) => {
    expect(stepDial(dials, id, direction, bounds)).toEqual(next)
  })

  it('marks the steps a stepper may not reach with the other dials where they are', () => {
    const options = dialOptionsOf(d(4, 1500, 1), NO_TENS)
    expect(options.numbers.map((o) => o.offered)).toEqual([true, true, true, true, false, false])
    expect(options.perTermMs.every((o) => o.offered)).toBe(true)
    expect(options.sums.map((o) => [o.label, o.offered])).toEqual([
      ['3 + 5', true],
      ['7 + 8', false],
      ['23 + 50', true],
      ['67 + 14', false],
    ])
  })

  it.each([
    [{ numbers: 4, perTermMs: 1500, sums: 2, at: AT }, d(4, 1500, 2)],
    [{ numbers: 8, perTermMs: 1500, sums: 2 }, null],
    [{ numbers: 4, perTermMs: 1200, sums: 2 }, null],
    [{ numbers: 4, perTermMs: 1500, sums: 5 }, null],
    ['4/1500/2', null],
    [null, null],
  ])('reads %o as %o', (value, dials) => {
    expect(parseFlashDials(value)).toEqual(dials)
  })
})

describe('the problem at a set of dials', () => {
  const base = {
    allowedSkills: {
      basic: { directAddition: true, heavenBead: true },
      tenComplements: { '9=10-1': true, '8=10-2': false },
      tenComplementsSub: { '-9=+1-10': true },
    },
    forbiddenSkills: { basic: { simpleCombinations: true } },
    // A partial skill set, as the planner builds one from the ready skill ids
  } as unknown as Pick<ProblemConstraints, 'allowedSkills' | 'forbiddenSkills'>

  it.each([
    [1, { min: 1, max: 1 }, 'forbid'],
    [2, { min: 1, max: 1 }, 'target'],
    [3, { min: 2, max: 2 }, 'forbid'],
    [4, { min: 2, max: 2 }, 'target'],
  ] as const)('sums %s: digits %o, carrying %s', (sums, digitRange, carry) => {
    const c = constraintsOf(d(5, 1000, sums), base)
    expect(c.termCount).toEqual({ min: 5, max: 5 })
    expect(c.digitRange).toEqual(digitRange)
    expect(c.allowedSkills).toBe(base.allowedSkills)
    if (carry === 'forbid') {
      expect(c.targetSkills).toEqual({})
      expect(Object.keys(c.forbiddenSkills?.tenComplements ?? {})).toHaveLength(9)
      expect(Object.keys(c.forbiddenSkills?.tenComplementsSub ?? {})).toHaveLength(9)
      expect(c.forbiddenSkills?.advanced).toEqual({ cascadingCarry: true, cascadingBorrow: true })
      expect(c.forbiddenSkills?.basic).toEqual({ simpleCombinations: true })
    } else {
      // Only the ready ones, adding and taking away
      expect(c.targetSkills).toEqual({
        tenComplements: { '9=10-1': true },
        tenComplementsSub: { '-9=+1-10': true },
      })
      expect(c.forbiddenSkills).toEqual(base.forbiddenSkills)
    }
  })

  it.each([
    [0, 5, false],
    [5, 4, false],
    [5, 5, true],
    [8, 7, true],
    [23, 50, false],
    [67, 14, true],
    [60, 50, true],
    [95, 3, false],
    [13, -5, true],
    [18, -5, false],
    [20, -20, false],
    [100, -1, true],
  ])('%s + (%s) crosses a ten: %s', (total, term, crosses) => {
    expect(crossesTen(total, term)).toBe(crosses)
  })

  it.each([
    ['3 + 5 at sums 1', [3, 5], d(2, 2000, 1), true],
    ['7 + 8 at sums 1', [7, 8], d(2, 2000, 1), false],
    ['7 + 8 at sums 2', [7, 8], d(2, 2000, 2), true],
    ['3 + 5 at sums 2', [3, 5], d(2, 2000, 2), false],
    ['23 + 50 at sums 3', [23, 50], d(2, 2000, 3), true],
    ['67 + 14 at sums 3', [67, 14], d(2, 2000, 3), false],
    ['67 + 14 at sums 4', [67, 14], d(2, 2000, 4), true],
    ['3 + 50 at sums 3: the first is one digit', [3, 50], d(2, 2000, 3), false],
    ['23 + 50 at sums 1: two digits', [23, 50], d(2, 2000, 1), false],
    ['three numbers at 2', [1, 2, 3], d(2, 2000, 1), false],
    ['a take-away with no borrow', [8, -3, 4], d(3, 2000, 1), true],
    ['a borrow counts as carrying', [12, -5], d(2, 2000, 4), true],
    ['below zero', [3, -5], d(2, 2000, 1), false],
  ])('%s fits: %s', (_, terms, dials, fit) => {
    const answer = terms.reduce((a, b) => a + b, 0)
    expect(fits({ terms, answer }, dials)).toBe(fit)
  })

  it('does not fit a wrong answer', () => {
    expect(fits({ terms: [3, 5], answer: 9 }, d(2, 2000, 1))).toBe(false)
  })
})

describe('the old nine-step level', () => {
  it.each(
    FLASH_LEVELS.map((l) => [l.level, d(l.terms, l.perTermMs, 3)] as const)
  )('level %s meant %o, and those dials give it back', (level, dials) => {
    expect(dialsOfLegacyLevel(level)).toEqual(dials)
    expect(legacyLevelOf(dials)).toBe(level)
  })

  it.each([
    [d(2, 2000, 1), 1],
    [d(4, 2000, 1), 2], // three numbers at 1.5 s and five at 1.5 s are as near: the easier
    [d(6, 1000, 2), 5],
    [d(7, 700, 4), 9],
    [d(4, 700, 4), 8],
  ])('the nearest old level to %o is %s', (dials, level) => {
    expect(legacyLevelOf(dials)).toBe(level)
  })
})

describe('finding the level', () => {
  it('runs the owner’s sample from the easiest: eight problems, then everyday', () => {
    const start = findingRunOf('first', FLASH_EASIEST, TENS)
    expect(start.foothold).toBe(false)
    const runs = play(start, [S, S, S, M, S, M, S, M])
    expect(runs.map((r) => [r.dials.numbers, r.dials.perTermMs, r.dials.sums])).toEqual([
      [3, 2000, 1], // 2 numbers ✓
      [4, 2000, 1], // 3 ✓
      [5, 2000, 1], // 4 ✓
      [4, 1500, 1], // 5 ✗: numbers found at 4; seconds climbs at once
      [4, 1000, 1], // 1.5 s ✓
      [4, 1500, 2], // 1 s ✗: seconds found at 1.5; sums climbs at once
      [4, 1500, 3], // 7 + 8 ✓
      [4, 1500, 2], // 23 + 50 ✗: sums found at 7 + 8
    ])
    expect(runs.slice(0, 7).every((r) => r.mode === 'finding')).toBe(true)
    expect(runs[3].mode === 'finding' && runs[3].found).toEqual({
      numbers: true,
      perTermMs: false,
      sums: false,
    })
    expect(runs[7]).toEqual({
      mode: 'everyday',
      dials: d(4, 1500, 2),
      run: 0,
      missesInRow: 0,
      lastHarder: null,
      next: 'numbers',
      bounds: TENS,
      foundAt: AT,
      foundBy: 'first',
      // How each dial was found, recorded as it was (the summary's card)
      found: {
        dials: d(4, 1500, 2),
        how: {
          numbers: { by: 'miss', at: 5 },
          perTermMs: { by: 'miss', at: 1000 },
          sums: { by: 'miss', at: 3 },
        },
      },
    })
  })

  it.each([
    [
      'numbers at its bound with 3 + 5: found, seconds climbs at once',
      d(5, 2000, 1),
      TENS,
      d(5, 1500, 1),
      { numbers: true, perTermMs: false, sums: false },
    ],
    [
      'numbers and seconds at their last steps: both found, sums climbs',
      d(7, 700, 3),
      TENS,
      d(7, 700, 4),
      { numbers: true, perTermMs: true, sums: false },
    ],
  ])('a right answer at a bound: %s', (_, dials, bounds, next, found) => {
    const run = { ...findingRunOf('hand', dials, bounds), foothold: true }
    const after = stepDials(run, S, AT) as FlashFindingRun
    expect(after.dials).toEqual(next)
    expect(after.found).toEqual(found)
  })

  it('a right answer with every dial at its last step finds the level there', () => {
    const run = { ...findingRunOf('hand', d(7, 700, 3), NO_TENS), foothold: true }
    expect(stepDials(run, S, AT)).toMatchObject({ mode: 'everyday', dials: d(7, 700, 3) })
  })

  it('finds a foothold from a hand-set start: one dial easier per miss, in turn, nothing found', () => {
    const start = findingRunOf('hand', d(5, 1500, 3), TENS)
    expect(start.foothold).toBe(false)
    const runs = play(start, [M, M, M, M, S, S, M]) as FlashFindingRun[]
    expect(runs.map((r) => [r.dials.numbers, r.dials.perTermMs, r.dials.sums])).toEqual([
      [4, 1500, 3], // numbers
      [4, 2000, 3], // seconds
      [4, 2000, 2], // sums
      [3, 2000, 2], // numbers again
      [4, 2000, 2], // ✓: a foothold; numbers climbs
      [5, 2000, 2], // ✓
      [4, 1500, 2], // ✗ at 5: numbers found at 4, where the kid was right; seconds climbs
    ])
    expect(runs.slice(0, 4).every((r) => !r.foothold && !r.found.numbers)).toBe(true)
    expect(runs[4].foothold).toBe(true)
    expect(runs[6].found).toEqual({ numbers: true, perTermMs: false, sums: false })
  })

  it('at the easiest of everything a miss before any right answer changes nothing (F4)', () => {
    const start = findingRunOf('gap', d(3, 2000, 1), TENS)
    const runs = play(start, [M, M, M, M]) as FlashFindingRun[]
    expect(runs[0]).toMatchObject({ dials: d(2, 2000, 1), foothold: false })
    for (const run of runs.slice(1)) expect(run).toEqual(runs[0])
    expect(runs[3].found).toEqual({ numbers: false, perTermMs: false, sums: false })
  })

  it('a first Flash missed three times stays finding with nothing found (F4)', () => {
    const runs = play(findingRunOf('first', FLASH_EASIEST, TENS), [M, M, M])
    expect(runs[2]).toMatchObject({
      mode: 'finding',
      dials: FLASH_EASIEST,
      foothold: false,
      found: { numbers: false, perTermMs: false, sums: false },
    })
  })

  it('the level it lands on is one the kid has just answered right (F4)', () => {
    const random = seeded(47)
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(random() * xs.length)]
    for (let trial = 0; trial < 3000; trial++) {
      const bounds = pick([TENS, NO_TENS])
      const dials = clampDials(
        d(pick(FLASH_DIALS.numbers), pick(FLASH_DIALS.perTermMs), pick(FLASH_DIALS.sums)),
        bounds
      )
      let run: FlashRun = findingRunOf(pick(['first', 'hand', 'gap'] as const), dials, bounds)
      const rights: FlashDials[] = []
      for (let i = 0; i < 40 && run.mode === 'finding'; i++) {
        const verdict = random() < 0.5 ? S : M
        if (verdict.right) rights.push(run.dials)
        run = stepDials(run, verdict, AT)
      }
      if (run.mode === 'everyday') {
        expect(rights.some((r) => sameDials(r, run.dials))).toBe(true)
      }
    }
  })

  it('a miss that is a dial’s first try steps it back and tries there before the next dial', () => {
    // Foothold at 4 numbers; numbers missed at 5 → found at 4 (right there): seconds climbs.
    // Then a miss at 1.5 s is seconds' first try: back to 2 s, found, and 2 s is tried next.
    const run: FlashFindingRun = {
      ...findingRunOf('hand', d(4, 1500, 1), TENS),
      foothold: true,
      found: { numbers: true, perTermMs: false, sums: false },
    }
    const after = stepDials(run, M, AT) as FlashFindingRun
    expect(after.dials).toEqual(d(4, 2000, 1))
    expect(after.found).toEqual({ numbers: true, perTermMs: true, sums: false })
  })

  it.each([
    ['finding', findingRunOf('first', FLASH_EASIEST, TENS)],
    ['finding, no foothold', findingRunOf('hand', d(5, 1000, 3), TENS)],
    ['everyday', everyday(d(4, 1500, 2), { missesInRow: 1 })],
  ])('a give-up is a miss (%s)', (_, run) => {
    expect(stepDials(run, G, AT)).toEqual(stepDials(run, M, AT))
    expect(stepDials(run, { right: true, quick: true, gaveUp: true }, AT)).toEqual(
      stepDials(run, M, AT)
    )
  })

  it(`ends within ${FLASH_FINDING.maxTriesFromFirstRight} tries of the first right answer, from any start, for any answers`, () => {
    const random = seeded(2026)
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(random() * xs.length)]
    let longest = 0
    for (let trial = 0; trial < 5000; trial++) {
      const bounds = pick([TENS, NO_TENS])
      const dials = clampDials(
        d(pick(FLASH_DIALS.numbers), pick(FLASH_DIALS.perTermMs), pick(FLASH_DIALS.sums)),
        bounds
      )
      const pRight = random()
      let run: FlashRun = findingRunOf(pick(['first', 'hand', 'gap'] as const), dials, bounds)
      // At least one right answer in every run of tries (else finding lasts)
      const pRightAtLeast = Math.max(pRight, 0.05)
      let tries = 0
      let sinceRight = 0
      while (run.mode === 'finding') {
        const verdict = random() < pRightAtLeast ? S : M
        if (verdict.right || sinceRight > 0) sinceRight++
        run = stepDials(run, verdict, AT)
        tries++
        expect(sinceRight).toBeLessThanOrEqual(FLASH_FINDING.maxTriesFromFirstRight)
        expect(tries).toBeLessThan(10_000)
      }
      longest = Math.max(longest, tries)
      expect(withinBounds(run.dials, bounds)).toBe(true)
    }
    expect(longest).toBeGreaterThan(10)
  })

  it('misses down to the easiest, then right to the top, stays within the bound', () => {
    let run: FlashRun = findingRunOf('hand', d(7, 700, 4), TENS)
    const misses = play(run, Array(11).fill(M))
    run = misses[10]
    expect(run).toMatchObject({ mode: 'finding', dials: FLASH_EASIEST, foothold: false })
    let tries = 11
    while (run.mode === 'finding') {
      run = stepDials(run, S, AT)
      tries++
    }
    // Numbers climb 2 → 5 and end there (5 is its last step at 3 + 5), seconds
    // 2 → 0.7, sums 3 + 5 → 67 + 14; a right at a dial's last step finds it
    // and the next dial climbs in the same try
    expect(tries).toBe(21)
    expect(tries - 11).toBeLessThanOrEqual(FLASH_FINDING.maxTriesFromFirstRight)
    expect(run.dials).toEqual(d(5, 700, 4))
  })
})

describe('settling the run on the dials the next slot was made at (F3)', () => {
  it('finding: a step harder the skills cannot make finds the dial where the kid was right; the next dial climbs', () => {
    // Right at 4 numbers; 5 numbers cannot be made (direct addition only): the slot fell back to 4
    const climbing = stepDials(findingRunOf('first', d(4, 2000, 1), NO_TENS), S, AT)
    expect(climbing.dials).toEqual(d(5, 2000, 1))
    const settled = settleDials(climbing, d(4, 2000, 1), AT) as FlashFindingRun
    expect(settled).toMatchObject({
      mode: 'finding',
      dials: d(4, 1500, 1),
      found: { numbers: true, perTermMs: false, sums: false },
      lastRight: d(4, 2000, 1),
    })
  })

  it('finding: the fallback changed another dial; the stepped one is still found where the kid was right', () => {
    const run: FlashFindingRun = {
      ...findingRunOf('hand', d(7, 1000, 3), TENS),
      foothold: true,
      lastRight: d(6, 1000, 3),
    }
    const settled = settleDials(run, d(7, 1000, 2), AT) as FlashFindingRun
    expect(settled.dials).toEqual(d(6, 700, 3))
    expect(settled.found.numbers).toBe(true)
  })

  it('finding before a right answer: the run takes the made dials, nothing found', () => {
    const run = findingRunOf('hand', d(5, 2000, 1), NO_TENS)
    const settled = settleDials(run, d(4, 2000, 1), AT) as FlashFindingRun
    expect(settled).toEqual({ ...run, dials: d(4, 2000, 1) })
  })

  it('finding with every dial found by the settle ends everyday at the dials answered right', () => {
    const run: FlashFindingRun = {
      ...findingRunOf('hand', d(4, 2000, 3), NO_TENS),
      foothold: true,
      found: { numbers: true, perTermMs: true, sums: false },
      lastRight: d(4, 2000, 1),
    }
    expect(settleDials(run, d(4, 2000, 1), AT)).toMatchObject({
      mode: 'everyday',
      dials: d(4, 2000, 1),
      foundAt: AT,
    })
  })

  it('everyday: the made dials, the points start over, no step to undo', () => {
    const run = everyday(d(5, 1000, 3), { run: 6, lastHarder: 'numbers', missesInRow: 1 })
    expect(settleDials(run, d(4, 1000, 3), AT)).toEqual({
      ...run,
      dials: d(4, 1000, 3),
      run: 0,
      lastHarder: null,
    })
  })

  it('made at the run’s dials: the run as it was', () => {
    const run = everyday(d(5, 1000, 3), { run: 6 })
    expect(settleDials(run, d(5, 1000, 3), AT)).toBe(run)
  })
})

describe('a right answer never moves a kid down', () => {
  it('on any dial, in either mode, from thousands of states', () => {
    const random = seeded(38)
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(random() * xs.length)]
    for (let trial = 0; trial < 3000; trial++) {
      const bounds = pick([TENS, NO_TENS])
      let run: FlashRun =
        random() < 0.5
          ? findingRunOf('hand', d(pick(FLASH_DIALS.numbers), 1500, 3), bounds)
          : everydayRunOf(d(pick(FLASH_DIALS.numbers), pick(FLASH_DIALS.perTermMs), 3), bounds)
      for (let i = 0; i < 30; i++) {
        const verdict = pick([Q, S, M, M])
        const next = stepDials(run, verdict, AT)
        if (verdict.right) {
          const moved = movedOf(run.dials, next.dials)
          for (const id of FLASH_DIAL_ORDER) expect(moved[id]).toBeGreaterThanOrEqual(0)
        }
        run = next
      }
    }
  })
})

describe('everyday', () => {
  it.each([
    ['five quick rights step harder', [Q, Q, Q, Q], Q],
    ['ten slow rights step harder', [S, S, S, S, S, S, S, S, S], S],
    ['quick and slow mixed: 2+1+2+1+2+2', [Q, S, Q, S, Q], Q],
  ])('%s', (_, before, last) => {
    const runs = play(everyday(d(4, 1500, 2)), [...before, last]) as FlashEverydayRun[]
    expect(runs.slice(0, -1).every((r) => sameDialsAs(r, d(4, 1500, 2)))).toBe(true)
    expect(runs.at(-1)).toMatchObject({
      dials: d(5, 1500, 2),
      run: 0,
      lastHarder: 'numbers',
      next: 'perTermMs',
    })
  })

  it('a miss zeroes the points', () => {
    const runs = play(everyday(d(4, 1500, 2)), [Q, Q, Q, Q, M, Q]) as FlashEverydayRun[]
    expect(runs[3].run).toBe(8)
    expect(runs[4]).toMatchObject({ run: 0, missesInRow: 1, dials: d(4, 1500, 2) })
    expect(runs[5]).toMatchObject({ run: 2, missesInRow: 0, dials: d(4, 1500, 2) })
  })

  it.each([
    ['two misses in a row step one easier at once', [M, M], d(3, 1500, 2)],
    ['a right between two misses does not', [M, Q, M], d(4, 1500, 2)],
    ['a give-up and a miss', [G, M], d(3, 1500, 2)],
    ['four misses step twice', [M, M, M, M], d(2, 1500, 2)],
  ])('%s', (_, verdicts, dials) => {
    const runs = play(everyday(d(4, 1500, 2)), verdicts)
    expect(runs.at(-1)?.dials).toEqual(dials)
  })

  it.each([
    ['in turn from next', d(4, 1500, 2), 'perTermMs', TENS, d(4, 1000, 2), 'perTermMs', 'sums'],
    ['round to numbers after sums', d(4, 1500, 2), 'sums', TENS, d(4, 1500, 3), 'sums', 'numbers'],
    [
      'skipping numbers at its bound',
      d(7, 1500, 2),
      'numbers',
      TENS,
      d(7, 1000, 2),
      'perTermMs',
      'sums',
    ],
    [
      'skipping numbers at 5 with 3 + 5',
      d(5, 1500, 1),
      'numbers',
      TENS,
      d(5, 1000, 1),
      'perTermMs',
      'sums',
    ],
    [
      'skipping seconds at 0.7 and numbers at 7',
      d(7, 700, 2),
      'numbers',
      TENS,
      d(7, 700, 3),
      'sums',
      'numbers',
    ],
    [
      'skipping sums at its bound without a ten-friend',
      d(4, 1500, 3),
      'sums',
      NO_TENS,
      d(5, 1500, 3),
      'numbers',
      'perTermMs',
    ],
  ] as const)('the step harder goes %s', (_, dials, next, bounds, stepped, lastHarder, after) => {
    const run = { ...everydayRunOf(dials, bounds), next, run: FLASH_EVERYDAY.runGoal - 2 }
    expect(stepDials(run, Q, AT)).toMatchObject({ dials: stepped, lastHarder, next: after })
  })

  it('at the top of everything the points start again and nothing moves', () => {
    const run = { ...everyday(d(7, 700, 4)), run: 9 }
    expect(stepDials(run, Q, AT)).toMatchObject({ dials: d(7, 700, 4), run: 0 })
  })

  it.each([
    ['undoes the latest step harder', 'sums', d(4, 1500, 3), d(4, 1500, 2)],
    ['else numbers', null, d(4, 1500, 3), d(3, 1500, 3)],
    ['else seconds', null, d(2, 1500, 3), d(2, 2000, 3)],
    ['else sums', null, d(2, 2000, 3), d(2, 2000, 2)],
    [
      'sums cannot go back to 3 + 5 with 6 numbers: numbers instead',
      'sums',
      d(6, 1500, 2),
      d(5, 1500, 2),
    ],
  ] as const)('the step easier %s', (_, lastHarder, dials, easier) => {
    const run = { ...everyday(dials), lastHarder, missesInRow: 1 }
    expect(stepDials(run, M, AT)).toMatchObject({ dials: easier, lastHarder: null, missesInRow: 0 })
  })

  it('at the easiest of everything two misses move nothing', () => {
    const run = { ...everyday(FLASH_EASIEST), missesInRow: 1 }
    expect(stepDials(run, M, AT)).toMatchObject({ dials: FLASH_EASIEST, missesInRow: 0 })
  })

  it('brings dials its bounds no longer offer within them first', () => {
    const run = { ...everyday(d(4, 1500, 2)), dials: d(7, 1500, 1), run: 0 }
    expect(stepDials(run, S, AT).dials).toEqual(d(5, 1500, 1))
  })

  it.each([
    ['one number fewer', everyday(d(4, 1500, 2)), d(3, 1500, 2)],
    ['none at 2 numbers', everyday(d(2, 1500, 2)), null],
    ['none while finding', findingRunOf('first', FLASH_EASIEST, TENS), null],
  ])('the warm-up: %s', (_, run, dials) => {
    expect(warmUpDialsOf(run)).toEqual(dials)
  })
})

describe('a try as the engine’s verdict', () => {
  it.each([
    [{ isCorrect: true, responseTimeMs: 4000 }, Q],
    [{ isCorrect: true, responseTimeMs: 5000 }, Q],
    [{ isCorrect: true, responseTimeMs: 5001 }, S],
    [{ isCorrect: true, responseTimeMs: 2000, again: 1 }, S],
    [{ isCorrect: true, responseTimeMs: 2000, wasIdleCapped: true }, S],
    [{ isCorrect: true }, S],
    [{ isCorrect: false, responseTimeMs: 2000 }, M],
    [{ isCorrect: false, gaveUp: true }, G],
  ])('%o → %o', (t, verdict) => {
    expect(flashVerdictOf(t)).toEqual(verdict)
  })
})

function sameDialsAs(run: FlashRun, dials: FlashDials): boolean {
  return (
    run.dials.numbers === dials.numbers &&
    run.dials.perTermMs === dials.perTermMs &&
    run.dials.sums === dials.sums
  )
}

/** A small seeded generator (mulberry32) */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('how each dial was found (A47 §10: the summary card reads it)', () => {
  const howOf = (run: FlashRun) =>
    run.mode === 'finding' ? run.how : run.mode === 'everyday' ? run.found?.how : undefined

  it('a miss records the value missed, in the step that finds the dial', () => {
    const runs = play(findingRunOf('first', FLASH_EASIEST, TENS), [S, S, S, M])
    expect(runs[2].mode === 'finding' && runs[2].how).toEqual({})
    expect(howOf(runs[3])).toEqual({ numbers: { by: 'miss', at: 5 } })
  })

  it('no step harder: top at the hardest, skills where this kid has none, sums at the cap of its sums step', () => {
    const top = play(findingRunOf('hand', d(7, 700, 4), TENS), [S])[0]
    expect(top.mode === 'everyday' && top.found).toEqual({
      dials: d(7, 700, 4),
      how: { numbers: { by: 'top' }, perTermMs: { by: 'top' }, sums: { by: 'top' } },
    })
    const skills = play(findingRunOf('hand', d(7, 700, 3), NO_TENS), [S])[0]
    expect(howOf(skills)?.sums).toEqual({ by: 'skills' })
    // 5 numbers is the cap at 3 + 5, and 23 + 50 allows 7: numbers stops for the sums
    const capped = play(findingRunOf('hand', d(5, 2000, 1), NO_TENS), [S])[0]
    expect(capped.mode).toBe('finding')
    expect(howOf(capped)).toEqual({ numbers: { by: 'sums' } })
  })

  it('a step the generator could not make is skills (settleDials)', () => {
    // Right at 2 numbers: the run climbs to 3; the slot could be made only at 2
    const climbed = play(findingRunOf('first', FLASH_EASIEST, TENS), [S])[0]
    expect(climbed.dials).toEqual(d(3, 2000, 1))
    const settled = settleDials(climbed, d(2, 2000, 1), AT)
    expect(howOf(settled)).toEqual({ numbers: { by: 'skills' } })
  })

  it('the everyday rule keeps found and gapWeeks on its part; a new everyday run carries neither', () => {
    const gap = { ...findingRunOf('gap', FLASH_EASIEST, TENS), gapWeeks: 5 }
    const found = play(gap, [S, S, S, M, S, M, S, M])[7]
    expect(found.mode === 'everyday' && [found.gapWeeks, found.found?.dials]).toEqual([
      5,
      d(4, 1500, 2),
    ])
    const later = play(found, [S, S])[1]
    expect(later.mode === 'everyday' && later.found?.dials).toEqual(d(4, 1500, 2))
    if (found.mode !== 'everyday') throw new Error('not everyday')
    const next = everydayRunOf(found.dials, TENS, found)
    expect(next).not.toHaveProperty('found')
    expect(next).not.toHaveProperty('foundBy')
    expect(next).not.toHaveProperty('gapWeeks')
  })

  it('a run stored before (no how) steps to the same dials and ends the same', () => {
    const mid = play(findingRunOf('first', FLASH_EASIEST, TENS), [S, S, S, M])[3]
    if (mid.mode !== 'finding') throw new Error('not finding')
    const { how: _how, ...stored } = mid
    const withHow = play(mid, [S, M, S, M])
    const without = play(stored, [S, M, S, M])
    expect(without.map((r) => r.dials)).toEqual(withHow.map((r) => r.dials))
    expect(without[3]).toMatchObject({ mode: 'everyday', foundBy: 'first' })
    // Only what it found after it is recorded
    expect(without[3].mode === 'everyday' && without[3].found?.how).toEqual({
      perTermMs: { by: 'miss', at: 1000 },
      sums: { by: 'miss', at: 3 },
    })
  })
})
