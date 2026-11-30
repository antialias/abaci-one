/**
 * Number size's entry (N3), levels (N1) and settings (N6): pure.
 */

import { describe, expect, it } from 'vitest'
import { canonicalize } from '../../../../plan/practice-plan'
import { parseLinearSettings } from '../../presentations'
import { DEFAULT_SIZE_CONFIG, parseSizeConfig, type SizeHistoryTry, sizeEntry } from '../entry'
import { levelCapForDigits, SIZE_STEPS, sizeDigitsAt, sizeLabel, stretchDigitsAt } from '../levels'
import { parseSizeSettings } from '../settings'

const AT = '2026-10-01T00:00:00.000Z'
const SOLID = new Set(['basic.directAddition', 'basic.heavenBead'])
const FRONTIER = { name: 'Five complements', solidCount: 2, total: 8 } as never

function row(presentation: string, terms: number, isCorrect: boolean): SizeHistoryTry {
  return {
    presentation,
    isCorrect,
    problem: {
      terms: Array.from({ length: terms }, () => 1),
      answer: terms,
      skillsRequired: [],
    },
    kind: 'first',
  } as SizeHistoryTry
}

function rows(presentation: string, count: number, right: number, terms = 5) {
  return Array.from({ length: count }, (_, i) => row(presentation, terms, i < right))
}

const entry = (
  history: SizeHistoryTry[] | null,
  presentation: 'abacus' | 'visualization' | 'linear' = 'abacus',
  config = DEFAULT_SIZE_CONFIG,
  solid: ReadonlySet<string> = SOLID
) => sizeEntry({ presentation, solidSkillIds: solid, frontier: FRONTIER, history, config })

describe('the ladder (N1)', () => {
  it('two steps: 2-digit, then 3-digit numbers; the stretch is one step wider, none at the top', () => {
    expect(SIZE_STEPS).toBe(2)
    expect([sizeDigitsAt(1), sizeDigitsAt(2)]).toEqual([2, 3])
    expect([stretchDigitsAt(1), stretchDigitsAt(2)]).toEqual([3, null])
    expect(sizeLabel(1)).toBe('2-digit numbers')
    expect(sizeLabel(9)).toBe('3-digit numbers')
  })
  it('the cap: the levels whose terms fit', () => {
    expect(levelCapForDigits(3)).toBe(2)
    expect(levelCapForDigits(2)).toBe(1)
    expect(levelCapForDigits(1)).toBe(1)
  })
})

