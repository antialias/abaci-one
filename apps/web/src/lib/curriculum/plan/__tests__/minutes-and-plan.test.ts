/**
 * @vitest-environment node
 *
 * The plan's pure parts (practice-kinds A28.2, A28.3): minutes with the
 * floor, canonical order, the legacy bodies and the screen's edits.
 */

import { describe, expect, it } from 'vitest'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import { allotMinutes, displayMinutes, FLOOR_MINUTES } from '../minutes'
import {
  addPart,
  addPartMinutes,
  canMoveMinute,
  canonicalize,
  moveMinute,
  planFromLegacy,
  planFromWeights,
  removePart,
  settingsOf,
  weightsFromPlan,
} from '../practice-plan'

const A = 'arithmetic'
const part = (presentation: string, share: number, extra: Record<string, unknown> = {}) => ({
  kind: A,
  presentation,
  share,
  gameAfter: true,
  ...extra,
})
const parts = (...shares: [string, number][]) => shares.map(([key, share]) => ({ key, share }))

describe('allotMinutes', () => {
  it('divides first: 10 × (2/3), never 10 × 2 / 3', () => {
    const { running } = allotMinutes(parts(['a', 2], ['b', 1]), 10)
    expect(running[0].minutes).toBe(10 * (2 / 3))
    expect(running[1].minutes).toBe(10 * (1 / 3))
    expect(running[0].fraction).toBe(2 / 3)
  })

  it('a part exactly at the floor runs (a fifth of 10 minutes)', () => {
    const { running, satOut } = allotMinutes(parts(['a', 4], ['b', 1]), 10)
    expect(satOut).toEqual([])
    expect(running.map((r) => r.key)).toEqual(['a', 'b'])
  })

  it('the smallest under the floor sits out first, then the split is redone', () => {
    const { running, satOut } = allotMinutes(parts(['a', 1], ['b', 1], ['c', 1]), 5)
    // 5/3 each: all under 2. Ties go to the later part, then 2.5 each runs
    expect(satOut).toEqual([{ key: 'c', reason: 'too-short' }])
    expect(running.map((r) => [r.key, r.minutes])).toEqual([
      ['a', 2.5],
      ['b', 2.5],
    ])
  })

  it('one part never sits out; floor 0 keeps every part', () => {
    expect(allotMinutes(parts(['a', 1]), 1).running).toHaveLength(1)
    expect(allotMinutes(parts(['a', 1], ['b', 9]), 2, 0).satOut).toEqual([])
    expect(allotMinutes(parts(['a', 1], ['b', 9]), 2).satOut).toEqual([
      { key: 'a', reason: 'too-short' },
    ])
  })

  it('shows rounded minutes', () => {
    expect(displayMinutes(10 / 3)).toBe(3)
    expect(displayMinutes(2.5)).toBe(3)
    expect(FLOOR_MINUTES).toBe(2)
  })
})

describe('canonicalize', () => {
  it('sorts by family, kind, then presentation; drops unknown, repeated, bad shares and off kinds', () => {
    const { plan, dropped } = canonicalize(
      {
        parts: [
          part('linear', 1),
          part('nope', 1),
          part('abacus', 2, { gameAfter: undefined }),
          part('linear', 3),
          part('visualization', 0),
        ],
      },
      () => true
    )
    expect(plan.parts.map((p) => [p.presentation, p.share, p.gameAfter])).toEqual([
      ['abacus', 2, true],
      ['linear', 1, true],
    ])
    expect(dropped).toEqual([
      { key: 'arithmetic:nope', reason: 'unknown' },
      { key: 'arithmetic:linear', reason: 'unknown', detail: 'repeated' },
      { key: 'arithmetic:visualization', reason: 'unknown', detail: 'share' },
    ])
    expect(canonicalize({ parts: [part('abacus', 1)] }, () => false).dropped).toEqual([
      { key: 'arithmetic:abacus', reason: 'off' },
    ])
  })

  it("keeps linear's settings it accepts, drops what it refuses (its defaults then apply)", () => {
    const { plan } = canonicalize({
      parts: [
        part('linear', 1, { settings: { abacus: 'half' } }),
        part('abacus', 1, { settings: 1 }),
      ],
    })
    expect(plan.parts.find((p) => p.presentation === 'linear')?.settings).toEqual({
      abacus: 'half',
    })
    const refused = canonicalize({ parts: [part('linear', 1, { settings: { abacus: 'x' } })] })
    expect(refused.plan.parts[0].settings).toBeUndefined()
    expect(settingsOf(refused.plan.parts[0])).toEqual({ abacus: 'automatic' })
  })
})

