/**
 * @vitest-environment node
 *
 * Multiply's and Divide's problems from the kid's skills and facts
 * (multiply-divide §6, T7–T9): only allowed bead skills on the product steps
 * (`set`, `clear` and `quotient` are not filtered), never more rods than the
 * kid has, no shaky table line, never the same problem twice running, a
 * brand-new kid's part without complements, never a throw; the same seeded
 * source gives the same items; and the time a 24-item part takes at the two
 * hardest levels, printed (no timing assertion: CI runs under coverage).
 */
import { describe, expect, it } from 'vitest'
import { yieldToRunner } from '@/test/golden-plan-sample'
import { createEmptySkillSet } from '@/types/tutorial'
import {
  clampLevel,
  type DivideItem,
  divideItems,
  type MultiplyItem,
  multiplyItems,
  multiplyShape,
  type ProblemInputs,
  productSteps,
  tableLinesOf,
} from '../generate'
import {
  DIVIDE_LEVELS,
  DIVIDE_NEEDS,
  fit as levelsFit,
  MULTIPLY_LEVELS,
  MULTIPLY_NEEDS,
  multiplySkillFit,
} from '../levels'
import { divideSteps, multiplySteps, rodsOf } from '../steps'

/** A small seeded source (mulberry32) */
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

const counter = () => {
  let n = 0
  return () => `item-${++n}`
}

const ALL_SKILLS = Object.entries(createEmptySkillSet()).flatMap(([category, skills]) =>
  Object.keys(skills).map((skill) => `${category}.${skill}`)
)

const inputs = (over: Partial<ProblemInputs> = {}): ProblemInputs => ({
  level: 1,
  rods: 4,
  learned: new Set(),
  practising: new Set(),
  tableFacts: null,
  count: 24,
  ...over,
})

const workMultiply = (item: MultiplyItem) =>
  multiplySteps(
    item.a,
    item.b,
    rodsOf({ op: 'multiply', multiplicand: item.a, multiplier: item.b })
  )
const workDivide = (item: DivideItem, level: number) =>
  divideSteps(
    item.dividend,
    item.divisor,
    rodsOf({ op: 'divide', dividend: item.dividend, divisor: item.divisor }),
    DIVIDE_LEVELS[level - 1].estimate
  )

const COMPLEMENT =
  /^(fiveComplements|tenComplements|fiveComplementsSub|tenComplementsSub|advanced)\./

describe('multiplyItems (T7)', () => {
  it('a kid with the three addition skills only gets a part at every level, without complements', async () => {
    // set and clear are not filtered: a clear is a subtraction to the bead engine
    for (const { level } of MULTIPLY_LEVELS) {
      const items = multiplyItems(inputs({ level, rods: 5 }), seeded(level), counter())
      expect(items).toHaveLength(24)
      for (const item of items) {
        for (const step of productSteps(workMultiply(item))) {
          for (const skill of step.skills) expect(MULTIPLY_NEEDS).toContain(skill)
        }
      }
      await yieldToRunner()
    }
  })

  it('uses only allowed skills on product steps, and leans to the practising ones', () => {
    const practising = new Set(['tenComplements.8=10-2', 'tenComplements.6=10-4'])
    const learned = new Set([...MULTIPLY_NEEDS, 'fiveComplements.4=5-1', 'fiveComplements.3=5-2'])
    const items = multiplyItems(inputs({ level: 5, learned, practising }), seeded(7), counter())
    const allowed = new Set([...learned, ...practising])
    let aimed = 0
    for (const item of items) {
      for (const step of productSteps(workMultiply(item))) {
        for (const skill of step.skills) expect(allowed).toContain(skill)
        if (step.skills.some((s) => practising.has(s))) aimed++
      }
    }
    expect(aimed).toBeGreaterThan(items.length / 2)
  })

  it('never needs more rods than the kid has, never repeats running, never draws a shaky line', () => {
    const shaky = new Set(['7x8', '8x7', '6x7', '7x6'])
    for (const rods of [3, 4, 5, 9, 17]) {
      for (let level = 1; level <= levelsFit(MULTIPLY_LEVELS, rods); level++) {
        const items = multiplyItems(
          inputs({
            level,
            rods,
            learned: new Set(ALL_SKILLS),
            tableFacts: { known: new Set(), shaky },
          }),
          seeded(rods * 100 + level),
          counter()
        )
        items.forEach((item, i) => {
          expect(
            rodsOf({ op: 'multiply', multiplicand: item.a, multiplier: item.b })
          ).toBeLessThanOrEqual(rods)
          if (i > 0) expect([item.a, item.b]).not.toEqual([items[i - 1].a, items[i - 1].b])
          for (const line of tableLinesOf(workMultiply(item))) expect(shaky.has(line)).toBe(false)
        })
      }
    }
  })

  it('never carries at level 4 (T4), whatever the kid may do', () => {
    const items = multiplyItems(
      inputs({ level: 4, learned: new Set(ALL_SKILLS) }),
      seeded(4),
      counter()
    )
    for (const item of items) {
      for (const step of workMultiply(item).steps) {
        if (step.kind !== 'add') continue
        expect(step.skills.some((s) => s.startsWith('tenComplements.'))).toBe(false)
        expect(step.skills).not.toContain('advanced.cascadingCarry')
      }
    }
  })
})

