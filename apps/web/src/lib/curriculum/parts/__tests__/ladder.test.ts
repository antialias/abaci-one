import { describe, expect, it } from 'vitest'
import {
  creditOf,
  type FirstTryCredit,
  heldTop,
  LADDER,
  type LevelSession,
  nextLevel,
  wasRight,
} from '../ladder'

/** `right` of `of` first tries right, the wrong ones first */
function tries(right: number, of = 10): boolean[] {
  return [...Array(of - right).fill(false), ...Array(right).fill(true)]
}

let n = 0
function session(level: number, firstTries: FirstTryCredit[], day: number): LevelSession {
  n += 1
  return {
    sessionId: `s${n}`,
    completedAt: new Date(Date.UTC(2026, 10, day)).toISOString(),
    level,
    firstTries,
  }
}

describe('the shared ladder (A28.8)', () => {
  it('is the one rule', () => {
    expect(LADDER).toEqual({ window: 10, up: 9, down: 5 })
  })

  it('starts at placement with no history, and at the nudge before any session after it', () => {
    expect(nextLevel([], 3, 6)).toBe(3)
    expect(nextLevel([], 3, 6, { level: 5, at: '2026-11-01T00:00:00.000Z' })).toBe(5)
  })

  it('moves up at 9 right of 10, not at 8', () => {
    expect(nextLevel([session(2, tries(9), 10)], 1, 6)).toBe(3)
    expect(nextLevel([session(2, tries(8), 10)], 1, 6)).toBe(2)
  })

  it('moves down at 5 right of 10, not at 6', () => {
    expect(nextLevel([session(3, tries(5), 10)], 1, 6)).toBe(2)
    expect(nextLevel([session(3, tries(6), 10)], 1, 6)).toBe(3)
  })

  it('never moves on a window under 10', () => {
    expect(nextLevel([session(3, tries(9, 9), 10)], 1, 6)).toBe(3)
    expect(nextLevel([session(3, tries(0, 9), 10)], 1, 6)).toBe(3)
  })

  it('fills the window from the newest sessions at the newest level only', () => {
    const history = [
      session(3, tries(5, 5), 12),
      session(2, tries(0, 10), 11), // another level: not in the window
      session(3, tries(5, 5), 10),
    ]
    expect(nextLevel(history, 1, 6)).toBe(4)
  })

  it('stays inside 1..steps', () => {
    expect(nextLevel([session(6, tries(10), 10)], 1, 6)).toBe(6)
    expect(nextLevel([session(1, tries(0), 10)], 1, 6)).toBe(1)
  })

  it('reads the level from the newest session, so a history cut to 12 gives the same answer', () => {
    const long: LevelSession[] = []
    for (let day = 28; day > 8; day--) long.push(session(day > 20 ? 4 : 2, tries(7), day))
    expect(long).toHaveLength(20)
    expect(nextLevel(long.slice(0, 12), 1, 6)).toBe(nextLevel(long, 1, 6))
    expect(nextLevel(long, 1, 6)).toBe(4)
  })

  it("counts only the sessions after the nudge's `at`", () => {
    const at = '2026-11-15T00:00:00.000Z'
    const before = session(2, tries(10), 14)
    // Before the nudge: ignored, so the nudge's level holds
    expect(nextLevel([before], 1, 6, { level: 4, at })).toBe(4)
    // After it: the newest session's level, moved by its window
    const after = session(4, tries(9), 16)
    expect(nextLevel([after, before], 1, 6, { level: 4, at })).toBe(5)
    expect(nextLevel([session(4, tries(7), 16), before], 1, 6, { level: 4, at })).toBe(4)
  })

  it('heldTop: the newest three sessions all at the top', () => {
    const top = (day: number) => session(6, tries(7), day)
    expect(heldTop([top(3), top(2), top(1)], 6)).toBe(true)
    expect(heldTop([top(3), top(2)], 6)).toBe(false)
    expect(heldTop([top(4), top(3), session(5, tries(7), 2), top(1)], 6)).toBe(false)
    expect(heldTop([session(5, tries(7), 4), top(3), top(2), top(1)], 6)).toBe(false)
  })
})

