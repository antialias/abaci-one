/**
 * Counting by's draw (counting by CB6, T2): allowed chains for a kid with
 * every skill; a kid with only the basic moves gets none of the
 * complements unless the part says it relaxed the filter; a weak skill
 * pulls the chain toward it; the rods are never passed; a kid with nothing
 * usable still gets a part; the item count; and the cue targets' rounding.
 */

import { describe, expect, it } from 'vitest'
import { analyzeStepSkillsMemoized } from '@/utils/problemGenerator'
import { termAt, valueAt } from '../chain'
import type { CountingContent } from '../content'
import { COUNTING_STEPS, countingLevel } from '../levels'
import { countingItemCount, drawCountingContent } from '../plan'
import { ALL_SKILLS, seeded } from './helpers'

const BASIC = ALL_SKILLS.filter((id) => id.startsWith('basic.'))

/** The skills of each addition of the whole chain */
function movesOf(content: CountingContent): string[][] {
  const last = content.items[content.items.length - 1]?.count ?? 0
  return Array.from({ length: last }, (_, i) =>
    analyzeStepSkillsMemoized(valueAt(content, i), termAt(content, i + 1), valueAt(content, i + 1))
  )
}

function valuesOf(content: CountingContent): number[] {
  const last = content.items[content.items.length - 1]?.count ?? 0
  return Array.from({ length: last + 1 }, (_, i) => valueAt(content, i))
}

let ids = 0
const newId = () => `id${++ids}`

