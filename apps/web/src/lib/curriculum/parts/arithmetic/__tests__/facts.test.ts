/**
 * @vitest-environment node
 *
 * Arithmetic's one fact for other kinds (A28.7 `KidFacts`, K7):
 * `widestAnswerDigits`, the digits of the widest answer among its recent
 * counted tries; absent with none, and with no skill turned on.
 */
import { describe, expect, it, vi } from 'vitest'
import { widestAnswerDigitsOf } from '../facts'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({ db: {}, schema: {} }))

const { arithmeticPlanner } = await import('../planner')
type ArithmeticContext = Parameters<NonNullable<typeof arithmeticPlanner.facts>>[0]

const row = (answer: unknown) => ({ problem: { terms: [], answer } })

describe('widestAnswerDigitsOf', () => {
  it('is the digits of the widest answer', () => {
    expect(widestAnswerDigitsOf([row(7), row(1247), row(36)])).toBe(4)
    expect(widestAnswerDigitsOf([row(9)])).toBe(1)
    expect(widestAnswerDigitsOf([row(-45)])).toBe(2)
  })

  it('is absent with no arithmetic try', () => {
    expect(widestAnswerDigitsOf([])).toBeUndefined()
    expect(widestAnswerDigitsOf([{ problem: null }, row('12'), row(Number.NaN)])).toBeUndefined()
  })
})

describe("arithmetic's planner publishes it", () => {
  const ctx = (widestAnswerDigits: number | undefined, noSkills = false) =>
    ({ standing: {}, noSkills, session: null, widestAnswerDigits }) as unknown as ArithmeticContext

  it('as `facts.widestAnswerDigits`', () => {
    expect(arithmeticPlanner.facts?.(ctx(3))).toEqual({ widestAnswerDigits: 3 })
  })

  it('and nothing when it has none', () => {
    expect(arithmeticPlanner.facts?.(ctx(undefined))).toEqual({})
    expect(arithmeticPlanner.facts?.(ctx(undefined, true))).toEqual({})
  })
})
