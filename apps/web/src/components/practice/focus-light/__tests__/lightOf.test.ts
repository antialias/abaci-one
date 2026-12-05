import { describe, expect, it } from 'vitest'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import {
  FOCUS_LIGHT,
  type LightTry,
  lightOf,
  lightTriesOf,
  paceOf,
  stallTimeOf,
} from '../lightOf'

const t = (over: Partial<LightTry> = {}): LightTry => ({
  isCorrect: true,
  responseTimeMs: 5_000,
  hadHelp: false,
  presentation: 'abacus',
  ...over,
})
/** Three right tries at 5 s: a pace of mean 5 s, sd 15% of it (750 ms), and level 3 */
const paced = [t(), t(), t()]

describe('lightOf: the table', () => {
  it('starts calm', () => {
    expect(lightOf([]).level).toBe(0)
  })

  it('a right try with no pace yet steps up', () => {
    expect(lightOf([t({ responseTimeMs: 25_000 })]).level).toBe(1)
  })

  it('a right try within mean + 1 sd steps up', () => {
    // 3 right (level 3), a wrong (2), then a right at 5.7 s (mean 5 s + 1 sd 750 ms = 5.75 s)
    expect(lightOf([...paced, t({ isCorrect: false }), t({ responseTimeMs: 5_700 })]).level).toBe(
      3
    )
  })

  it('a right try slower than mean + 1 sd but under the stall time holds', () => {
    expect(lightOf([...paced, t({ isCorrect: false }), t({ responseTimeMs: 6_000 })]).level).toBe(
      2
    )
  })

  it('a wrong try steps down', () => {
    expect(lightOf([...paced, t({ isCorrect: false })]).level).toBe(2)
  })

  it('a right try over the stall time steps down', () => {
    // stall time = clamp(5 s + 2 × 750 ms, 10 s, 120 s) = 10 s
    expect(lightOf([...paced, t({ responseTimeMs: 10_001 })]).level).toBe(2)
    expect(lightOf([...paced, t({ responseTimeMs: 10_000 })]).level).toBe(3)
  })

  it('a wrong try over the stall time steps down once', () => {
    expect(lightOf([...paced, t({ isCorrect: false, responseTimeMs: 60_000 })]).level).toBe(2)
  })

  it('help holds, right or wrong, fast or slow', () => {
    expect(lightOf([t(), t({ hadHelp: true })]).level).toBe(1)
    expect(lightOf([t(), t({ hadHelp: true, isCorrect: false })]).level).toBe(1)
    expect(lightOf([...paced, t({ hadHelp: true, responseTimeMs: 90_000 })]).level).toBe(3)
  })

  it('with no pace yet nothing is slow, and the stall time is 30 s', () => {
    expect(lightOf([t({ responseTimeMs: 29_000 })]).level).toBe(1)
    expect(lightOf([t(), t({ responseTimeMs: 31_000 })]).level).toBe(0)
  })
})

describe('lightOf: the caps', () => {
  it('never above 3', () => {
    expect(lightOf([t(), t(), t(), t(), t(), t()]).level).toBe(3)
  })
  it('never below 0', () => {
    expect(lightOf([t({ isCorrect: false }), t({ isCorrect: false })]).level).toBe(0)
  })
})

