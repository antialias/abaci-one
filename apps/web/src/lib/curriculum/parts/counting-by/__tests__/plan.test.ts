/**
 * Counting by's draw (counting by CB6, T2, amended 2026-11-30): allowed
 * runs for a kid with every skill; a kid with only the basic moves gets
 * none of the complements unless the part says it relaxed the filter (at
 * level 1, by 2s and 5s, it always does: A39); every part holds the stretches wanted, in as
 * many runs as it takes, each run other than the last where the level has
 * more than one; a weak skill pulls the run toward it, one the kid does not
 * practise changes nothing; the rods are never passed; a kid with nothing
 * usable still gets a part; the item count; and the cue targets' rounding.
 */

import { describe, expect, it } from 'vitest'
import { analyzeStepSkillsMemoized } from '@/utils/problemGenerator'
import { termAt, valueAt } from '../chain'
import type { CountingContent, CountingItem } from '../content'
import { COUNTING_STEPS, countingLevel } from '../levels'
import { countingItemCount, drawCountingContent } from '../plan'
import { countingPlacement } from '../planner'
import { yieldToRunner } from '@/test/golden-plan-sample'
import { ALL_SKILLS, seeded } from './helpers'

const BASIC = ALL_SKILLS.filter((id) => id.startsWith('basic.'))

/** The items of each run, in order */
function itemsByRun(content: CountingContent): CountingItem[][] {
  return content.runs.map((_, r) => content.items.filter((i) => i.run === r))
}

/** The skills of each addition of a run */
function movesOfRun(content: CountingContent, r: number): string[][] {
  const run = content.runs[r]
  const items = itemsByRun(content)[r]
  const last = items[items.length - 1]?.count ?? 0
  return Array.from({ length: last }, (_, i) =>
    analyzeStepSkillsMemoized(valueAt(run, i), termAt(run, i + 1), valueAt(run, i + 1))
  )
}

/** The skills of each addition of every run */
const movesOf = (content: CountingContent): string[][] =>
  content.runs.flatMap((_, r) => movesOfRun(content, r))

/** Every value on every run */
function valuesOf(content: CountingContent): number[] {
  return content.runs.flatMap((run, r) => {
    const items = itemsByRun(content)[r]
    const last = items[items.length - 1]?.count ?? 0
    return Array.from({ length: last + 1 }, (_, i) => valueAt(run, i))
  })
}

/** The value an item's check-in asks for */
const expectedOf = (content: CountingContent, item: CountingItem): number =>
  valueAt(content.runs[item.run], item.count)

let ids = 0
const newId = () => `id${++ids}`