describe('the ladder sums credit to move up (A38): a right try that looked again is half', () => {
  const again = (n: number): number[] => Array(n).fill(0.5)

  it('8 right and 2 right after Again is 9: up', () => {
    expect(nextLevel([session(5, [...tries(8, 8), ...again(2)], 10)], 1, 6)).toBe(6)
  })

  it('10 right after Again is 5 of credit and 10 right: neither up nor down', () => {
    expect(nextLevel([session(5, again(10), 10)], 1, 6)).toBe(5)
  })

  it('a mix that lands between stays', () => {
    // 6 right + 2 halves + 2 wrong after Again (0) = 7
    expect(nextLevel([session(5, [...tries(6, 6), ...again(2), 0, 0], 10)], 1, 6)).toBe(5)
    // 7 right + 3 halves = 8.5: under 9
    expect(nextLevel([session(5, [...tries(7, 7), ...again(3)], 10)], 1, 6)).toBe(5)
    // 4 wrong, 5 right + 1 half: 6 right, so not down (5.5 of credit, so not up)
    expect(nextLevel([session(5, [...tries(5, 9), 0.5], 10)], 1, 6)).toBe(5)
  })

  it('booleans count as before: one each right, none wrong', () => {
    for (let right = 0; right <= 10; right++) {
      const expected = right >= 9 ? 4 : right <= 5 ? 2 : 3
      expect(nextLevel([session(3, tries(right), 10)], 1, 6)).toBe(expected)
    }
  })

  it('a number counts in the window as one try, credit or not', () => {
    // 9 trues and one 0: a full window of 10, 9 right: up
    expect(nextLevel([session(3, [0, ...tries(9, 9)], 10)], 1, 6)).toBe(4)
  })

  it('a wrong try that looked again has no credit, like any wrong try', () => {
    // 5 wrong after Again (0) and 5 right: 5 right, down
    expect(nextLevel([session(5, [0, 0, 0, 0, 0, ...tries(5, 5)], 10)], 1, 6)).toBe(4)
  })

  it('a credit is held to 0 to 1; what is not a number is none', () => {
    expect([true, false, 0.5, 2, -1, Number.NaN, Number.POSITIVE_INFINITY].map(creditOf)).toEqual([
      1, 0, 0.5, 1, 0, 0, 0,
    ])
  })
})

describe('a right try never moves a kid down (A38.2): down counts right tries, whatever their credit', () => {
  const again = (n: number): number[] => Array(n).fill(0.5)
  const wrong = (n: number): boolean[] => Array(n).fill(false)

  it('a try is right with any credit above 0', () => {
    expect([true, false, 1, 0.5, 0.01, 0, -1, Number.NaN].map(wasRight)).toEqual([
      true,
      false,
      true,
      true,
      true,
      false,
      false,
      false,
    ])
  })

  it('every count of right-after-Again against wrong moves down exactly when the same count of right does, and never up', () => {
    for (let right = 0; right <= 10; right++) {
      const plain = nextLevel([session(5, tries(right), 10)], 1, 6)
      const halves = nextLevel([session(5, [...wrong(10 - right), ...again(right)], 10)], 1, 6)
      const what = `${right} right after Again, ${10 - right} wrong`
      // Down with the plain tries or not at all; where the plain tries go up, the halves stay
      expect(halves, what).toBe(Math.min(plain, 5))
      expect(halves, what).toBe(right <= 5 ? 4 : 5)
    }
  })

  it('6 right after Again and 4 wrong stays, though the credit is 3', () => {
    expect(nextLevel([session(5, [...wrong(4), ...again(6)], 10)], 1, 6)).toBe(5)
  })

  it('5 right after Again and 5 wrong goes down, as 5 right and 5 wrong does', () => {
    expect(nextLevel([session(5, [...wrong(5), ...again(5)], 10)], 1, 6)).toBe(4)
    expect(nextLevel([session(5, tries(5), 10)], 1, 6)).toBe(4)
  })

  it('level 1 has nowhere to go down to, and stays', () => {
    expect(nextLevel([session(1, wrong(10), 10)], 1, 6)).toBe(1)
  })

  it('across sessions: looking again on every picture, all right, holds level 5 session after session', () => {
    const history = [session(5, again(5), 12), session(5, again(5), 11), session(5, again(5), 10)]
    expect(nextLevel(history, 1, 6)).toBe(5)
  })
})