describe('lightOf: pace per presentation', () => {
  it('another presentation’s tries do not set this one’s pace', () => {
    // Flash's three fast tries give Flash a pace; abacus still has none, so a
    // 9 s abacus try is not slow (with Flash's pace it would hold)
    const flash = [1, 2, 3].map(() => t({ presentation: 'flash', responseTimeMs: 1_000 }))
    const abacus = t({ responseTimeMs: 9_000 })
    expect(lightOf([...flash, t({ isCorrect: false }), abacus]).level).toBe(3)
    // the same abacus try after abacus tries of its own at 5 s: slower than 5.75 s, holds
    expect(lightOf([...paced, t({ isCorrect: false }), abacus]).level).toBe(2)
  })

  it('the pace of a presentation does not depend on where the others fall', () => {
    const other = t({ presentation: 'flash', responseTimeMs: 50_000, hadHelp: true })
    const a = [t(), t(), t(), t({ isCorrect: false }), t({ responseTimeMs: 6_000 })]
    const b = [t(), other, t(), other, t(), t({ isCorrect: false }), other, t({ responseTimeMs: 6_000 })]
    expect(lightOf(a).level).toBe(lightOf(b).level)
  })

  it('the same tries give the same level twice', () => {
    const tries = [t(), t({ isCorrect: false }), t({ responseTimeMs: 8_000 }), t(), t()]
    expect(lightOf(tries)).toEqual(lightOf([...tries]))
  })
})

describe('pace and stall time', () => {
  it('needs three tries', () => {
    expect(paceOf([1, 2])).toBeNull()
    expect(paceOf([4_000, 5_000, 6_000])).toEqual({ meanMs: 5_000, sdMs: 1_000 })
  })
  it('takes the sd as at least 15% of the mean', () => {
    expect(paceOf([5_000, 5_000, 5_000])?.sdMs).toBe(750)
  })
  it('clamps the stall time to 10–120 s', () => {
    expect(stallTimeOf(null)).toBe(FOCUS_LIGHT.stallNoPaceMs)
    expect(stallTimeOf({ meanMs: 1_000, sdMs: 150 })).toBe(10_000)
    expect(stallTimeOf({ meanMs: 20_000, sdMs: 5_000 })).toBe(30_000)
    expect(stallTimeOf({ meanMs: 100_000, sdMs: 50_000 })).toBe(120_000)
  })
})

describe('lightTriesOf', () => {
  const parts = [
    { partNumber: 1, type: 'abacus', format: 'vertical', useAbacus: true, slots: [] },
  ] as unknown as SessionPart[]
  const r = (over: Partial<SlotResult>): SlotResult =>
    ({
      partNumber: 1,
      isCorrect: true,
      responseTimeMs: 4_000,
      hadHelp: false,
      ...over,
    }) as SlotResult

  it('leaves out practice-only, voided and excluded tries, and uses the saved verdict', () => {
    const tries = lightTriesOf(
      parts,
      [
        r({ tryId: 'a' }),
        r({ tryId: 'b', practiceOnly: true }),
        r({ tryId: 'c', source: 'teacher-excluded' }),
        r({ tryId: 'd', isCorrect: false }),
      ],
      // the screen thought d was right: the saved verdict wins
      [{ ...t({ isCorrect: true }), tryId: 'd' }, { ...t({ isCorrect: false }), tryId: 'e' }]
    )
    expect(tries.map((x) => x.isCorrect)).toEqual([true, false, false])
  })

  it('tests an idle-capped try against its raw time, and keeps the capped time for the pace', () => {
    const capped = r({
      tryId: 'x',
      responseTimeMs: 20_000,
      responseTimeMsRaw: 45_000,
      wasIdleCapped: true,
      capReason: 'idle-exceeded',
    })
    const [saved] = lightTriesOf(parts, [capped])
    expect(saved).toMatchObject({ responseTimeMs: 20_000, stallTestMs: 45_000 })
    // light 1, then the capped try: over the 30 s no-pace stall by its raw time
    expect(lightOf([t({}), saved]).level).toBe(0)
    // the screen's pending copy carries the same fields: the same level before and after the save
    const pending = lightTriesOf(parts, [], [{ ...saved, tryId: 'x' }])
    expect(lightOf([t({}), ...pending]).level).toBe(0)
    // a clock anomaly is not an idle cap: its recorded time is tested
    const [anomaly] = lightTriesOf(parts, [
      r({ responseTimeMs: 0, responseTimeMsRaw: -5, wasIdleCapped: true, capReason: 'clock-anomaly' }),
    ])
    expect(anomaly.stallTestMs).toBeUndefined()
  })
})