describe('the legacy bodies', () => {
  it("planFromWeights: today's weights, zero is out", () => {
    expect(planFromWeights({ abacus: 2, visualization: 1, linear: 0 })).toEqual({
      parts: [part('abacus', 2), part('visualization', 1)],
    })
    expect(weightsFromPlan({ parts: [part('linear', 3)] })).toEqual({
      abacus: 0,
      visualization: 0,
      linear: 3,
    })
  })

  it('planFromLegacy: none sent = all three; a key left out is off', () => {
    const w = { abacus: 0.5, visualization: 0.3, linear: 0.2 }
    expect(planFromLegacy(undefined, w).parts.map((p) => p.presentation)).toEqual([
      'abacus',
      'visualization',
      'linear',
    ])
    expect(planFromLegacy({ visualization: true }, w)).toEqual({
      parts: [part('visualization', 0.3)],
    })
  })
})

describe("the screen's edits, in minutes", () => {
  const plan: PracticePlan = { parts: [part('abacus', 2), part('visualization', 1)] }

  it('moves a minute from the longest other part, never under the floor', () => {
    const moved = moveMinute(plan, 'arithmetic:visualization', 1, 9)
    expect(moved.parts.map((p) => p.share)).toEqual([5, 4])
    const small: PracticePlan = { parts: [part('abacus', 2), part('visualization', 2)] }
    expect(canMoveMinute(small, 'arithmetic:visualization', 1, 4)).toBe(false)
    expect(moveMinute(small, 'arithmetic:visualization', 1, 4)).toBe(small)
  })

  it('adds a part from the longest one, at most its starting minutes', () => {
    expect(addPartMinutes(plan, 5, 9)).toBe(4)
    const added = addPart(plan, { kind: A, presentation: 'linear' }, 5, 9)
    expect(added.parts.map((p) => [p.presentation, p.share, p.gameAfter])).toEqual([
      ['abacus', 2, true],
      ['visualization', 3, true],
      ['linear', 4, true],
    ])
  })

  it('adds always: with no minutes to give, the new part takes nothing and sits out until the length allows it', () => {
    const tight: PracticePlan = { parts: [part('abacus', 3), part('visualization', 2)] }
    expect(addPartMinutes(tight, 2, 5)).toBeLessThan(FLOOR_MINUTES)
    const added = addPart(tight, { kind: 'flash', presentation: 'flash' }, 2, 5)
    expect(added.parts.map((p) => [`${p.kind}:${p.presentation}`, p.share])).toEqual([
      ['arithmetic:abacus', 3],
      ['arithmetic:visualization', 2],
      ['flash:flash', FLOOR_MINUTES],
    ])
    const keyed = added.parts.map((p) => ({ key: `${p.kind}:${p.presentation}`, share: p.share }))
    const at5 = allotMinutes(keyed, 5)
    expect(at5.satOut).toEqual([{ key: 'flash:flash', reason: 'too-short' }])
    expect(at5.running.map((r) => [r.key, r.minutes])).toEqual([
      ['arithmetic:abacus', 3],
      ['arithmetic:visualization', 2],
    ])
    const at10 = allotMinutes(keyed, 10)
    expect(at10.satOut).toEqual([])
    expect(at10.running).toHaveLength(3)

    // The same for a registered kind, from the offer card or the add list alike
    const linear = addPart(tight, { kind: A, presentation: 'linear' }, 5, 5)
    expect(linear.parts.map((p) => [p.presentation, p.share])).toEqual([
      ['abacus', 3],
      ['visualization', 2],
      ['linear', FLOOR_MINUTES],
    ])
  })

  it('removes a part: its minutes to the longest other, a game either side survives; never the sole part', () => {
    const marked: PracticePlan = {
      parts: [part('abacus', 1, { gameAfter: false }), part('visualization', 1), part('linear', 2)],
    }
    const removed = removePart(marked, 'arithmetic:visualization', 8)
    expect(removed.parts.map((p) => [p.presentation, p.share, p.gameAfter])).toEqual([
      ['abacus', 2, true],
      ['linear', 6, true],
    ])
    const sole: PracticePlan = { parts: [part('abacus', 1)] }
    expect(removePart(sole, 'arithmetic:abacus', 10)).toBe(sole)
  })
})
