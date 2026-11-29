/**
 * A Friends of 5 and 10 part (A34.1 "A part", K9): the item count from the
 * minutes and the level, even coverage of the facts, never the same fact
 * twice in a row, both targets mixed; generation never throws.
 */
import { describe, expect, it, vi } from 'vitest'
import type { PlanPart } from '@/db/schema/player-session-preferences'
import type { PlanRequest, PlanSpec } from '../../planner-registry'
import type { FriendsItem, FriendsTarget } from '../content'
import { friendsItems } from '../plan'
import { friendsPlanner } from '../planner'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({ db: {}, schema: {} }))

/** A seeded generator, so a failure replays */
function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const key = (i: FriendsItem) => `${i.shown}+${i.target}`

const spec = (minutes: number, level: number): PlanSpec => ({
  part: { kind: 'friends', presentation: 'quickfire', share: 1, gameAfter: true } as PlanPart,
  firstPartNumber: 2,
  minutes,
  fraction: 1,
  level: { level, of: 3, label: '' },
})
const request = (practisingSkillIds: string[], override?: number) =>
  ({
    durationMinutes: 10,
    facts: { practisingSkillIds },
    overrideProblemsPerPart: override,
  }) as unknown as PlanRequest

describe('the item count', () => {
  it('is floor(minutes × 60 / secondsPerItem): 5 s at levels 1 and 2, 4 s at level 3', () => {
    const count = (minutes: number, level: number) =>
      friendsPlanner.outline(spec(minutes, level), { history: [] }, request([]))[0].problemCount
    expect(count(2, 1)).toBe(24)
    expect(count(2, 2)).toBe(24)
    expect(count(2, 3)).toBe(30)
    expect(count(2.5, 1)).toBe(30)
    expect(count(1.1, 3)).toBe(16)
    // the override fixes it (the dev route)
    expect(
      friendsPlanner.outline(spec(2, 3), { history: [] }, request([], 3))[0].problemCount
    ).toBe(3)
  })

  it('builds the part it outlined, at its level, with the targets it drilled', async () => {
    const ten = ['tenComplements.2=10-8']
    const [part] = await friendsPlanner.plan(spec(2, 3), { history: [] }, request(ten))
    expect(part).toMatchObject({ kind: 'friends', presentation: 'quickfire', partNumber: 2 })
    expect(part.content.level).toBe(3)
    expect(part.content.targets).toEqual([10])
    expect(part.content.items).toHaveLength(30)
  })
})

describe('the items', () => {
  const cases: [string, FriendsTarget[]][] = [
    ['one target (5)', [5]],
    ['one target (10)', [10]],
    ['both targets', [5, 10]],
  ]
  for (const [name, targets] of cases) {
    it(`${name}: even coverage, never the same fact twice in a row`, () => {
      for (let seed = 1; seed <= 50; seed++) {
        for (const count of [24, 30]) {
          const items = friendsItems(targets, count, seeded(seed))
          expect(items).toHaveLength(count)
          const counts = new Map<string, number>()
          for (const [i, item] of items.entries()) {
            expect(targets).toContain(item.target)
            expect(item.shown).toBeGreaterThanOrEqual(1)
            expect(item.shown).toBeLessThan(item.target)
            if (i > 0) expect(key(item)).not.toBe(key(items[i - 1]))
            counts.set(key(item), (counts.get(key(item)) ?? 0) + 1)
          }
          const facts = targets.reduce((n, t) => n + t - 1, 0)
          // every fact drawn, each within one of the others
          expect(counts.size).toBe(Math.min(facts, count))
          const spread = [...counts.values()]
          expect(Math.max(...spread) - Math.min(...spread)).toBeLessThanOrEqual(1)
        }
      }
    })
  }

  it('mixes both targets when the kid has both', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const items = friendsItems([5, 10], 24, seeded(seed))
      const firstHalf = new Set(items.slice(0, 13).map((i) => i.target))
      expect(firstHalf).toEqual(new Set([5, 10]))
    }
  })

  it('never throws: none for no target, a part for one target and for both', async () => {
    expect(friendsItems([], 10)).toEqual([])
    for (const ids of [
      ['fiveComplements.4=5-1'],
      ['fiveComplements.4=5-1', 'tenComplements.1=10-9'],
    ]) {
      for (const level of [1, 2, 3]) {
        const [part] = await friendsPlanner.plan(spec(2, level), { history: [] }, request(ids))
        expect(part.content.items.length).toBeGreaterThan(0)
      }
    }
  })
})
