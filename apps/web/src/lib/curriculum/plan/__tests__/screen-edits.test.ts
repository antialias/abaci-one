/**
 * @vitest-environment node
 *
 * The start screen's two edits that are not about minutes (practice-kinds
 * K6b): the game mark after a part, and a part's own settings.
 */

import { describe, expect, it } from 'vitest'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import { setGameAfter, setPartSettings } from '../practice-plan'

const plan: PracticePlan = {
  parts: [
    { kind: 'arithmetic', presentation: 'abacus', share: 10, gameAfter: true },
    { kind: 'arithmetic', presentation: 'linear', share: 5, gameAfter: true },
  ],
}

describe('setGameAfter', () => {
  it("turns one part's game off and on, nothing else", () => {
    const off = setGameAfter(plan, 'arithmetic:abacus', false)
    expect(off.parts.map((p) => p.gameAfter)).toEqual([false, true])
    expect(off.parts.map((p) => p.share)).toEqual([10, 5])
    expect(setGameAfter(off, 'arithmetic:abacus', true)).toEqual(plan)
  })

  it('leaves the plan alone for a key it does not hold', () => {
    expect(setGameAfter(plan, 'arithmetic:visualization', false)).toBe(plan)
  })
})

describe('setPartSettings', () => {
  it("stores the part's settings, nothing else", () => {
    const half = setPartSettings(plan, 'arithmetic:linear', { abacus: 'half' })
    expect(half.parts[1]).toEqual({
      kind: 'arithmetic',
      presentation: 'linear',
      share: 5,
      gameAfter: true,
      settings: { abacus: 'half' },
    })
    expect(half.parts[0]).toBe(plan.parts[0])
  })

  it('leaves the plan alone for a key it does not hold', () => {
    expect(setPartSettings(plan, 'read_abacus:static', { level: 2 })).toBe(plan)
  })
})