const carrying = (item: { a: number; b: number }) =>
  workMultiply({ itemId: '', ...item }).steps.some(
    (s) =>
      s.kind === 'add' &&
      s.skills.some((k) => k.startsWith('tenComplements.') || k === 'advanced.cascadingCarry')
  )

describe('Multiply level 5 means carries', () => {
  it('level 4 is the 2 × 1 problems without a carry, level 5 those with one: disjoint, together all', () => {
    const four = multiplyShape(4)
    const five = multiplyShape(5)
    const key = ([a, b]: readonly [number, number]) => `${a}x${b}`
    const fours = new Set(four.map(key))
    for (const pair of five) expect(fours.has(key(pair))).toBe(false)
    for (const [a, b] of four) expect(carrying({ a, b })).toBe(false)
    for (const [a, b] of five) expect(carrying({ a, b })).toBe(true)
    // 81 multiplicands (11–99 but the tens) × 8 multipliers
    expect(four.length + five.length).toBe(81 * 8)
  })

  it('every level-5 item carries, within the allowed skills when it can', () => {
    for (const [learned, practising] of [
      [new Set(ALL_SKILLS), new Set<string>()],
      [new Set<string>(), new Set(ALL_SKILLS.filter((s) => s.startsWith('tenComplements.')))],
    ]) {
      const items = multiplyItems(inputs({ level: 5, learned, practising }), seeded(5), counter())
      const allowed = new Set([...learned, ...practising, ...MULTIPLY_NEEDS])
      for (const item of items) {
        expect(carrying(item)).toBe(true)
        expect(item.relaxed).toBeUndefined()
        for (const step of productSteps(workMultiply(item))) {
          for (const skill of step.skills) expect(allowed).toContain(skill)
        }
      }
    }
  })

  it('without a carrying problem inside the skills, takes any carrying one and marks it relaxed', () => {
    // A ten complement no problem uses: the ladder reaches 5, nothing passes
    const items = multiplyItems(
      inputs({ level: 5, learned: new Set(['tenComplements.none']) }),
      seeded(3),
      counter()
    )
    expect(items).toHaveLength(24)
    for (const item of items) {
      expect(carrying(item)).toBe(true)
      expect(item.relaxed).toBe(true)
    }
  })

  it('multiplySkillFit: 4 without a ten-complement addition skill, else the whole ladder', () => {
    expect(multiplySkillFit([])).toBe(4)
    expect(multiplySkillFit([...MULTIPLY_NEEDS, 'fiveComplements.4=5-1'])).toBe(4)
    expect(multiplySkillFit(['tenComplementsSub.-9=+1-10', 'advanced.cascadingCarry'])).toBe(4)
    expect(multiplySkillFit(['tenComplements.9=10-1'])).toBe(8)
    expect(multiplySkillFit(new Set(ALL_SKILLS))).toBe(8)
  })

  it('a kid without ten complements asking for level 5 or more gets level 4', () => {
    for (const level of [5, 6, 8]) {
      const items = multiplyItems(inputs({ level, rods: 5 }), seeded(level), counter())
      const fours = new Set(multiplyShape(4).map(([a, b]) => `${a}x${b}`))
      for (const item of items) expect(fours.has(`${item.a}x${item.b}`)).toBe(true)
    }
  })
})

