/**
 * Flash's Watch again (A43), its pure pieces: the observations the screen
 * sends (`again` only above 0), the server's count (an integer held to 99,
 * anything else dropped), the report line, Flash's history credit (0.5 and
 * 0, Listening's still booleans) and the ladder over it (up on credit,
 * never down for right answers).
 */

import { describe, expect, it, vi } from 'vitest'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/feature-flags', () => ({
  getFlag: async () => null,
  getFlagConfig: async <T>(_key: string, fallback: T) => fallback,
  getFlagEnabled: async () => false,
}))

const { arithmeticKind } = await import('../../../server')
const { flashPayloadOf } = await import('../server')
const { flashAgainOf } = await import('../presentation')
const { flashCreditOf, flashLevelSessionsOf } = await import('../history')
const { flashObservedOf } = await import('../browser/FlashItemView')
const { listeningLevelSessionsOf } = await import('../../listening/history')
const { nextLevel } = await import('../../../../ladder')
const { FLASH_STEPS } = await import('../levels')

const AT = '2026-10-01T00:00:00.000Z'

const PART = {
  kind: 'arithmetic',
  partNumber: 2,
  type: 'flash_anzan',
  presentation: 'flash_anzan',
  level: 3,
  pacing: { perTermMs: 1000 },
  slots: [],
} as unknown as SessionPart

describe('the screen sends `again` only when above 0', () => {
  it('none: the reveal times alone', () => {
    expect(flashObservedOf([700, 1700], 0)).toEqual({ termsRevealedAtMs: [700, 1700] })
    expect('again' in flashObservedOf([700], 0)).toBe(false)
  })
  it('some: the count beside them', () => {
    expect(flashObservedOf([700, 1700], 2)).toEqual({ termsRevealedAtMs: [700, 1700], again: 2 })
  })
})

describe("the server's count", () => {
  it('keeps an integer 1 to 99, holds a larger one to 99, drops anything else', () => {
    const sent = (again: unknown) => flashPayloadOf(PART, { kind: 'arithmetic', again }).again
    expect(sent(1)).toBe(1)
    expect(sent(99)).toBe(99)
    // Never dropped for being large: a dropped count would be full credit (A38 §3)
    expect(sent(150)).toBe(99)
    for (const bad of [0, -1, 1.5, '2', null, undefined, Number.NaN, true]) {
      expect(sent(bad)).toBeUndefined()
      expect('again' in flashPayloadOf(PART, { kind: 'arithmetic', again: bad })).toBe(false)
    }
  })

  it('keeps it apart from replays, on the stored try', () => {
    const t = {
      outcome: 'answered' as const,
      answer: 8,
      payload: { kind: 'arithmetic', again: 1, replays: 2 },
    }
    const slots = [
      {
        slotId: 'slot-a',
        index: 0,
        purpose: 'focus',
        constraints: {},
        problem: { terms: [3, 4, 1], answer: 8, skillsRequired: [] },
      },
    ]
    const snapshot = arithmeticKind.snapshotOf!(slots as never, 'slot-a', t, PART)!
    expect(snapshot.payload).toMatchObject({ presentation: 'flash_anzan', again: 1, replays: 2 })
  })

  it('reads an old payload with none as none', () => {
    expect(flashAgainOf({ kind: 'arithmetic', presentation: 'flash_anzan' })).toBeUndefined()
    expect(flashAgainOf(undefined)).toBeUndefined()
  })
})

describe('the report line', () => {
  const problem = { terms: [3, 4, 1], answer: 8, skillsRequired: [] }
  const line = (payload: Record<string, unknown>) =>
    arithmeticKind.describe(PART, {
      result: {} as never,
      outcome: 'answered',
      payload: { kind: 'arithmetic', problem, ...payload },
    })

  it('adds "after watching again" to a Flash try that used it', () => {
    const plain = line({ presentation: 'flash_anzan' })
    expect(plain).not.toContain('again')
    expect(line({ presentation: 'flash_anzan', again: 2 })).toBe(`${plain} after watching again`)
  })

  it('says nothing more for another presentation or a malformed count', () => {
    expect(line({ presentation: 'listening', again: 1 })).not.toContain('again')
    expect(line({ presentation: 'flash_anzan', again: 0 })).not.toContain('again')
  })
})

/** A completed session of `presentation` whose first tries are `tries` */
function row(
  presentation: string,
  tries: Array<{ right: boolean; again?: number }>,
  id = 's1',
  level = 3
) {
  return {
    id,
    completedAt: AT,
    parts: [
      { kind: 'arithmetic', partNumber: 1, type: presentation, presentation },
    ] as unknown as SessionPart[],
    results: tries.map((t, i) => ({
      slotId: `slot-${i}`,
      partNumber: 1,
      slotIndex: i,
      isCorrect: t.right,
      kind: 'first',
      round: 0,
      practiceOnly: false,
      timestamp: new Date(AT),
      payload: {
        kind: 'arithmetic',
        presentation,
        level,
        ...(t.again !== undefined ? { again: t.again } : {}),
      },
    })) as unknown as SlotResult[],
  }
}

describe('the history', () => {
  it('Flash: a right try that watched again is 0.5, a wrong one 0; the rest as judged', () => {
    expect(flashCreditOf(true, { again: 1 })).toBe(0.5)
    expect(flashCreditOf(false, { again: 3 })).toBe(0)
    expect(flashCreditOf(true, {})).toBe(true)
    expect(flashCreditOf(false, {})).toBe(false)
    const [session] = flashLevelSessionsOf([
      row('flash_anzan', [
        { right: true },
        { right: true, again: 1 },
        { right: false, again: 2 },
        { right: false },
      ]),
    ])
    expect(session.firstTries).toEqual([true, 0.5, 0, false])
  })

  it('Listening keeps booleans, whatever its payload says', () => {
    const [session] = listeningLevelSessionsOf([
      row('listening', [{ right: true }, { right: true, again: 1 }, { right: false, again: 2 }]),
    ])
    expect(session.firstTries).toEqual([true, true, false])
  })
})

describe('the ladder over Flash credit (A38.2)', () => {
  const levelAfter = (tries: Array<{ right: boolean; again?: number }>) =>
    nextLevel(flashLevelSessionsOf([row('flash_anzan', tries)]), 1, FLASH_STEPS)
  const right = (n: number) => Array.from({ length: n }, () => ({ right: true }))
  const afterAgain = (n: number) => Array.from({ length: n }, () => ({ right: true, again: 1 }))
  const wrong = (n: number) => Array.from({ length: n }, () => ({ right: false }))

  it('moves up on credit: 8 right and 2 right after Watch again is 9', () => {
    expect(levelAfter([...right(8), ...afterAgain(2)])).toBe(4)
    // 7 + 1.5 = 8.5: holds
    expect(levelAfter([...right(7), ...afterAgain(3)])).toBe(3)
  })

  it('never moves a kid down for right answers, however many watched again', () => {
    expect(levelAfter(afterAgain(10))).toBe(3)
    expect(levelAfter([...afterAgain(6), ...wrong(4)])).toBe(3)
    // Only wrong answers move down: 5 right after Watch again and 5 wrong is 5 right
    expect(levelAfter([...afterAgain(5), ...wrong(5)])).toBe(2)
    for (let n = 0; n <= 10; n++) {
      expect(levelAfter([...afterAgain(n), ...wrong(10 - n)])).toBe(
        levelAfter([...right(n), ...wrong(10 - n)]) === 4
          ? 3
          : levelAfter([...right(n), ...wrong(10 - n)])
      )
    }
  })
})
