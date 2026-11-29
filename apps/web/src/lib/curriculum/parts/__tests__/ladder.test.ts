import { describe, expect, it } from 'vitest'
import { heldTop, LADDER, type LevelSession, nextLevel } from '../ladder'

/** `right` of `of` first tries right, the wrong ones first */
function tries(right: number, of = 10): boolean[] {
  return [...Array(of - right).fill(false), ...Array(right).fill(true)]
}

let n = 0
function session(level: number, firstTries: boolean[], day: number): LevelSession {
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
