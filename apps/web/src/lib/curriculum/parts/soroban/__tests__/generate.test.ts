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
  type DivideItem,
  divideItems,
  type MultiplyItem,
  multiplyItems,
  type ProblemInputs,
  productSteps,
  tableLinesOf,
} from '../generate'
import { DIVIDE_LEVELS, DIVIDE_NEEDS, fit, MULTIPLY_LEVELS, MULTIPLY_NEEDS } from '../levels'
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
  solid: new Set(),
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
    const solid = new Set([...MULTIPLY_NEEDS, 'fiveComplements.4=5-1', 'fiveComplements.3=5-2'])
    const items = multiplyItems(inputs({ level: 5, solid, practising }), seeded(7), counter())
    const allowed = new Set([...solid, ...practising])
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
      for (let level = 1; level <= fit(MULTIPLY_LEVELS, rods); level++) {
        const items = multiplyItems(
          inputs({
            level,
            rods,
            solid: new Set(ALL_SKILLS),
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
      inputs({ level: 4, solid: new Set(ALL_SKILLS) }),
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
        inputs({ level, rods: 5, solid: new Set(ALL_SKILLS) }),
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
      for (let level = 1; level <= fit(DIVIDE_LEVELS, rods); level++) {
        const items = divideItems(
          inputs({ level, rods, solid: new Set(ALL_SKILLS) }),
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
      { solid: new Set<string>(), practising: new Set<string>() },
      { solid: new Set(ALL_SKILLS), practising: new Set(['tenComplementsSub.-7=+3-10']) },
      // Every line shaky: the filter passes nothing; a part is still built
      { solid: new Set(ALL_SKILLS), practising: new Set<string>(), shakyAll: true },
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
  })
})

describe('determinism (T8)', () => {
  it('the same inputs and source give the same items; another source others', () => {
    const p = inputs({ level: 8, rods: 5, solid: new Set(ALL_SKILLS) })
    const pick = (items: MultiplyItem[]) => items.map((i) => [i.a, i.b])
    expect(pick(multiplyItems(p, seeded(1), counter()))).toEqual(
      pick(multiplyItems(p, seeded(1), counter()))
    )
    expect(pick(multiplyItems(p, seeded(1), counter()))).not.toEqual(
      pick(multiplyItems(p, seeded(2), counter()))
    )
    const d = inputs({ level: 10, rods: 5, solid: new Set(ALL_SKILLS) })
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
    const solid = new Set(ALL_SKILLS)
    const practising = new Set(['tenComplements.9=10-1', 'tenComplementsSub.-9=+1-10'])
    // Warm up the shapes and the engine's modules
    multiplyItems(inputs({ level: 8, rods: 5, solid, count: 2 }), seeded(99), counter())
    divideItems(inputs({ level: 10, rods: 5, solid, count: 2 }), seeded(99), counter())
    const times: Record<string, number[]> = { 'Multiply 8': [], 'Divide 10': [] }
    for (let run = 0; run < 5; run++) {
      let t = performance.now()
      multiplyItems(inputs({ level: 8, rods: 5, solid, practising }), seeded(run), counter())
      times['Multiply 8'].push(performance.now() - t)
      await yieldToRunner()
      t = performance.now()
      divideItems(inputs({ level: 10, rods: 5, solid, practising }), seeded(run), counter())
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