describe('the draw', () => {
  it('every level draws an allowed chain for a kid with every skill', () => {
    const random = seeded(1)
    for (let level = 1; level <= COUNTING_STEPS; level++) {
      for (let i = 0; i < 20; i++) {
        const content = drawCountingContent(
          {
            level,
            itemCount: 6,
            secondsPerAddition: 6,
            facts: { practisingSkillIds: ALL_SKILLS, abacusRods: 4 },
          },
          random,
          newId
        )
        expect(content.relaxed, `level ${level}`).toBeUndefined()
        expect(content.level).toBe(level)
        const row = countingLevel(level)
        expect(content.chain.shape).toBe(row.shape)
        expect(content.direction).toBe(row.direction)
        if (content.chain.shape === 'same') expect(row.steps).toContain(content.chain.step)
        expect(content.skills).toEqual([...new Set(movesOf(content).flat())])
      }
    }
  })

  it('a kid with only the basic moves gets no complement at levels 1–2 unless the part is marked relaxed', () => {
    const random = seeded(2)
    let kept = 0
    for (const level of [1, 2]) {
      for (let i = 0; i < 200; i++) {
        const content = drawCountingContent(
          {
            level,
            itemCount: 2,
            secondsPerAddition: 6,
            facts: { practisingSkillIds: BASIC },
          },
          random,
          newId
        )
        if (content.relaxed) continue
        kept++
        for (const move of movesOf(content).flat()) expect(move.startsWith('basic.')).toBe(true)
      }
    }
    // Level 1 counting by 10 from a small start stays inside the basic moves
    expect(kept).toBeGreaterThan(100)
  })

  it('a kid weak on tenComplements.9=10-1 gets a chain that uses it, when the level has one', () => {
    const random = seeded(3)
    for (let i = 0; i < 50; i++) {
      const content = drawCountingContent(
        {
          level: 4,
          itemCount: 3,
          secondsPerAddition: 7,
          facts: { practisingSkillIds: ALL_SKILLS, weakSkillIds: ['tenComplements.9=10-1'] },
        },
        random,
        newId
      )
      expect(movesOf(content).some((m) => m.includes('tenComplements.9=10-1'))).toBe(true)
      expect(content.skills).toContain('tenComplements.9=10-1')
    }
  })

  it('a weak skill the kid does not practise pulls nothing', () => {
    const content = drawCountingContent(
      {
        level: 1,
        itemCount: 2,
        secondsPerAddition: 6,
        facts: { practisingSkillIds: BASIC, weakSkillIds: ['tenComplements.9=10-1'] },
      },
      seeded(4),
      newId
    )
    if (!content.relaxed) expect(content.skills).not.toContain('tenComplements.9=10-1')
  })

  it('no value on the chain reaches 10^rods (rods 1, 2, 3, 4), at every level', () => {
    const random = seeded(5)
    for (const rods of [1, 2, 3, 4]) {
      for (let level = 1; level <= COUNTING_STEPS; level++) {
        for (let i = 0; i < 10; i++) {
          const content = drawCountingContent(
            {
              level,
              itemCount: 12,
              secondsPerAddition: 5,
              facts: { practisingSkillIds: ALL_SKILLS, abacusRods: rods },
            },
            random,
            newId
          )
          expect(content.items.length).toBeGreaterThan(0)
          for (const v of valuesOf(content)) {
            expect(v, `rods ${rods} level ${level}`).toBeGreaterThanOrEqual(0)
            expect(v, `rods ${rods} level ${level}`).toBeLessThan(10 ** rods)
          }
        }
      }
    }
  })

  it('relaxed, never a throw, for a kid with no complement skills at level 4, or with no facts at all', () => {
    const random = seeded(6)
    const basic = drawCountingContent(
      { level: 4, itemCount: 4, secondsPerAddition: 7, facts: { practisingSkillIds: BASIC } },
      random,
      newId
    )
    expect(basic.relaxed).toBe(true)
    expect(basic.items.length).toBe(4)
    const none = drawCountingContent(
      { level: 10, itemCount: 5, secondsPerAddition: 5, facts: {} },
      random,
      newId
    )
    expect(none.relaxed).toBe(true)
    expect(none.items.map((i) => i.count)).toEqual([10, 20, 30, 40, 50])
  })

  it('the running levels: one stretch at 7 and 8, checkpoints of ten at 9 and 10', () => {
    const facts = { practisingSkillIds: ALL_SKILLS }
    const draw = (level: number, itemCount: number) =>
      drawCountingContent({ level, itemCount, secondsPerAddition: 5, facts }, seeded(8), newId)
    expect(draw(7, 5).items.map((i) => [i.count, valueAt(draw(7, 5), i.count)])).toEqual([[10, 55]])
    const down = draw(8, 5)
    expect(down.start).toBe(55)
    expect(down.items.map((i) => valueAt(down, i.count))).toEqual([0])
    expect(draw(9, 12).items.map((i) => i.cue)).toEqual(
      [10, 20, 30, 40].map((n) => ({ cue: 'count', n }))
    )
    const ten = draw(10, 12)
    expect(ten.items.map((i) => valueAt(ten, i.count))).toEqual([
      55, 210, 465, 820, 1275, 1830, 2485, 3240, 4095, 5050,
    ])
  })

  it('a down chain starts in its range and ends at or above 0', () => {
    const random = seeded(9)
    for (const level of [5, 6]) {
      const [lo, hi] = countingLevel(level).start
      for (let i = 0; i < 100; i++) {
        const content = drawCountingContent(
          {
            level,
            itemCount: 4,
            secondsPerAddition: 7,
            facts: { practisingSkillIds: ALL_SKILLS },
          },
          random,
          newId
        )
        expect(content.start).toBeGreaterThanOrEqual(lo)
        expect(content.start).toBeLessThanOrEqual(hi)
        expect(Math.min(...valuesOf(content))).toBeGreaterThanOrEqual(0)
        expect(content.items.length).toBeGreaterThanOrEqual(1)
      }
    }
  })

  it('targets prefer a multiple of 10, then of 5, when one lies in the last addition', () => {
    const random = seeded(10)
    let tens = 0
    for (let i = 0; i < 300; i++) {
      const level = 1 + (i % 6)
      const content = drawCountingContent(
        { level, itemCount: 4, secondsPerAddition: 6, facts: { practisingSkillIds: ALL_SKILLS } },
        random,
        newId
      )
      for (const item of content.items) {
        if (item.cue.cue !== 'pass') throw new Error('a same-step level cues by a target')
        const a = valueAt(content, item.count - 1)
        const b = valueAt(content, item.count)
        const [lo, hi] = content.direction === 'down' ? [b + 1, a] : [a, b - 1]
        const range = Array.from({ length: hi - lo + 1 }, (_, k) => lo + k)
        const t = item.cue.target
        if (range.some((v) => v % 10 === 0)) {
          expect(t % 10).toBe(0)
          tens++
        } else if (range.some((v) => v % 5 === 0)) {
          expect(t % 5).toBe(0)
        }
        expect(range).toContain(t)
      }
    }
    expect(tens).toBeGreaterThan(100)
  })
})

describe('the item count', () => {
  it('as many stretches as the minutes hold, 2 to 12, or the override; never past the level', () => {
    // Level 1: 5 additions × 6 s + 8 = 38 s a stretch
    expect(countingItemCount(1, 3, 6)).toBe(4)
    expect(countingItemCount(1, 0.5, 6)).toBe(2)
    expect(countingItemCount(1, 30, 6)).toBe(12)
    expect(countingItemCount(1, 3, 6, 7)).toBe(7)
    // A running level: one stretch at 7–8, up to four checkpoints at 9, ten at 10
    expect(countingItemCount(7, 10, 5)).toBe(1)
    expect(countingItemCount(8, 10, 5, 3)).toBe(1)
    expect(countingItemCount(9, 10, 5)).toBe(4)
    expect(countingItemCount(10, 3, 5)).toBe(3)
    expect(countingItemCount(10, 30, 5)).toBe(10)
  })
})