describe('the level and the rods (never throws, always fits)', () => {
  it('clampLevel: a non-number is 1, out of range is clamped, no fit is null', () => {
    expect(clampLevel(undefined, 6)).toBe(1)
    expect(clampLevel('3', 6)).toBe(1)
    expect(clampLevel(Number.NaN, 6)).toBe(1)
    expect(clampLevel(0, 6)).toBe(1)
    expect(clampLevel(-2, 6)).toBe(1)
    expect(clampLevel(9, 6)).toBe(6)
    expect(clampLevel(4, 6)).toBe(4)
    expect(clampLevel(4, 0)).toBe(null)
  })

  it('Multiply 7 and Divide 9 at 4 rods come down to what 4 rods hold', () => {
    const learned = new Set(ALL_SKILLS)
    for (const item of multiplyItems(
      inputs({ level: 7, rods: 4, learned }),
      seeded(7),
      counter()
    )) {
      expect(
        rodsOf({ op: 'multiply', multiplicand: item.a, multiplier: item.b })
      ).toBeLessThanOrEqual(4)
    }
    for (const item of divideItems(inputs({ level: 9, rods: 4, learned }), seeded(9), counter())) {
      expect(
        rodsOf({ op: 'divide', dividend: item.dividend, divisor: item.divisor })
      ).toBeLessThanOrEqual(4)
    }
  })

  it('an abacus too narrow for level 1 gets no items', () => {
    for (const rods of [0, 1, 2]) {
      expect(multiplyItems(inputs({ rods, learned: new Set(ALL_SKILLS) }))).toEqual([])
      expect(divideItems(inputs({ rods }))).toEqual([])
    }
  })

  it('rods 1–17 × every level and beyond: no throw, every item fits', async () => {
    const levels: unknown[] = [-1, 0, ...MULTIPLY_LEVELS.map((l) => l.level), 9, 10, 11, 12, 2.5]
    for (let rods = 1; rods <= 17; rods++) {
      for (const level of levels) {
        for (const learned of [new Set<string>(), new Set(ALL_SKILLS)]) {
          const p = inputs({ level: level as number, rods, learned, count: 4 })
          const m = multiplyItems(p, seeded(rods), counter())
          const d = divideItems(p, seeded(rods), counter())
          expect(m).toHaveLength(levelsFit(MULTIPLY_LEVELS, rods) === 0 ? 0 : 4)
          expect(d).toHaveLength(levelsFit(DIVIDE_LEVELS, rods) === 0 ? 0 : 4)
          for (const item of m) {
            expect(
              rodsOf({ op: 'multiply', multiplicand: item.a, multiplier: item.b })
            ).toBeLessThanOrEqual(rods)
          }
          for (const item of d) {
            expect(
              rodsOf({ op: 'divide', dividend: item.dividend, divisor: item.divisor })
            ).toBeLessThanOrEqual(rods)
          }
        }
      }
      await yieldToRunner()
    }
    // A sweep: about 1.5 s on a laptop, over the 5 s default under CI's coverage run
  }, 120_000)
})

describe('divideItems (T7)', () => {
  it('a brand-new kid gets a part at every level, with no complements', async () => {
    for (const { level } of DIVIDE_LEVELS) {
      const items = divideItems(inputs({ level, rods: 5 }), seeded(level), counter())
      expect(items).toHaveLength(24)
      for (const item of items) {
        for (const step of productSteps(workDivide(item, level))) {
          for (const skill of step.skills) {
            expect([...DIVIDE_NEEDS, ...MULTIPLY_NEEDS]).toContain(skill)
            expect(skill).not.toMatch(COMPLEMENT)
          }
        }
      }
      await yieldToRunner()
    }
  })

  it('keeps each level’s revision rule: none to 6, exactly one at 7, at most one at 10', () => {
    for (const level of [6, 7, 10]) {
      const items = divideItems(
        inputs({ level, rods: 5, learned: new Set(ALL_SKILLS) }),
        seeded(level),
        counter()
      )
      for (const item of items) {
        const revisions = workDivide(item, level).steps.filter((s) => s.kind === 'revise').length
        if (level === 6) expect(revisions).toBe(0)
        if (level === 7) expect(revisions).toBe(1)
        if (level === 10) expect(revisions).toBeLessThanOrEqual(1)
      }
    }
  })

  it('never needs more rods than the kid has, never repeats running', () => {
    for (const rods of [3, 4, 5, 17]) {
      for (let level = 1; level <= levelsFit(DIVIDE_LEVELS, rods); level++) {
        const items = divideItems(
          inputs({ level, rods, learned: new Set(ALL_SKILLS) }),
          seeded(rods * 100 + level),
          counter()
        )
        items.forEach((item, i) => {
          expect(
            rodsOf({ op: 'divide', dividend: item.dividend, divisor: item.divisor })
          ).toBeLessThanOrEqual(rods)
          if (i > 0) {
            expect([item.dividend, item.divisor]).not.toEqual([
              items[i - 1].dividend,
              items[i - 1].divisor,
            ])
          }
        })
      }
    }
  })
})

