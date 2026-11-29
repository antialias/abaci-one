/**
 * Friends of 5 and 10's facts from the skills in practice (A34.1 "Facts",
 * K9): a target opens with any complement skill of it, and brings all its
 * facts; no target is not ready, with C54.
 */
import { describe, expect, it, vi } from 'vitest'
import { friendsFactsOf, friendsTargetsOf } from '../facts'
import { friendsPlanner } from '../planner'

vi.mock('server-only', () => ({}))
vi.mock('@/db', () => ({ db: {}, schema: {} }))

const standing = (practisingSkillIds?: string[]) =>
  friendsPlanner.standing({ history: [] }, 'quickfire', { practisingSkillIds })

describe('targets and facts from skill ids', () => {
  it('fiveComplements.4=5-1 alone: target 5, four facts', () => {
    const targets = friendsTargetsOf(['basic.+1', 'fiveComplements.4=5-1'])
    expect(targets).toEqual([5])
    expect(friendsFactsOf(targets)).toEqual([1, 2, 3, 4].map((shown) => ({ target: 5, shown })))
  })

  it('a tenComplementsSub id: target 10, nine facts', () => {
    const targets = friendsTargetsOf(['tenComplementsSub.-3=+7-10'])
    expect(targets).toEqual([10])
    expect(friendsFactsOf(targets)).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((shown) => ({ target: 10, shown }))
    )
  })

  it('both: 5 then 10, thirteen facts, whatever the order of the ids', () => {
    const targets = friendsTargetsOf(['tenComplements.9=10-1', 'fiveComplementsSub.-2=-5+3'])
    expect(targets).toEqual([5, 10])
    expect(friendsFactsOf(targets)).toHaveLength(13)
  })

  it('none: no target, not ready, with C54', () => {
    expect(friendsTargetsOf(['basic.+1', 'basic.directAddition'])).toEqual([])
    expect(friendsTargetsOf(undefined)).toEqual([])
    const expected = {
      state: 'not-yet',
      reason: 'opens when a friends-of-5 or friends-of-10 skill is in practice.',
      code: 'not-ready',
    }
    expect(standing(['basic.+1'])).toEqual(expected)
    expect(standing(undefined)).toEqual(expected)
    expect(standing(['fiveComplements.1=5-4'])).toEqual({ state: 'ready' })
  })
})