describe('the draw', () => {
  it('every level draws allowed runs for a kid with every skill', () => {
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
        expect(content.items).toHaveLength(6)
        const row = countingLevel(level)
        content.runs.forEach((run, r) => {
          expect(run.chain.shape).toBe(row.shape)
          expect(run.direction).toBe(row.direction)
          if (run.chain.shape === 'same') expect(row.steps).toContain(run.chain.step)
          expect(run.skills).toEqual([...new Set(movesOfRun(content, r).flat())])
        })
      }
    }
  })

  it('a kid with only the basic moves gets no complement at levels 1–2 unless the part is marked relaxed', () => {
    const random = seeded(2)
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
        for (const move of movesOf(content).flat()) expect(move.startsWith('basic.')).toBe(true)
      }
    }
  })

  it("a relaxed part is gentle: one stretch a run, starts in the level's range, at most two moves outside her skills a stretch (review F3)", () => {
    const random = seeded(31)
    const row = countingLevel(1)
    const basic = new Set(BASIC)
    let worst = 0
    for (let i = 0; i < 200; i++) {
      const itemCount = 2 + (i % 11)
      const content = drawCountingContent(
        { level: 1, itemCount, secondsPerAddition: 6, facts: { practisingSkillIds: BASIC } },
        random,
        newId
      )
      expect(content.relaxed).toBe(true)
      expect(content.items).toHaveLength(itemCount)
      for (const [r, items] of itemsByRun(content).entries()) {
        expect(items, `run ${r}`).toHaveLength(1)
        const run = content.runs[r]
        expect(run.start).toBeGreaterThanOrEqual(row.start[0])
        expect(run.start).toBeLessThanOrEqual(row.start[1])
        const outside = movesOfRun(content, r).filter((m) => m.some((id) => !basic.has(id)))
        worst = Math.max(worst, outside.length)
      }
    }
    expect(worst).toBeLessThanOrEqual(2)
  })

  it('level 1 (by 2s and 5s) needs the five complements: the basic moves alone are relaxed, with them almost never (A39)', () => {
    const random = seeded(12)
    const withFives = [...BASIC, ...ALL_SKILLS.filter((id) => id.startsWith('fiveComplements.'))]
    let relaxed = 0
    for (let i = 0; i < 200; i++) {
      const itemCount = 2 + (i % 11)
      const basic = drawCountingContent(
        { level: 1, itemCount, secondsPerAddition: 6, facts: { practisingSkillIds: BASIC } },
        random,
        newId
      )
      expect(basic.relaxed).toBe(true)
      expect(basic.items).toHaveLength(itemCount)
      const fives = drawCountingContent(
        { level: 1, itemCount, secondsPerAddition: 6, facts: { practisingSkillIds: withFives } },
        random,
        newId
      )
      expect(fives.items).toHaveLength(itemCount)
      for (const item of fives.items) expect(item.count - item.from).toBeGreaterThanOrEqual(3)
      // A run by 2 must start at 3 or below to fit three additions under 10:
      // of 24 candidates, now and then none does
      if (fives.relaxed) {
        relaxed++
        continue
      }
      for (const move of movesOf(fives).flat()) {
        expect(move.startsWith('basic.') || move.startsWith('fiveComplements.')).toBe(true)
      }
    }
    expect(relaxed).toBeLessThan(5)
  })

  it('holds exactly the stretches wanted, at every level, for a basic, an every-skill and a factless kid', async () => {
    const kids = {
      basic: { practisingSkillIds: BASIC },
      every: { practisingSkillIds: ALL_SKILLS },
      none: {},
    }
    const random = seeded(13)
    for (const [name, facts] of Object.entries(kids)) {
      for (let level = 1; level <= COUNTING_STEPS; level++) {
        await yieldToRunner()
        for (const minutes of [1, 3, 6, 10]) {
          for (const pace of [3, 6, 15]) {
            const itemCount = countingItemCount(level, minutes, pace)
            const content = drawCountingContent(
              { level, itemCount, secondsPerAddition: pace, facts },
              random,
              newId
            )
            expect(content.items, `${name} level ${level}`).toHaveLength(itemCount)
            // Runs in order, none empty; each stretch from the last one's count in its run
            const byRun = itemsByRun(content)
            expect(byRun.every((items) => items.length > 0)).toBe(true)
            expect(byRun.flat()).toEqual(content.items)
            for (const items of byRun) {
              items.forEach((item, k) => expect(item.from).toBe(k === 0 ? 0 : items[k - 1].count))
            }
          }
        }
      }
    }
  })

  it('a new run differs from the last in start and step where the level has more than one run', async () => {
    const random = seeded(14)
    let pairs = 0
    let both = 0
    for (let level = 1; level <= COUNTING_STEPS; level++) {
      await yieldToRunner()
      for (let i = 0; i < 50; i++) {
        const content = drawCountingContent(
          {
            level,
            itemCount: 12,
            secondsPerAddition: 6,
            facts: { practisingSkillIds: ALL_SKILLS },
          },
          random,
          newId
        )
        for (let r = 1; r < content.runs.length; r++) {
          const [a, b] = [content.runs[r - 1], content.runs[r]]
          if (countingLevel(level).shape === 'running') {
            // Levels 6–9 have one run each: it repeats (a shorter last run uses fewer skills)
            expect({ ...b, skills: [] }).toEqual({ ...a, skills: [] })
            continue
          }
          pairs++
          const stepOf = (run: typeof a) => (run.chain.shape === 'same' ? run.chain.step : 0)
          expect(a.start !== b.start || stepOf(a) !== stepOf(b)).toBe(true)
          if (a.start !== b.start && stepOf(a) !== stepOf(b)) both++
        }
      }
    }
    // Down levels end runs at 0, so they hold several
    expect(pairs).toBeGreaterThan(100)
    expect(both / pairs).toBeGreaterThan(0.9)
  })

  it('a kid weak on tenComplements.9=10-1 gets a chain that uses it, when the level has one', () => {
    const random = seeded(3)
    for (let i = 0; i < 50; i++) {
      const content = drawCountingContent(
        {
          level: 3,
          itemCount: 3,
          secondsPerAddition: 7,
          facts: { practisingSkillIds: ALL_SKILLS, weakSkillIds: ['tenComplements.9=10-1'] },
        },
        random,
        newId
      )
      expect(movesOf(content).some((m) => m.includes('tenComplements.9=10-1'))).toBe(true)
      expect(content.runs.flatMap((r) => r.skills)).toContain('tenComplements.9=10-1')
    }
  })

  it('a weak skill the kid does not practise changes neither the score nor the order: the same draw', () => {
    for (let seed = 0; seed < 20; seed++) {
      for (const level of [1, 2, 4]) {
        const draw = (weakSkillIds?: string[]) => {
          let n = 0
          return drawCountingContent(
            {
              level,
              itemCount: 6,
              secondsPerAddition: 6,
              facts: { practisingSkillIds: BASIC, weakSkillIds },
            },
            seeded(seed),
            () => `w${++n}`
          )
        }
        expect(draw(['tenComplements.9=10-1'])).toEqual(draw())
      }
    }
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

  it('relaxed, never a throw, for a kid with no complement skills at level 3, or with no facts at all', () => {
    const random = seeded(6)
    const basic = drawCountingContent(
      { level: 3, itemCount: 4, secondsPerAddition: 7, facts: { practisingSkillIds: BASIC } },
      random,
      newId
    )
    expect(basic.relaxed).toBe(true)
    expect(basic.items).toHaveLength(4)
    const none = drawCountingContent(
      { level: 9, itemCount: 5, secondsPerAddition: 5, facts: {} },
      random,
      newId
    )
    expect(none.relaxed).toBe(true)
    // Relaxed, every run is one stretch, fresh from its start (review F3)
    expect(none.items.map((i) => [i.from, i.count])).toEqual([0, 1, 2, 3, 4].map(() => [0, 10]))
    expect(none.runs).toHaveLength(5)
  })

  it('the running levels: 6 and 7 repeat their one stretch, 8 restarts after four checkpoints, 9 after ten', () => {
    const facts = { practisingSkillIds: ALL_SKILLS }
    const draw = (level: number, itemCount: number) =>
      drawCountingContent({ level, itemCount, secondsPerAddition: 5, facts }, seeded(8), newId)
    const seven = draw(6, 5)
    expect(seven.runs).toHaveLength(5)
    expect(seven.items.map((i) => [i.run, i.from, i.count, expectedOf(seven, i)])).toEqual(
      [0, 1, 2, 3, 4].map((r) => [r, 0, 10, 55])
    )
    const down = draw(7, 3)
    expect(down.runs.map((r) => r.start)).toEqual([55, 55, 55])
    expect(down.items.map((i) => expectedOf(down, i))).toEqual([0, 0, 0])
    const nine = draw(8, 6)
    expect(nine.items.map((i) => [i.run, i.cue])).toEqual(
      [
        [0, 10],
        [0, 20],
        [0, 30],
        [0, 40],
        [1, 10],
        [1, 20],
      ].map(([run, n]) => [run, { cue: 'count', n }])
    )
    const ten = draw(9, 12)
    expect(ten.items.map((i) => expectedOf(ten, i))).toEqual([
      55, 210, 465, 820, 1275, 1830, 2485, 3240, 4095, 5050, 55, 210,
    ])
  })

  it('a down run starts in its range and ends at or above 0', () => {
    const random = seeded(9)
    for (const level of [4, 5]) {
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
        for (const run of content.runs) {
          expect(run.start).toBeGreaterThanOrEqual(lo)
          expect(run.start).toBeLessThanOrEqual(hi)
        }
        expect(Math.min(...valuesOf(content))).toBeGreaterThanOrEqual(0)
        expect(content.items).toHaveLength(4)
      }
    }
  })

  it('targets prefer a multiple of 10, then of 5, when one lies in the last addition', () => {
    const random = seeded(10)
    let tens = 0
    for (let i = 0; i < 300; i++) {
      const level = 1 + (i % 5)
      const content = drawCountingContent(
        { level, itemCount: 4, secondsPerAddition: 6, facts: { practisingSkillIds: ALL_SKILLS } },
        random,
        newId
      )
      for (const item of content.items) {
        if (item.cue.cue !== 'pass') throw new Error('a same-step level cues by a target')
        const run = content.runs[item.run]
        const a = valueAt(run, item.count - 1)
        const b = valueAt(run, item.count)
        const [lo, hi] = run.direction === 'down' ? [b + 1, a] : [a, b - 1]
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
  it('as many stretches as the minutes hold, 2 to 12, or the override, at every level', () => {
    // Level 1: 3.5 additions × 6 s + 8 = 29 s a stretch
    expect(countingItemCount(1, 3, 6)).toBe(6)
    expect(countingItemCount(1, 0.5, 6)).toBe(2)
    expect(countingItemCount(1, 30, 6)).toBe(12)
    expect(countingItemCount(1, 3, 6, 7)).toBe(7)
    // A running level: 10 additions × 5 s + 8 = 58 s a stretch, in as many runs as it takes
    expect(countingItemCount(6, 10, 5)).toBe(10)
    expect(countingItemCount(7, 10, 5, 3)).toBe(3)
    expect(countingItemCount(9, 3, 5)).toBe(3)
    expect(countingItemCount(9, 30, 5)).toBe(12)
    expect(countingItemCount(1, Number.NaN, 6)).toBe(2)
  })

  it('a level that is not a number reads as level 1, and the draw does not throw on it', () => {
    for (const level of [Number.NaN, undefined, '3', null, Number.POSITIVE_INFINITY]) {
      expect(countingLevel(level)).toBe(countingLevel(1))
      const content = drawCountingContent(
        {
          level: level as unknown as number,
          itemCount: 3,
          secondsPerAddition: 6,
          facts: { practisingSkillIds: ALL_SKILLS },
        },
        seeded(15),
        newId
      )
      expect(content.level).toBe(1)
      expect(content.items).toHaveLength(3)
    }
    expect(countingLevel(0).level).toBe(1)
    expect(countingLevel(4.4).level).toBe(4)
    expect(countingLevel(99).level).toBe(9)
  })
})

describe('where a kid with no history starts (A39: the same rung by content)', () => {
  const rungOf = (skills: string[] | undefined) => countingLevel(countingPlacement(skills)).label
  it('a ten complement in practice: "By 3s and 4s", as before A39; else the first rung, "By 2s and 5s"', () => {
    expect(rungOf(['basic.directAddition', 'fiveComplements.4=5-1', 'tenComplements.9=10-1'])).toBe(
      'By 3s and 4s'
    )
    expect(rungOf(['basic.directAddition', 'fiveComplements.4=5-1'])).toBe('By 2s and 5s')
    expect(rungOf(['basic.directAddition'])).toBe('By 2s and 5s')
    expect(rungOf(undefined)).toBe('By 2s and 5s')
    // Never below the first rung, never past the ladder
    for (const skills of [[], ALL_SKILLS, BASIC]) {
      const level = countingPlacement(skills)
      expect(level).toBeGreaterThanOrEqual(1)
      expect(level).toBeLessThanOrEqual(COUNTING_STEPS)
    }
  })
})
