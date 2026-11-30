/**
 * A part's stretch slots (N2, N4) through `buildSessionPartAsync`: how many,
 * their purpose, width and skills, their places with purposes unshuffled,
 * the fallback to an ordinary focus slot when one cannot be built, and an
 * ordinary slot wider than today's built at today's width when it cannot be.
 */

import { describe, expect, it, vi } from 'vitest'
import type { PlayerSkillMastery } from '@/db/schema/player-skill-mastery'
import { DEFAULT_PLAN_CONFIG } from '@/db/schema/session-plan-helpers'
import type { ProblemConstraints } from '@/db/schema/session-plans'
import { SeededRandom } from '@/lib/SeededRandom'

/**
 * Planted: `failWide`, a stretch slot the generator cannot build (a first
 * term of 3 digits or more); `failAboveTwo`, any slot allowed more than 2 digits
 */
const planted = { failWide: false, failAboveTwo: false }
vi.mock('../../../../problem-generator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../problem-generator')>()
  return {
    ...actual,
    generateProblemFromConstraints: (c: ProblemConstraints, calc: never) => {
      if (planted.failWide && (c.digitRange?.min ?? 1) >= 3) {
        throw new actual.ProblemGenerationError('planted', c)
      }
      if (planted.failAboveTwo && (c.digitRange?.max ?? 2) > 2) {
        throw new actual.ProblemGenerationError('planted', c)
      }
      return actual.generateProblemFromConstraints(c, calc)
    },
  }
})

const { buildSessionPartAsync, buildConstraintsFromPracticingSkills } = await import('../../plan')
const { placeStretchSlots, stretchCountOf } = await import('../build')

const SOLID = ['basic.directAddition', 'basic.heavenBead', 'basic.simpleCombinations']
const ALL = [...SOLID, 'fiveComplements.4=5-1', 'fiveComplements.3=5-2']
const mastery = (skillId: string) =>
  ({ skillId, practiceLevel: 'practicing' }) as unknown as PlayerSkillMastery

async function part(opts: {
  stretch: boolean
  shuffle?: boolean
  count?: number
  digits?: number
}) {
  const constraints = buildConstraintsFromPracticingSkills(ALL.map(mastery))
  const solid = buildConstraintsFromPracticingSkills(SOLID.map(mastery)).allowedSkills!
  const originalRandom = Math.random
  Math.random = new SeededRandom(7).createMathRandomMock()
  try {
    return await buildSessionPartAsync(
      1,
      'abacus',
      10,
      30,
      DEFAULT_PLAN_CONFIG,
      constraints,
      [],
      undefined,
      1,
      undefined,
      10,
      [],
      opts.count ?? 10,
      opts.shuffle ?? true,
      0.5,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      opts.stretch
        ? { digits: 2, stretch: { digits: 3, share: 0.2, allowedSkills: solid } }
        : opts.digits
          ? { digits: opts.digits }
          : undefined
    )
  } finally {
    Math.random = originalRandom
  }
}

describe('stretch slots (N2)', () => {
  it('round(0.2 × n), at most n − 1; none for n = 2', () => {
    expect([2, 3, 7, 8, 10, 30].map((n) => stretchCountOf(n, 0.2))).toEqual([0, 1, 1, 2, 2, 6])
    expect(stretchCountOf(10, 0)).toBe(0)
  })

  it('a part of 10: 2 challenge slots of 3 digits, a wide first term, the solid skills only', async () => {
    const built = await part({ stretch: true })
    expect(built.slots).toHaveLength(10)
    const wide = built.slots.filter((s) => s.stretch)
    expect(wide).toHaveLength(2)
    for (const slot of wide) {
      expect(slot.purpose).toBe('challenge')
      expect(slot.stretch).toEqual({ digits: 3 })
      expect(slot.constraints).toMatchObject({
        digitRange: { min: 3, max: 3 },
        sampleCandidates: 120,
      })
      expect(slot.constraints.targetSkills).toBeUndefined()
      expect(slot.complexityBounds).toEqual({ max: 7 })
      const { terms, skillsRequired } = slot.problem!
      expect(terms[0]).toBeGreaterThanOrEqual(100)
      for (const term of terms) expect(Math.abs(term)).toBeLessThan(1000)
      for (const skill of skillsRequired) expect(SOLID).toContain(skill)
    }
    for (const slot of built.slots.filter((s) => !s.stretch)) {
      expect(slot.constraints.digitRange).toEqual({ min: 1, max: 2 })
      expect(slot.constraints).not.toHaveProperty('sampleCandidates')
    }
  })

  it('without a stretch, the part is today’s', async () => {
    const a = await part({ stretch: false })
    expect(a.slots.some((s) => s.stretch)).toBe(false)
    const strip = (p: typeof a) => p.slots.map(({ slotId: _id, ...rest }) => rest)
    expect(strip(await part({ stretch: false }))).toEqual(strip(a))
  })

  it('purposes unshuffled: a stretch slot at every fifth place', async () => {
    const built = await part({ stretch: true, shuffle: false })
    expect(built.slots.flatMap((s, i) => (s.stretch ? [i] : []))).toEqual([4, 9])
    expect(built.slots.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('placeStretchSlots puts what is left after the last ordinary slot', () => {
    const slot = (id: string) => ({ slotId: id }) as never
    const out = placeStretchSlots([slot('o1'), slot('o2')], [slot('s1'), slot('s2')], 0.2)
    expect(out.map((s: { slotId: string }) => s.slotId)).toEqual(['o1', 'o2', 's1', 's2'])
  })

  it('a stretch slot that cannot be built becomes a focus slot; the part still builds', async () => {
    planted.failWide = true
    try {
      const built = await part({ stretch: true })
      expect(built.slots).toHaveLength(10)
      expect(built.slots.some((s) => s.stretch)).toBe(false)
      for (const slot of built.slots) expect(slot.problem).toBeDefined()
      expect(built.slots.filter((s) => s.purpose === 'focus').length).toBeGreaterThanOrEqual(2)
      expect(built.slots.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    } finally {
      planted.failWide = false
    }
  })

  it('at size level 2, an ordinary slot that cannot be built wide is built at today’s width', async () => {
    const wide = await part({ stretch: false, digits: 3 })
    for (const slot of wide.slots) {
      expect(slot.constraints).toMatchObject({
        digitRange: { min: 1, max: 3 },
        sampleCandidates: 120,
      })
    }
    planted.failAboveTwo = true
    try {
      const built = await part({ stretch: false, digits: 3 })
      expect(built.slots).toHaveLength(10)
      const today = await (async () => {
        planted.failAboveTwo = false
        return part({ stretch: false })
      })()
      // Each slot is an ordinary 2-digit slot in every way: today's part, but for the ids
      const strip = (p: typeof built) => p.slots.map(({ slotId: _id, ...rest }) => rest)
      expect(strip(built)).toEqual(strip(today))
    } finally {
      planted.failAboveTwo = false
    }
  })
})