describe('the entry (N3)', () => {
  it('no solid skills: C87, with the frontier’s progress', () => {
    expect(entry(rows('abacus', 10, 10), 'abacus', DEFAULT_SIZE_CONFIG, new Set())).toEqual({
      ready: false,
      code: 'no-solid-skills',
      reason: 'Wider numbers open when Five complements are practiced and mastered. 2 of 8 there.',
      progress: { done: 2, of: 8 },
    })
  })
  it('6 long problems: C88a, 6 of 10', () => {
    expect(entry(rows('abacus', 6, 6))).toEqual({
      ready: false,
      code: 'length',
      reason: 'Wider numbers open once problems of five or more numbers go well. 6 of 10 so far.',
      progress: { done: 6, of: 10 },
    })
  })
  it('10 long problems, 8 right: C88b', () => {
    expect(entry(rows('abacus', 10, 8))).toEqual({
      ready: false,
      code: 'length',
      reason:
        'Wider numbers open once problems of five or more numbers go well. 8 of the last 10 right; 9 needed.',
      progress: { done: 8, of: 9 },
    })
  })
  it('10 long problems, 9 right: ready', () => {
    expect(entry(rows('abacus', 10, 9))).toEqual({ ready: true })
  })
  it('short problems, retries and other presentations do not count', () => {
    const history = [
      ...rows('abacus', 5, 5, 4),
      { ...row('abacus', 5, true), kind: 'retry' } as SizeHistoryTry,
      { ...row('abacus', 5, true), practiceOnly: true } as SizeHistoryTry,
      ...rows('linear', 5, 5),
      ...rows('abacus', 9, 9),
    ]
    expect(entry(history)).toMatchObject({ code: 'length', progress: { done: 9, of: 10 } })
  })
  it('minTerms 0: ready with no long problems', () => {
    expect(entry([], 'abacus', { stretchShare: 0.2, minTerms: 0 })).toEqual({ ready: true })
  })
  it('no history read (the classic mode): not ready, C88c, whatever minTerms', () => {
    const c88c = {
      ready: false,
      code: 'classic-mode',
      reason:
        'Wider numbers come in only when practice is picked from recent answers, and this practice is not.',
      progress: { done: 0, of: 0 },
    }
    expect(entry(null)).toEqual(c88c)
    expect(entry(null, 'abacus', { stretchShare: 0.2, minTerms: 0 })).toEqual(c88c)
  })
  it('per presentation: ready on the abacus, not in the head, from the same history', () => {
    const history = [...rows('abacus', 10, 10), ...rows('visualization', 10, 10, 3)]
    expect(entry(history, 'abacus')).toEqual({ ready: true })
    expect(entry(history, 'visualization')).toMatchObject({ ready: false, code: 'length' })
  })
  it('the flag’s config: defaults for what is absent or out of range', () => {
    expect(parseSizeConfig(null)).toEqual({ stretchShare: 0.2, minTerms: 5 })
    expect(parseSizeConfig({ stretchShare: 0.25, minTerms: 0 })).toEqual({
      stretchShare: 0.25,
      minTerms: 0,
    })
    expect(parseSizeConfig({ stretchShare: 2, minTerms: -1 })).toEqual(DEFAULT_SIZE_CONFIG)
  })
})

describe('the settings (N6)', () => {
  it('parseSizeSettings: a nudge to a level of the ladder, else null; {} is null', () => {
    expect(parseSizeSettings({})).toBeNull()
    expect(parseSizeSettings(null)).toBeNull()
    expect(parseSizeSettings({ level: { level: 2, at: AT } })).toEqual({
      level: { level: 2, at: AT },
    })
    expect(parseSizeSettings({ level: { level: 3, at: AT } })).toBeNull()
    expect(parseSizeSettings({ level: { level: 1, at: 'soon' } })).toBeNull()
  })
  it('Linear keeps its abacus choice and gains the level', () => {
    expect(parseLinearSettings({ abacus: 'half' })).toEqual({ abacus: 'half' })
    expect(parseLinearSettings({ abacus: 'with', level: { level: 2, at: AT } })).toEqual({
      abacus: 'with',
      level: { level: 2, at: AT },
    })
    // A malformed nudge is dropped, the choice kept
    expect(parseLinearSettings({ abacus: 'with', level: { level: 7, at: AT } })).toEqual({
      abacus: 'with',
    })
    expect(parseLinearSettings({ level: { level: 2, at: AT } })).toBeNull()
  })
  it('canonicalize writes no settings on an Abacus or Visualize part without a nudge', () => {
    const { plan } = canonicalize({
      parts: [
        { kind: 'arithmetic', presentation: 'abacus', share: 1, gameAfter: true },
        {
          kind: 'arithmetic',
          presentation: 'visualization',
          share: 1,
          gameAfter: true,
          settings: {},
        },
        {
          kind: 'arithmetic',
          presentation: 'linear',
          share: 1,
          gameAfter: true,
          settings: { abacus: 'automatic', level: { level: 2, at: AT } },
        },
      ],
    })
    expect(plan.parts[0]).not.toHaveProperty('settings')
    expect(plan.parts[1]).not.toHaveProperty('settings')
    expect(plan.parts[2].settings).toEqual({ abacus: 'automatic', level: { level: 2, at: AT } })
    const nudged = canonicalize({
      parts: [
        {
          kind: 'arithmetic',
          presentation: 'abacus',
          share: 1,
          gameAfter: true,
          settings: { level: { level: 2, at: AT } },
        },
      ],
    })
    expect(nudged.plan.parts[0].settings).toEqual({ level: { level: 2, at: AT } })
  })
})
