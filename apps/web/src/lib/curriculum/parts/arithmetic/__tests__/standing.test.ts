import { describe, expect, it } from 'vitest'
import { arithmeticStanding, resolveEnabledPartTypes } from '../standing'

const ALL = { abacus: true, visualization: true, linear: true }

describe('resolveEnabledPartTypes', () => {
  it('keeps every requested part when the gates pass', () => {
    const r = resolveEnabledPartTypes({
      partsToInclude: ALL,
      hasVisualSkills: true,
      linearReadinessEnabled: true,
      linearReadyCount: 3,
      linearReadyBeforeVetoCount: 3,
    })
    expect(r.enabledPartTypes).toEqual(['abacus', 'visualization', 'linear'])
    expect(r.skippedParts).toEqual([])
  })

  it('reports linear as not-ready when nothing has graduated (flag on)', () => {
    const r = resolveEnabledPartTypes({
      partsToInclude: ALL,
      hasVisualSkills: true,
      linearReadinessEnabled: true,
      linearReadyCount: 0,
      linearReadyBeforeVetoCount: 0,
    })
    expect(r.enabledPartTypes).toEqual(['abacus', 'visualization'])
    expect(r.skippedParts).toEqual([{ type: 'linear', reason: 'not-ready' }])
  })

  it('reports linear as vetoed when skills graduated but every category is held off', () => {
    const r = resolveEnabledPartTypes({
      partsToInclude: ALL,
      hasVisualSkills: true,
      linearReadinessEnabled: true,
      linearReadyCount: 0,
      linearReadyBeforeVetoCount: 4,
    })
    expect(r.skippedParts).toEqual([{ type: 'linear', reason: 'vetoed' }])
  })

  it('flag off: linear rides the visual coupling and is skipped for lack of visual skills', () => {
    const r = resolveEnabledPartTypes({
      partsToInclude: ALL,
      hasVisualSkills: false,
      linearReadinessEnabled: false,
      linearReadyCount: 0,
      linearReadyBeforeVetoCount: 0,
    })
    expect(r.enabledPartTypes).toEqual(['abacus'])
    expect(r.skippedParts).toEqual([
      { type: 'visualization', reason: 'no-visual-skills' },
      { type: 'linear', reason: 'no-visual-skills' },
    ])
  })

  it('never reports a part the caller did not ask for', () => {
    const r = resolveEnabledPartTypes({
      partsToInclude: { abacus: true, visualization: false, linear: false },
      hasVisualSkills: false,
      linearReadinessEnabled: true,
      linearReadyCount: 0,
      linearReadyBeforeVetoCount: 0,
    })
    expect(r.enabledPartTypes).toEqual(['abacus'])
    expect(r.skippedParts).toEqual([])
  })
})

const BASE = {
  hasVisualSkills: true,
  linearReadinessEnabled: true,
  linearReadyCount: 0,
  linearReadyBeforeVetoCount: 0,
}

describe('arithmeticStanding (A28.5)', () => {
  it('abacus is always ready', () => {
    expect(arithmeticStanding({ ...BASE, hasVisualSkills: false }, 'abacus')).toEqual({
      state: 'ready',
    })
  })

  it('visualization without visual skills is not-yet with the C40 sentence', () => {
    expect(arithmeticStanding({ ...BASE, hasVisualSkills: false }, 'visualization')).toEqual({
      state: 'not-yet',
      code: 'no-visual-skills',
      reason: 'no skill is marked ready for it yet.',
    })
  })

  it('linear at the frontier carries its progress and LinearLockNote’s words', () => {
    expect(
      arithmeticStanding(
        { ...BASE, frontier: { name: 'Basic Skills', solidCount: 1, total: 6 } },
        'linear'
      )
    ).toEqual({
      state: 'not-yet',
      code: 'not-ready',
      reason: 'opens when Basic Skills are practiced and mastered. 1 of 6 there.',
      progress: { done: 1, of: 6 },
    })
  })

  it('linear vetoed names the categories', () => {
    expect(
      arithmeticStanding(
        {
          ...BASE,
          linearReadyBeforeVetoCount: 3,
          vetoedCategoryNames: ['Basic Skills', 'Five Complements'],
        },
        'linear'
      )
    ).toEqual({
      state: 'not-yet',
      code: 'vetoed',
      reason: "you said 'not yet' for Basic Skills and Five Complements.",
    })
  })

  it('linear with the flag off rides the visual coupling (C43 = C40)', () => {
    const off = { ...BASE, linearReadinessEnabled: false }
    expect(arithmeticStanding(off, 'linear')).toEqual({ state: 'ready' })
    expect(arithmeticStanding({ ...off, hasVisualSkills: false }, 'linear')).toEqual({
      state: 'not-yet',
      code: 'no-visual-skills',
      reason: 'no skill is marked ready for it yet.',
    })
  })

  it('linear ready after vetoes is ready', () => {
    expect(arithmeticStanding({ ...BASE, linearReadyCount: 2 }, 'linear')).toEqual({
      state: 'ready',
    })
  })
})
