/**
 * @vitest-environment node
 *
 * Arithmetic's facts for other kinds (A28.7 `KidFacts`, K7, K9):
 * `widestAnswerDigits`, the digits of the widest answer among its recent
 * counted tries; `practisingSkillIds`, the skills in practice;
 * `abacusRods`, the kid's "my abacus" columns, else the account's
 * setting, else 4 (number size N5); and `weakSkillIds`, the weak skills
 * the session targets, or `identifyWeakSkills` in the standing load
 * (counting by CB6.1). Each absent with none, and with no skill turned on.
 */
import { describe, expect, it, vi } from 'vitest'
import { practisingSkillIdsOf, widestAnswerDigitsOf } from '../facts'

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

describe('practisingSkillIdsOf', () => {
  it('is the skills whose practice level is not none, in load order', () => {
    expect(
      practisingSkillIdsOf([
        { skillId: 'basic.+1', practiceLevel: 'visual' },
        { skillId: 'fiveComplements.4=5-1', practiceLevel: 'abacus' },
        { skillId: 'tenComplements.9=10-1', practiceLevel: 'none' },
      ])
    ).toEqual(['basic.+1', 'fiveComplements.4=5-1'])
    expect(practisingSkillIdsOf([])).toEqual([])
  })
})

describe("arithmetic's planner publishes it", () => {
  const ctx = (
    widestAnswerDigits: number | undefined,
    noSkills = false,
    practisingSkillIds?: string[],
    more: { abacusRods?: number; abacusRodsSaved?: boolean; weakSkillIds?: string[] } = {}
  ) =>
    ({
      standing: {},
      noSkills,
      session: null,
      widestAnswerDigits,
      practisingSkillIds,
      ...more,
    }) as unknown as ArithmeticContext

  it('as `facts.widestAnswerDigits`', () => {
    expect(arithmeticPlanner.facts?.(ctx(3))).toEqual({ widestAnswerDigits: 3 })
  })

  it('and nothing when it has none', () => {
    expect(arithmeticPlanner.facts?.(ctx(undefined))).toEqual({})
    expect(arithmeticPlanner.facts?.(ctx(undefined, true))).toEqual({})
    expect(arithmeticPlanner.facts?.(ctx(undefined, true, []))).toEqual({})
  })

  it('and the skills in practice as `facts.practisingSkillIds` (K9)', () => {
    expect(arithmeticPlanner.facts?.(ctx(2, false, ['fiveComplements.4=5-1']))).toEqual({
      widestAnswerDigits: 2,
      practisingSkillIds: ['fiveComplements.4=5-1'],
    })
  })

  it('and the rods as `facts.abacusRods` (number size N5)', () => {
    expect(arithmeticPlanner.facts?.(ctx(undefined, true, undefined, { abacusRods: 4 }))).toEqual({
      abacusRods: 4,
    })
  })

  it('and whether they are saved for the kid as `facts.abacusRodsSaved`, only when they are', () => {
    expect(
      arithmeticPlanner.facts?.(
        ctx(undefined, true, undefined, { abacusRods: 13, abacusRodsSaved: true })
      )
    ).toEqual({ abacusRods: 13, abacusRodsSaved: true })
    expect(
      arithmeticPlanner.facts?.(
        ctx(undefined, true, undefined, { abacusRods: 4, abacusRodsSaved: false })
      )
    ).toEqual({ abacusRods: 4 })
    // Never without the rods
    expect(
      arithmeticPlanner.facts?.(ctx(undefined, true, undefined, { abacusRodsSaved: true }))
    ).toEqual({})
  })

  it('and the weak skills as `facts.weakSkillIds` (counting by CB6.1)', () => {
    expect(
      arithmeticPlanner.facts?.(
        ctx(2, false, ['basic.+1'], { abacusRods: 5, weakSkillIds: ['basic.+1'] })
      )
    ).toEqual({
      widestAnswerDigits: 2,
      practisingSkillIds: ['basic.+1'],
      abacusRods: 5,
      weakSkillIds: ['basic.+1'],
    })
  })

  it('and no weak skills when there are none', () => {
    expect(arithmeticPlanner.facts?.(ctx(2, false, undefined, { weakSkillIds: [] }))).toEqual({
      widestAnswerDigits: 2,
    })
  })

  it("and the explanation's learned skills as `facts.learnedSkillIds` (multiply-divide §4)", () => {
    const ready = new Set(['basic.directAddition', 'basic.heavenBead'])
    const withLearned = (learnedSkillIds?: ReadonlySet<string>) =>
      ({ ...ctx(undefined), learnedSkillIds }) as ArithmeticContext
    expect(arithmeticPlanner.facts?.(withLearned(ready))).toEqual({
      learnedSkillIds: ['basic.directAddition', 'basic.heavenBead'],
    })
    // No skills loaded, or none passes: absent
    expect(arithmeticPlanner.facts?.(withLearned(undefined))).toEqual({})
    expect(arithmeticPlanner.facts?.(withLearned(new Set()))).toEqual({})
  })
})