describe('never throws (T7)', () => {
  it('for any level × rods ≥ rodsFor, any facts', async () => {
    const factSets = [
      { learned: new Set<string>(), practising: new Set<string>() },
      { learned: new Set(ALL_SKILLS), practising: new Set(['tenComplementsSub.-7=+3-10']) },
      // Every line shaky: the filter passes nothing; a part is still built
      { learned: new Set(ALL_SKILLS), practising: new Set<string>(), shakyAll: true },
    ]
    const everyLine = new Set<string>()
    for (let a = 2; a <= 9; a++) for (let b = 2; b <= 9; b++) everyLine.add(`${a}x${b}`)
    for (const facts of factSets) {
      const tableFacts = 'shakyAll' in facts ? { known: new Set<string>(), shaky: everyLine } : null
      for (const { level, rodsFor } of MULTIPLY_LEVELS) {
        for (const rods of [rodsFor, 21]) {
          const p = inputs({ level, rods, count: 6, tableFacts, ...facts })
          expect(multiplyItems(p, seeded(level), counter())).toHaveLength(6)
        }
      }
      for (const { level, rodsFor } of DIVIDE_LEVELS) {
        for (const rods of [rodsFor, 21]) {
          const p = inputs({ level, rods, count: 6, tableFacts, ...facts })
          expect(divideItems(p, seeded(level), counter())).toHaveLength(6)
        }
      }
      await yieldToRunner()
    }
    // A sweep too: room for CI's coverage run
  }, 120_000)
})

describe('determinism (T8)', () => {
  it('the same inputs and source give the same items; another source others', () => {
    const p = inputs({ level: 8, rods: 5, learned: new Set(ALL_SKILLS) })
    const pick = (items: MultiplyItem[]) => items.map((i) => [i.a, i.b])
    expect(pick(multiplyItems(p, seeded(1), counter()))).toEqual(
      pick(multiplyItems(p, seeded(1), counter()))
    )
    expect(pick(multiplyItems(p, seeded(1), counter()))).not.toEqual(
      pick(multiplyItems(p, seeded(2), counter()))
    )
    const d = inputs({ level: 10, rods: 5, learned: new Set(ALL_SKILLS) })
    const pickD = (items: DivideItem[]) => items.map((i) => [i.dividend, i.divisor])
    expect(pickD(divideItems(d, seeded(1), counter()))).toEqual(
      pickD(divideItems(d, seeded(1), counter()))
    )
    expect(pickD(divideItems(d, seeded(1), counter()))).not.toEqual(
      pickD(divideItems(d, seeded(2), counter()))
    )
    // The ids are the injected ones
    expect(multiplyItems(p, seeded(1), counter())[0].itemId).toBe('item-1')
  })
})

describe('the budget (T9)', () => {
  it('times a 24-item part at Multiply 8 and at Divide 10 (printed, not asserted)', async () => {
    const learned = new Set(ALL_SKILLS)
    const practising = new Set(['tenComplements.9=10-1', 'tenComplementsSub.-9=+1-10'])
    // Warm up the shapes and the engine's modules
    multiplyItems(inputs({ level: 8, rods: 5, learned, count: 2 }), seeded(99), counter())
    divideItems(inputs({ level: 10, rods: 5, learned, count: 2 }), seeded(99), counter())
    const times: Record<string, number[]> = { 'Multiply 8': [], 'Divide 10': [] }
    for (let run = 0; run < 5; run++) {
      let t = performance.now()
      multiplyItems(inputs({ level: 8, rods: 5, learned, practising }), seeded(run), counter())
      times['Multiply 8'].push(performance.now() - t)
      await yieldToRunner()
      t = performance.now()
      divideItems(inputs({ level: 10, rods: 5, learned, practising }), seeded(run), counter())
      times['Divide 10'].push(performance.now() - t)
      await yieldToRunner()
    }
    for (const [name, ms] of Object.entries(times)) {
      const sorted = [...ms].sort((a, b) => a - b)
      console.log(
        `[T9] 24-item part at ${name}: median ${sorted[2].toFixed(1)} ms, max ${sorted[4].toFixed(1)} ms (room: 400 ms)`
      )
    }
  })
})
